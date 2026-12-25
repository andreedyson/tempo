use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::str::FromStr;

use chrono::{Datelike, Days, NaiveDate, NaiveDateTime, NaiveTime};
use serde::{Deserialize, Serialize};

/// A calendar month, written "2026-12".
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Period {
    pub year: i32,
    pub month: u32,
}

impl Period {
    pub fn new(year: i32, month: u32) -> Option<Self> {
        ((2000..=2200).contains(&year) && (1..=12).contains(&month)).then_some(Self { year, month })
    }
    pub fn of(date: NaiveDate) -> Self {
        Self { year: date.year(), month: date.month() }
    }
    pub fn next(self) -> Self {
        if self.month == 12 {
            Self { year: self.year + 1, month: 1 }
        } else {
            Self { month: self.month + 1, ..self }
        }
    }
    pub fn prev(self) -> Self {
        if self.month == 1 {
            Self { year: self.year - 1, month: 12 }
        } else {
            Self { month: self.month - 1, ..self }
        }
    }
    pub fn first_day(self) -> NaiveDate {
        NaiveDate::from_ymd_opt(self.year, self.month, 1).expect("valid month")
    }
    pub fn last_day(self) -> NaiveDate {
        self.next().first_day() - Days::new(1)
    }
}

impl fmt::Display for Period {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:04}-{:02}", self.year, self.month)
    }
}

impl FromStr for Period {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, String> {
        s.split_once('-')
            .and_then(|(y, m)| Self::new(y.parse().ok()?, m.parse().ok()?))
            .ok_or_else(|| format!("Not a month: {s}"))
    }
}
impl TryFrom<String> for Period {
    type Error = String;
    fn try_from(s: String) -> Result<Self, String> {
        s.parse()
    }
}
impl From<Period> for String {
    fn from(p: Period) -> Self {
        p.to_string()
    }
}

/// How often a bill comes back, counted from its first due date.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Repeat {
    Weekly,
    #[default]
    Monthly,
    Yearly,
    Once,
    /// A fixed number of days, like prepaid internet that lasts 30 days.
    Days { every: u16 },
}

impl fmt::Display for Repeat {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Weekly => f.write_str("Weekly"),
            Self::Monthly => f.write_str("Monthly"),
            Self::Yearly => f.write_str("Yearly"),
            Self::Once => f.write_str("Once"),
            Self::Days { every } => write!(f, "Every {every} days"),
        }
    }
}

/// One due date marked as paid, frozen as it was at that moment.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Payment {
    pub due: NaiveDate,
    pub amount: i64,
    pub currency: String,
    pub paid_at: NaiveDateTime,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(try_from = "StoredItem")]
pub struct Item {
    pub id: String,
    pub name: String,
    /// "brand:claude" or "category:internet".
    pub icon: String,
    /// In the currency's smallest unit used by the app (cents for USD, rupiah for IDR).
    pub amount: i64,
    pub currency: String,
    pub repeat: Repeat,
    /// First due date.
    pub first: NaiveDate,
    /// Monthly and yearly: the original day, 1 to 31. Never overwritten by a short month.
    pub day: u8,
    pub note: String,
    /// When this schedule took effect. Due dates before it never trigger a late notice,
    /// so entering an old bill doesn't immediately nag about it.
    pub since: NaiveDateTime,
    /// By due date.
    pub payments: BTreeMap<NaiveDate, Payment>,
}

/// An item as found on disk. Version 1 only knew monthly bills: it had a start month
/// instead of a first date, and filed payments under their month.
#[derive(Deserialize)]
struct StoredItem {
    id: String,
    name: String,
    icon: String,
    amount: i64,
    currency: String,
    #[serde(default)]
    repeat: Repeat,
    first: Option<NaiveDate>,
    start: Option<Period>,
    day: u8,
    #[serde(default)]
    note: String,
    since: NaiveDateTime,
    #[serde(default)]
    payments: BTreeMap<String, Payment>,
}

impl TryFrom<StoredItem> for Item {
    type Error = String;
    fn try_from(s: StoredItem) -> Result<Self, String> {
        let first = s
            .first
            .or_else(|| s.start.map(|p| crate::schedule::due_date(s.day, p)))
            .ok_or("A payment has no first date.")?;
        Ok(Self {
            id: s.id,
            name: s.name,
            icon: s.icon,
            amount: s.amount,
            currency: s.currency,
            repeat: s.repeat,
            first,
            day: s.day,
            note: s.note,
            since: s.since,
            payments: s.payments.into_values().map(|p| (p.due, p)).collect(),
        })
    }
}

/// What the add/edit form sends.
#[derive(Debug, Clone, Deserialize)]
pub struct ItemInput {
    pub name: String,
    pub icon: String,
    pub amount: i64,
    pub currency: String,
    pub repeat: Repeat,
    pub first: NaiveDate,
    pub day: u8,
    #[serde(default)]
    pub note: String,
}

impl ItemInput {
    pub fn check(mut self) -> Result<Self, String> {
        self.name = self.name.trim().to_owned();
        self.note = self.note.trim().to_owned();
        if self.name.is_empty() {
            return Err("Give this payment a name.".into());
        }
        if self.name.chars().count() > 80 || self.note.chars().count() > 200 {
            return Err("That text is too long.".into());
        }
        if !(2000..=2200).contains(&self.first.year()) {
            return Err("Choose a first payment date.".into());
        }
        if self.repeat == Repeat::Monthly {
            if !(1..=31).contains(&self.day) {
                return Err("The due day must be between 1 and 31.".into());
            }
            self.first = crate::schedule::due_date(self.day, Period::of(self.first));
        } else {
            self.day = self.first.day() as u8;
        }
        if let Repeat::Days { every } = self.repeat
            && !(2..=366).contains(&every)
        {
            return Err("Enter a number of days from 2 to 366.".into());
        }
        // Stays exact in JavaScript numbers, even when many are summed.
        if !(1..=1_000_000_000_000).contains(&self.amount) {
            return Err("Enter an amount above zero.".into());
        }
        if self.currency.len() != 3 || !self.currency.bytes().all(|b| b.is_ascii_uppercase()) {
            return Err("Choose a currency.".into());
        }
        Ok(self)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Light,
    Dark,
    /// Follow the Mac.
    System,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub remind_at: NaiveTime,
    pub show_countdown: bool,
    pub currency: String,
    pub theme: Theme,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            remind_at: crate::schedule::default_remind_at(),
            show_countdown: true,
            currency: "USD".into(),
            theme: Theme::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Data {
    pub version: u32,
    pub items: Vec<Item>,
    #[serde(default)]
    pub settings: Settings,
    /// Keys of reminders already delivered.
    #[serde(default)]
    pub sent: BTreeSet<String>,
}

impl Default for Data {
    fn default() -> Self {
        Self { version: 2, items: vec![], settings: Settings::default(), sent: BTreeSet::new() }
    }
}

impl Data {
    pub fn add(&mut self, input: ItemInput, now: NaiveDateTime) -> Result<String, String> {
        let i = input.check()?;
        let id = uuid::Uuid::new_v4().to_string();
        self.items.push(Item {
            id: id.clone(),
            name: i.name,
            icon: i.icon,
            amount: i.amount,
            currency: i.currency,
            repeat: i.repeat,
            first: i.first,
            day: i.day,
            note: i.note,
            since: now,
            payments: BTreeMap::new(),
        });
        Ok(id)
    }

    pub fn edit(&mut self, id: &str, input: ItemInput, now: NaiveDateTime) -> Result<(), String> {
        let i = input.check()?;
        let item = self.item_mut(id)?;
        item.name = i.name;
        item.icon = i.icon;
        item.amount = i.amount;
        item.currency = i.currency;
        if (item.repeat, item.first, item.day) != (i.repeat, i.first, i.day) {
            item.since = now;
        }
        item.repeat = i.repeat;
        item.first = i.first;
        item.day = i.day;
        item.note = i.note;
        Ok(())
    }

    pub fn delete(&mut self, id: &str) -> Result<(), String> {
        self.item_mut(id)?;
        self.items.retain(|i| i.id != id);
        self.sent.retain(|k| !k.starts_with(id));
        Ok(())
    }

    pub fn set_paid(
        &mut self,
        id: &str,
        due: NaiveDate,
        paid: bool,
        now: NaiveDateTime,
    ) -> Result<(), String> {
        let item = self.item_mut(id)?;
        if !paid {
            if item.payments.remove(&due).is_some() {
                item.since = now; // They're looking at it: no late notice on top.
            }
        } else if !item.payments.contains_key(&due) {
            if crate::schedule::between(item, due, due).is_empty() {
                return Err("There is no payment on that date.".into());
            }
            let payment = Payment {
                due,
                amount: item.amount,
                currency: item.currency.clone(),
                paid_at: now,
            };
            item.payments.insert(due, payment);
        }
        Ok(())
    }

    fn item_mut(&mut self, id: &str) -> Result<&mut Item, String> {
        self.items.iter_mut().find(|i| i.id == id).ok_or_else(|| "That payment no longer exists.".into())
    }
}
