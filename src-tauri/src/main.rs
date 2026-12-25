#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod login;
mod model;
mod money;
mod notify;
mod popover;
mod reminders;
mod schedule;
mod store;
#[cfg(test)]
mod tests;
mod view;

use std::fs::File;
use std::path::PathBuf;
use std::sync::{Condvar, Mutex};
use std::time::Instant;

use chrono::{Local, NaiveDate, NaiveTime};
use model::{Item, ItemInput, Period, Repeat, Settings, Theme};
use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{ActivationPolicy, AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};

pub struct App {
    store: Mutex<store::Store>,
    /// Wakes the reminder loop early after a change.
    poke: (Mutex<bool>, Condvar),
    hidden_at: Mutex<Option<Instant>>,
}

type Reply<T> = Result<T, String>;

fn today() -> NaiveDate {
    Local::now().date_naive()
}

/// Redraw everything that shows payments, and let the reminder loop look again.
pub fn refresh(app: &AppHandle) {
    let state = app.state::<App>();
    let title = {
        let store = state.store.lock().unwrap();
        let data = &store.data;
        data.settings.show_countdown.then(|| view::countdown(data, today())).flatten()
    };
    if let Some(tray) = app.tray_by_id("tempo") {
        let _ = tray.set_title(Some(title.unwrap_or_default()));
    }
    let _ = app.emit("changed", ());
    *state.poke.0.lock().unwrap() = true;
    state.poke.1.notify_all();
}

#[tauri::command(async)]
fn get_view(state: State<App>, period: Option<Period>) -> view::View {
    let store = state.store.lock().unwrap();
    let today = today();
    let mut v =
        view::build(&store.data, period.unwrap_or(Period::of(today)), today, popover::first_weekday());
    v.problem = store.problem.clone();
    v
}

#[tauri::command(async)]
fn dismiss_problem(app: AppHandle, state: State<App>) {
    state.store.lock().unwrap().problem = None;
    refresh(&app);
}

#[derive(Serialize)]
struct System {
    notifications: notify::Status,
    launch_at_login: bool,
}

#[tauri::command(async)]
fn get_system() -> System {
    System { notifications: notify::status(), launch_at_login: login::enabled() }
}

#[tauri::command(async)]
fn get_item(state: State<App>, id: String) -> Option<Item> {
    view::item(&state.store.lock().unwrap().data, &id).cloned()
}

#[tauri::command(async)]
fn get_start_options(day: u8, current: Option<NaiveDate>) -> (Vec<NaiveDate>, NaiveDate) {
    view::start_options(day.clamp(1, 31), today(), current)
}

/// The first few due dates, so the form can show what a schedule means.
#[tauri::command(async)]
fn get_next_dates(repeat: Repeat, first: NaiveDate, day: u8) -> Vec<NaiveDate> {
    schedule::dates(repeat, first, day, first).take(4).collect()
}

/// Creates when `id` is empty, otherwise updates.
#[tauri::command(async)]
fn save_item(app: AppHandle, state: State<App>, id: Option<String>, input: ItemInput) -> Reply<String> {
    if money::find(&input.currency).is_none() {
        return Err("Choose a currency.".into());
    }
    let now = Local::now().naive_local();
    let id = state.store.lock().unwrap().change(|d| match id {
        Some(id) => d.edit(&id, input, now).map(|()| id),
        None => d.add(input, now),
    })?;
    refresh(&app);
    if notify::status() == notify::Status::Undecided {
        ask_permission(app.clone());
    }
    Ok(id)
}

#[tauri::command(async)]
fn delete_item(app: AppHandle, state: State<App>, id: String) -> Reply<()> {
    let sent = {
        let mut store = state.store.lock().unwrap();
        let sent: Vec<_> = store.data.sent.iter().filter(|k| k.starts_with(&id)).cloned().collect();
        store.change(|d| d.delete(&id))?;
        sent
    };
    notify::withdraw(&sent);
    refresh(&app);
    Ok(())
}

#[tauri::command(async)]
fn set_paid(app: AppHandle, id: String, due: NaiveDate, paid: bool) -> Reply<()> {
    mark(&app, &id, due, paid)
}

fn mark(app: &AppHandle, id: &str, due: NaiveDate, paid: bool) -> Reply<()> {
    let state = app.state::<App>();
    state.store.lock().unwrap().change(|d| d.set_paid(id, due, paid, Local::now().naive_local()))?;
    if paid {
        notify::withdraw(&[format!("{id}|{due}|day"), format!("{id}|{due}|before")]);
    }
    refresh(app);
    Ok(())
}

#[tauri::command(async)]
fn save_settings(app: AppHandle, state: State<App>, remind_at: String, show_countdown: bool, currency: String, theme: Theme) -> Reply<()> {
    let remind_at = NaiveTime::parse_from_str(&remind_at, "%H:%M").map_err(|_| "Enter a time like 09:00.")?;
    if money::find(&currency).is_none() {
        return Err("Choose a currency.".into());
    }
    state.store.lock().unwrap().change(|d| {
        d.settings = Settings { remind_at, show_countdown, currency, theme };
        Ok(())
    })?;
    apply_theme(&app, theme);
    refresh(&app);
    Ok(())
}

fn apply_theme(app: &AppHandle, theme: Theme) {
    app.set_theme(match theme {
        Theme::Light => Some(tauri::Theme::Light),
        Theme::Dark => Some(tauri::Theme::Dark),
        Theme::System => None,
    });
}

#[tauri::command(async)]
fn set_launch_at_login(on: bool) -> Reply<()> {
    login::set(on)
}

#[tauri::command(async)]
fn ask_permission(app: AppHandle) {
    let handle = app.clone();
    notify::ask(move || refresh(&handle));
}

#[tauri::command(async)]
fn test_notification() -> Reply<()> {
    notify::send("test", "Reminders are working", "Tempo will let you know here before a payment is due.", false)
}

#[tauri::command(async)]
fn open_notification_settings() -> Reply<()> {
    std::process::Command::new("/usr/bin/open")
        .arg("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=app.tempo.menubar")
        .status()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn hide(app: AppHandle) {
    popover::hide(&app);
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// `key` is "item|date|kind", see `schedule::due_reminders`.
fn on_notification(app: &AppHandle, response: notify::Response) {
    let (key, paid) = match response {
        notify::Response::Open(k) => (k, false),
        notify::Response::MarkPaid(k) => (k, true),
    };
    let mut parts = key.split('|');
    let id = parts.next().unwrap_or_default().to_owned();
    let due = parts.next().and_then(|d| d.parse::<NaiveDate>().ok());
    if let (true, Some(due)) = (paid, due) {
        if let Err(e) = mark(app, &id, due, true) {
            eprintln!("{e}");
        }
        return;
    }
    popover::show(app, None);
    if let Some(due) = due {
        let _ = app.emit("open-day", due);
    }
}

fn data_dir(app: &AppHandle) -> PathBuf {
    // Lets a second copy run on throwaway data, for testing the built app.
    std::env::var_os("TEMPO_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| app.path().app_data_dir().expect("home folder"))
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    app.set_activation_policy(ActivationPolicy::Accessory);
    let handle = app.handle().clone();
    let dir = data_dir(&handle);
    let store = store::Store::open(&dir)?;
    let theme = store.data.settings.theme;

    // Two copies on the same data would remind twice. The second one leaves.
    let lock = File::create(dir.join("tempo.lock"))?;
    if lock.try_lock().is_err() {
        eprintln!("Tempo is already running.");
        std::process::exit(0);
    }
    std::mem::forget(lock);

    app.manage(App {
        store: Mutex::new(store),
        poke: (Mutex::new(false), Condvar::new()),
        hidden_at: Mutex::new(None),
    });
    popover::prepare(&handle);
    apply_theme(&handle, theme);

    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Open Tempo", true, None::<&str>)?,
            &MenuItem::with_id(app, "add", "Add payment…", true, None::<&str>)?,
            &MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit Tempo", true, None::<&str>)?,
        ],
    )?;
    TrayIconBuilder::with_id("tempo")
        .icon_templated(tauri::include_image!("icons/tray.png"))
        .tooltip("Tempo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "quit" => app.exit(0),
            page => {
                popover::show(app, None);
                if page != "open" {
                    let _ = app.emit("open-page", page);
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                popover::toggle(tray.app_handle(), rect);
            }
        })
        .build(app)?;

    let for_notifications = handle.clone();
    notify::init(Box::new(move |r| on_notification(&for_notifications, r)));
    refresh(&handle);
    reminders::start(handle);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_view,
            dismiss_problem,
            get_system,
            get_item,
            get_start_options,
            get_next_dates,
            save_item,
            delete_item,
            set_paid,
            save_settings,
            set_launch_at_login,
            ask_permission,
            test_notification,
            open_notification_settings,
            hide,
            quit,
        ])
        .on_window_event(|window, event| match event {
            WindowEvent::Focused(false) => popover::hide(window.app_handle()),
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                popover::hide(window.app_handle());
            }
            _ => {}
        })
        .setup(setup)
        .build(tauri::generate_context!())
        .expect("Tempo couldn't start")
        .run(|app, event| {
            // Opened again from Finder while already running.
            if let RunEvent::Reopen { .. } = event {
                popover::show(app, None);
            }
        });
}
