//! Placing, showing and hiding the window under the menu bar icon.

use std::time::{Duration, Instant};

use objc2_app_kit::{NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior};
use objc2_foundation::{NSActivityOptions, NSCalendar, NSProcessInfo, NSString};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, Rect, WebviewWindow};

use crate::App;

fn window(app: &AppHandle) -> WebviewWindow {
    app.get_webview_window("main").expect("main window")
}

/// Runs once, on the main thread.
pub fn prepare(app: &AppHandle) {
    let ptr = window(app).ns_window().expect("native window");
    let ns: &NSWindow = unsafe { &*ptr.cast() };
    // Appear on the current desktop, including over a full-screen app.
    ns.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Transient,
    );
    ns.setLevel(NSStatusWindowLevel);

    // Without this macOS may "nap" a windowless app and delay its reminders.
    // It doesn't stop the Mac from sleeping.
    let activity = NSProcessInfo::processInfo().beginActivityWithOptions_reason(
        NSActivityOptions::UserInitiatedAllowingIdleSystemSleep,
        &NSString::from_str("Payment reminders"),
    );
    std::mem::forget(activity);
}

pub fn first_weekday() -> u32 {
    NSCalendar::currentCalendar().firstWeekday() as u32 - 1
}

pub fn toggle(app: &AppHandle, icon: Rect) {
    // Clicking the icon first takes focus away, which already hid the window.
    let just_hidden = app
        .state::<App>()
        .hidden_at
        .lock()
        .unwrap()
        .is_some_and(|t| t.elapsed() < Duration::from_millis(250));
    if window(app).is_visible().unwrap_or(false) {
        hide(app);
    } else if !just_hidden {
        show(app, Some(icon));
    }
}

pub fn show(app: &AppHandle, icon: Option<Rect>) {
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        let win = window(&app);
        let icon = icon.or_else(|| app.tray_by_id("tempo")?.rect().ok()?);
        if let Some(rect) = icon {
            place(&win, rect);
        }
        let _ = app.emit("shown", ());
        let _ = win.show();
        let _ = win.set_focus();
    });
}

fn place(win: &WebviewWindow, icon: Rect) {
    let at: PhysicalPosition<f64> = icon.position.to_physical(1.0);
    let size: tauri::PhysicalSize<f64> = icon.size.to_physical(1.0);
    let center = at.x + size.width / 2.0;
    let monitors = win.available_monitors().unwrap_or_default();
    let Some(screen) = monitors.iter().find(|m| {
        let (x, y) = (f64::from(m.position().x), f64::from(m.position().y));
        center >= x
            && center < x + f64::from(m.size().width)
            && at.y >= y - 1.0
            && at.y < y + f64::from(m.size().height)
    }) else {
        return;
    };
    let scale = screen.scale_factor();
    let width = win.outer_size().map_or(0.0, |s| f64::from(s.width))
        / win.scale_factor().unwrap_or(scale)
        * scale;
    let margin = 8.0 * scale;
    let left = f64::from(screen.position().x) + margin;
    let right = f64::from(screen.position().x) + f64::from(screen.size().width) - width - margin;
    let x = (center - width / 2.0).clamp(left, right.max(left));
    let y = at.y + size.height + 6.0 * scale;
    let _ = win.set_position(PhysicalPosition::new(x, y));
}

pub fn hide(app: &AppHandle) {
    let win = window(app);
    if win.is_visible().unwrap_or(false) {
        *app.state::<App>().hidden_at.lock().unwrap() = Some(Instant::now());
        let _ = win.hide();
    }
}
