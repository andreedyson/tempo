//! Date and reminder rules. Pure functions: no clock, no disk, no macOS.
//!
//! Everything works on `NaiveDate`/`NaiveDateTime` (the calendar on the wall),
//! never on UTC instants, so a time zone can't move a payment to another day.

use chrono::{Datelike, Days, NaiveDate, NaiveDateTime, NaiveTime};

use crate::model::{Data, Item, Payment, Period, Repeat};

/// The day a bill falls on in `period`: the original day, or the month's last day.
pub fn due_date(day: u8, period: Period) -> NaiveDate {
    let last = period.last_day();
    last.with_day(u32::from(day)).unwrap_or(last)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Occurrence<'a> {
    pub item: &'a Item,
    pub due: NaiveDate,
    pub paid: Option<&'a Payment>,
}

impl Occurrence<'_> {
    pub fn is_overdue(&self, today: NaiveDate) -> bool {
        self.paid.is_none() && self.due < today
    }
    /// A paid bill keeps the price it was paid at, even if the bill changes later.
    pub fn amount(&self) -> i64 {
        self.paid.map_or(self.item.amount, |p| p.amount)
    }
    pub fn currency(&self) -> &str {
        self.paid.map_or(&self.item.currency, |p| &p.currency)
    }
}

/// Due date number `n` (from 0) of a bill, before looking at payments.
fn nth(repeat: Repeat, first: NaiveDate, day: u8, n: u32) -> Option<NaiveDate> {
    let months = |step: u32| {
        let index = first.month0() + n.checked_mul(step)?;
        let period = Period::new(first.year() + i32::try_from(index / 12).ok()?, index % 12 + 1)?;
        Some(due_date(day, period))
    };
    let days = |step: u16| {
        first
            .checked_add_days(Days::new(u64::from(n) * u64::from(step)))
            .filter(|d| Period::new(d.year(), d.month()).is_some())
    };
    match repeat {
        Repeat::Weekly => days(7),
        Repeat::Days { every } => days(every.max(1)),
        Repeat::Monthly => months(1),
        Repeat::Yearly => months(12),
        Repeat::Once => (n == 0).then_some(first),
    }
}

/// Every due date from `from` on, in order. Endless in practice, so callers must stop.
pub fn dates(repeat: Repeat, first: NaiveDate, day: u8, from: NaiveDate) -> impl Iterator<Item = NaiveDate> {
    // Start at or just before `from` instead of walking there from the first date.
    let passed = (from - first).num_days().max(0);
    let shortest = match repeat {
        Repeat::Weekly => 7,
        Repeat::Days { every } => i64::from(every.max(1)),
        Repeat::Monthly => 31,
        Repeat::Yearly => 366,
        Repeat::Once => i64::MAX,
    };
    (u32::try_from(passed / shortest).unwrap_or(0)..)
        .map_while(move |n| nth(repeat, first, day, n))
        .skip_while(move |d| *d < from)
}

/// Whether the payment made for `paid` also settles `due`. It does when the schedule was
/// changed afterwards and `due` is merely where that same payment would now fall.
fn settles(repeat: Repeat, paid: NaiveDate, due: NaiveDate) -> bool {
    let apart = (paid - due).num_days().abs();
    match repeat {
        Repeat::Monthly => Period::of(paid) == Period::of(due),
        Repeat::Weekly => apart * 2 < 7,
        Repeat::Days { every } => apart * 2 < i64::from(every),
        Repeat::Yearly => apart <= 182,
        Repeat::Once => apart <= 15,
    }
}

fn unpaid(item: &Item, from: NaiveDate) -> impl Iterator<Item = Occurrence<'_>> {
    dates(item.repeat, item.first, item.day, from)
        .filter(|due| !item.payments.keys().any(|paid| settles(item.repeat, *paid, *due)))
        .map(move |due| Occurrence { item, due, paid: None })
}

/// `item`'s payments due from `from` through `to`, in date order. A date already marked
/// as paid is always kept, including after the schedule is changed.
pub fn between(item: &Item, from: NaiveDate, to: NaiveDate) -> Vec<Occurrence<'_>> {
    if from > to {
        return vec![];
    }
    let paid = item.payments.range(from..=to);
    let mut all: Vec<_> = paid.map(|(due, p)| Occurrence { item, due: *due, paid: Some(p) }).collect();
    all.extend(unpaid(item, from).take_while(|o| o.due <= to));
    all.sort_by_key(|o| o.due);
    all
}

pub fn month(data: &Data, period: Period) -> Vec<Occurrence<'_>> {
    let (from, to) = (period.first_day(), period.last_day());
    let mut all: Vec<_> = data.items.iter().flat_map(|i| between(i, from, to)).collect();
    sort(&mut all);
    all
}

fn sort(list: &mut [Occurrence<'_>]) {
    list.sort_by(|a, b| {
        (a.due, a.item.name.to_lowercase()).cmp(&(b.due, b.item.name.to_lowercase()))
    });
}

/// Every unpaid payment before today, oldest first.
pub fn overdue(data: &Data, today: NaiveDate) -> Vec<Occurrence<'_>> {
    let mut all: Vec<_> = data
        .items
        .iter()
        .flat_map(|item| unpaid(item, item.first).take_while(|o| o.due < today))
        .collect();
    sort(&mut all);
    all
}

/// The next unpaid payment of each item, today or later, soonest first.
pub fn upcoming(data: &Data, today: NaiveDate) -> Vec<Occurrence<'_>> {
    let mut all: Vec<_> = data.items.iter().filter_map(|i| unpaid(i, today).next()).collect();
    sort(&mut all);
    all
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Tomorrow,
    Today,
    /// The day-of reminder, delivered late because the Mac was off or asleep.
    Missed,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Reminder<'a> {
    pub kind: Kind,
    pub payment: Occurrence<'a>,
    /// Identifies this reminder forever. Recorded once delivered, so it can't repeat.
    pub key: String,
}

/// How old a missed due date can be and still get its one late notice.
const LOOK_BACK: Days = Days::new(61);

/// Reminders that should be on screen at `now` and haven't been delivered.
///
/// * the day before, from the reminder time until midnight. After that "due
///   tomorrow" is wrong, so it's dropped and the day-of reminder takes over;
/// * the day itself, from the reminder time;
/// * after the day, if the day-of reminder never got out and the bill is unpaid.
///   Only the latest due date counts, so a month away gives one notice per bill.
pub fn due_reminders(data: &Data, now: NaiveDateTime) -> Vec<Reminder<'_>> {
    let today = now.date();
    let reached = now.time() >= data.settings.remind_at;
    let mut out = Vec::new();

    for item in &data.items {
        // The day-of reminder: due today, or the latest due date already behind us.
        let latest = between(item, today - LOOK_BACK, today).pop();
        if let Some(o) = latest.filter(|o| o.paid.is_none()) {
            let key = format!("{}|{}|day", item.id, o.due);
            let kind = if o.due == today { Kind::Today } else { Kind::Missed };
            // A bill added after its date was never going to be reminded about.
            let existed = item.since.date() <= o.due;
            let ready = kind == Kind::Missed || reached;
            if ready && existed && !data.sent.contains(&key) {
                out.push(Reminder { kind, payment: o, key });
            }
        }

        if let Some(tomorrow) = today.checked_add_days(Days::new(1))
            && reached
            && let Some(o) = between(item, tomorrow, tomorrow).pop().filter(|o| o.paid.is_none())
        {
            let key = format!("{}|{}|before", item.id, o.due);
            if !data.sent.contains(&key) {
                out.push(Reminder { kind: Kind::Tomorrow, payment: o, key });
            }
        }
    }
    out
}

/// Forget delivery records too old to matter. They only guard recent dates.
pub fn prune_sent(data: &mut Data, today: NaiveDate) {
    let cutoff = today - Days::new(120);
    data.sent.retain(|key| {
        key.split('|')
            .nth(1)
            .and_then(|d| d.parse::<NaiveDate>().ok())
            .is_none_or(|d| d >= cutoff)
    });
}

pub fn default_remind_at() -> NaiveTime {
    NaiveTime::from_hms_opt(9, 0, 0).expect("valid time")
}
