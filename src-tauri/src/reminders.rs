//! The background loop that delivers reminders while the popover is closed.

use std::time::Duration;

use chrono::{Local, NaiveDateTime};
use tauri::{AppHandle, Manager};

use crate::model::Data;
use crate::schedule::{self, Kind, Reminder};
use crate::{App, money, notify, refresh};

/// Short enough that waking the Mac shows a missed reminder almost at once.
/// (The timer pauses during sleep, so this is also the delay after waking.)
const TICK: Duration = Duration::from_secs(20);

pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let mut day = Local::now().date_naive();
        loop {
            let state = app.state::<App>();
            if notify::status() == notify::Status::Allowed {
                deliver(&state, Local::now().naive_local());
            }
            let today = Local::now().date_naive();
            if today != day {
                day = today;
                let _ = state.store.lock().unwrap().change(|d| {
                    schedule::prune_sent(d, today);
                    Ok(())
                });
                refresh(&app);
            }
            let guard = state.poke.0.lock().unwrap();
            let (mut poked, _) =
                state.poke.1.wait_timeout_while(guard, TICK, |poked| !*poked).unwrap();
            *poked = false;
        }
    });
}

fn deliver(state: &App, now: NaiveDateTime) {
    let messages: Vec<Message> = {
        let store = state.store.lock().unwrap();
        schedule::due_reminders(&store.data, now).iter().map(message).collect()
    };
    for m in messages {
        // Recorded only once macOS accepted it, so a failure is retried next tick.
        // The key doubles as the notification's id: a repeat would replace, not stack.
        match notify::send(&m.key, &m.title, &m.body, true) {
            Ok(()) => {
                let saved = state.store.lock().unwrap().change(|d: &mut Data| {
                    d.sent.insert(m.key.clone());
                    Ok(())
                });
                if let Err(e) = saved {
                    eprintln!("{e}");
                    return;
                }
            }
            Err(e) => eprintln!("Reminder not delivered: {e}"),
        }
    }
}

pub struct Message {
    pub key: String,
    pub title: String,
    pub body: String,
}

pub fn message(r: &Reminder) -> Message {
    let o = &r.payment;
    let name = &o.item.name;
    let title = match r.kind {
        Kind::Tomorrow => format!("{name} is due tomorrow"),
        Kind::Today => format!("{name} is due today"),
        Kind::Missed => format!("{name} was due {}", o.due.format("%A %-d %B")),
    };
    let amount = money::format(o.amount(), o.currency());
    let body = match r.kind {
        Kind::Missed => format!("{amount}, not marked as paid yet."),
        _ => format!("{amount} on {}.", o.due.format("%A %-d %B")),
    };
    Message { key: r.key.clone(), title, body }
}
