//! What the popover draws. All date rules are applied here, so the UI never does date maths.

use std::collections::BTreeMap;

use chrono::{Datelike, Days, NaiveDate};
use serde::Serialize;

use crate::model::{Data, Item, Period, Settings};
use crate::money::{self, Currency};
use crate::schedule::{self, Occurrence};

#[derive(Serialize)]
pub struct PaymentView {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub note: String,
    pub repeats: String,
    pub due: NaiveDate,
    /// Days from today. Negative is in the past.
    pub days: i64,
    pub amount: String,
    pub state: &'static str,
}

fn payment(o: &Occurrence, today: NaiveDate) -> PaymentView {
    PaymentView {
        id: o.item.id.clone(),
        name: o.item.name.clone(),
        icon: o.item.icon.clone(),
        note: o.item.note.clone(),
        repeats: o.item.repeat.to_string(),
        due: o.due,
        days: (o.due - today).num_days(),
        amount: money::format(o.amount(), o.currency()),
        state: match () {
            () if o.paid.is_some() => "paid",
            () if o.is_overdue(today) => "overdue",
            () => "due",
        },
    }
}

#[derive(Serialize)]
pub struct Cell {
    pub date: NaiveDate,
    pub outside: bool,
    pub payments: Vec<PaymentView>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Total {
    pub currency: String,
    pub total: String,
    pub paid: String,
    pub left: String,
    pub paid_share: f64,
}

#[derive(Serialize)]
pub struct View {
    pub today: NaiveDate,
    pub period: Period,
    pub prev: Period,
    pub next: Period,
    pub weeks: Vec<Vec<Cell>>,
    pub overdue: Vec<PaymentView>,
    pub upcoming: Vec<PaymentView>,
    pub totals: Vec<Total>,
    pub count: usize,
    pub settings: Settings,
    pub currencies: &'static [Currency],
    pub problem: Option<String>,
}

/// `first_weekday`: 0 is Sunday.
pub fn build(data: &Data, period: Period, today: NaiveDate, first_weekday: u32) -> View {
    let list = schedule::month(data, period);
    let first = period.first_day();
    let lead = (first.weekday().num_days_from_sunday() + 7 - first_weekday) % 7;
    let start = first - Days::new(u64::from(lead));
    let days = (lead + period.last_day().day()).div_ceil(7) * 7;
    let cells: Vec<Cell> = (0..days)
        .map(|i| {
            let date = start + Days::new(u64::from(i));
            let payments = list.iter().filter(|o| o.due == date).map(|o| payment(o, today)).collect();
            Cell { date, outside: Period::of(date) != period, payments }
        })
        .collect();
    let mut weeks: Vec<Vec<Cell>> = Vec::new();
    for cell in cells {
        match weeks.last_mut() {
            Some(week) if week.len() < 7 => week.push(cell),
            _ => weeks.push(vec![cell]),
        }
    }
    let views = |v: Vec<Occurrence>| v.iter().map(|o| payment(o, today)).collect();
    View {
        today,
        period,
        prev: period.prev(),
        next: period.next(),
        weeks,
        overdue: views(schedule::overdue(data, today)),
        upcoming: views(schedule::upcoming(data, today)),
        totals: totals(&list),
        count: data.items.len(),
        settings: data.settings.clone(),
        currencies: money::CURRENCIES,
        problem: None,
    }
}

/// One line per currency. Never converted, never added together.
pub fn totals(list: &[Occurrence]) -> Vec<Total> {
    let mut sums: BTreeMap<&str, (i64, i64)> = BTreeMap::new();
    for o in list {
        let sum = sums.entry(o.currency()).or_default();
        sum.0 += o.amount();
        if o.paid.is_some() {
            sum.1 += o.amount();
        }
    }
    sums.into_iter()
        .map(|(code, (total, paid))| Total {
            currency: code.into(),
            total: money::format(total, code),
            paid: money::format(paid, code),
            left: money::format(total - paid, code),
            paid_share: paid as f64 / total as f64,
        })
        .collect()
}

/// The text beside the menu bar icon: the most pressing unpaid payment.
pub fn countdown(data: &Data, today: NaiveDate) -> Option<String> {
    if let Some(o) = schedule::overdue(data, today).first() {
        return Some(format!("{}d late", (today - o.due).num_days()));
    }
    let next = schedule::upcoming(data, today);
    Some(match (next.first()?.due - today).num_days() {
        0 => "Today".into(),
        n => format!("{n}d"),
    })
}

/// First-payment choices for a monthly bill: from two months back to a year ahead,
/// plus the default, the next time this day comes round.
pub fn start_options(day: u8, today: NaiveDate, current: Option<NaiveDate>) -> (Vec<NaiveDate>, NaiveDate) {
    let this = Period::of(today);
    let current = current.map(Period::of);
    let default = if schedule::due_date(day, this) >= today { this } else { this.next() };
    let mut period = this.prev().prev();
    if let Some(c) = current {
        period = period.min(c);
    }
    let end = (0..12).fold(this, |p, _| p.next()).max(current.unwrap_or(this));
    let mut list = Vec::new();
    while period <= end {
        list.push(schedule::due_date(day, period));
        period = period.next();
    }
    (list, schedule::due_date(day, default))
}

/// The stored item, for the edit form.
pub fn item<'a>(data: &'a Data, id: &str) -> Option<&'a Item> {
    data.items.iter().find(|i| i.id == id)
}
