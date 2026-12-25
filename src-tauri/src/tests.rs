use chrono::{NaiveDate, NaiveDateTime};

use crate::model::{Data, ItemInput, Period, Repeat};
use crate::reminders::message;
use crate::schedule::{self, Kind, due_date, due_reminders};
use crate::store::Store;
use crate::{money, view};

fn d(s: &str) -> NaiveDate {
    s.parse().unwrap()
}
fn t(s: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
}
fn p(s: &str) -> Period {
    s.parse().unwrap()
}
fn input(name: &str, day: u8, start: &str) -> ItemInput {
    ItemInput {
        name: name.into(),
        icon: "category:internet".into(),
        amount: 2000,
        currency: "USD".into(),
        repeat: Repeat::Monthly,
        first: due_date(day, p(start)),
        day,
        note: String::new(),
    }
}
fn with(day: u8, start: &str, now: &str) -> (Data, String) {
    let mut data = Data::default();
    let id = data.add(input("Internet", day, start), t(now)).unwrap();
    (data, id)
}
fn kinds(data: &Data, now: &str) -> Vec<(Kind, String)> {
    due_reminders(data, t(now)).into_iter().map(|r| (r.kind, r.payment.due.to_string())).collect()
}
/// What the background loop does: deliver, then record.
fn deliver(data: &mut Data, now: &str) -> Vec<Kind> {
    let sent: Vec<_> = due_reminders(data, t(now)).into_iter().map(|r| (r.kind, r.key)).collect();
    data.sent.extend(sent.iter().map(|s| s.1.clone()));
    sent.into_iter().map(|s| s.0).collect()
}

// Month ends

#[test]
fn day_31_uses_the_last_day_then_returns() {
    let due: Vec<_> = ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05"]
        .map(|m| due_date(31, p(m)).to_string())
        .to_vec();
    assert_eq!(due, ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
}

#[test]
fn days_29_and_30_in_february() {
    assert_eq!(due_date(29, p("2027-02")), d("2027-02-28"));
    assert_eq!(due_date(30, p("2027-02")), d("2027-02-28"));
    assert_eq!(due_date(29, p("2028-02")), d("2028-02-29"));
    assert_eq!(due_date(30, p("2028-02")), d("2028-02-29"));
    assert_eq!(due_date(30, p("2028-03")), d("2028-03-30"));
}

#[test]
fn starting_or_paying_in_a_short_month_keeps_the_original_day() {
    let (mut data, id) = with(31, "2027-02", "2027-02-01 10:00");
    data.set_paid(&id, d("2027-02-28"), true, t("2027-02-28 10:00")).unwrap();
    let up = schedule::upcoming(&data, d("2027-02-28"));
    assert_eq!(up[0].due, d("2027-03-31"));
}

#[test]
fn reminders_follow_the_shortened_date() {
    let (data, _) = with(31, "2027-01", "2027-02-10 10:00");
    assert_eq!(kinds(&data, "2027-02-27 09:00"), [(Kind::Tomorrow, "2027-02-28".into())]);
    // Tomorrow in a different month, and in a different year.
    let (data, _) = with(1, "2027-01", "2026-12-25 10:00");
    assert_eq!(kinds(&data, "2026-12-31 09:00"), [(Kind::Tomorrow, "2027-01-01".into())]);
    assert_eq!(kinds(&data, "2027-01-31 09:00").last().unwrap().1, "2027-02-01");
}

// Other rhythms

fn repeating(repeat: Repeat, first: &str, now: &str) -> (Data, String) {
    let mut data = Data::default();
    let mut i = input("Internet", 1, "2026-12");
    (i.repeat, i.first) = (repeat, d(first));
    let id = data.add(i, t(now)).unwrap();
    (data, id)
}
fn due_in(data: &Data, month: &str) -> Vec<String> {
    schedule::month(data, p(month)).iter().map(|o| o.due.to_string()).collect()
}
const DAYS_30: Repeat = Repeat::Days { every: 30 };

#[test]
fn every_30_days_moves_earlier_each_month() {
    let (data, _) = repeating(DAYS_30, "2026-12-06", "2026-12-01 10:00");
    assert!(due_in(&data, "2026-11").is_empty());
    assert_eq!(due_in(&data, "2026-12"), ["2026-12-06"]);
    assert_eq!(due_in(&data, "2027-01"), ["2027-01-05"]);
    assert_eq!(due_in(&data, "2027-02"), ["2027-02-04"]);
    assert_eq!(due_in(&data, "2027-03"), ["2027-03-06"]);
    // Two in one month, and none in a short one.
    let (data, _) = repeating(DAYS_30, "2027-01-01", "2026-12-01 10:00");
    assert_eq!(due_in(&data, "2027-01"), ["2027-01-01", "2027-01-31"]);
    assert!(due_in(&data, "2027-02").is_empty());
    assert_eq!(due_in(&data, "2027-03"), ["2027-03-02"]);
}

#[test]
fn weekly_yearly_and_once() {
    let (data, _) = repeating(Repeat::Weekly, "2026-12-04", "2026-12-01 10:00");
    assert_eq!(due_in(&data, "2026-12"), ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"]);
    assert_eq!(due_in(&data, "2027-01")[0], "2027-01-01");
    let (data, _) = repeating(Repeat::Yearly, "2024-02-29", "2024-01-01 10:00");
    assert_eq!(due_in(&data, "2027-02"), ["2027-02-28"]);
    assert_eq!(due_in(&data, "2028-02"), ["2028-02-29"]);
    assert!(due_in(&data, "2027-03").is_empty());
    let (mut data, id) = repeating(Repeat::Once, "2026-12-30", "2026-12-01 10:00");
    assert_eq!(due_in(&data, "2026-12"), ["2026-12-30"]);
    assert!(due_in(&data, "2027-12").is_empty());
    data.set_paid(&id, d("2026-12-30"), true, t("2026-12-20 10:00")).unwrap();
    assert!(schedule::upcoming(&data, d("2026-12-20")).is_empty());
    assert_eq!(view::countdown(&data, d("2027-06-01")), None);
}

#[test]
fn far_away_dates_match_counting_one_by_one() {
    for (repeat, step) in [(Repeat::Weekly, 7), (DAYS_30, 30), (Repeat::Days { every: 2 }, 2)] {
        let (data, _) = repeating(repeat, "2020-01-01", "2020-01-01 10:00");
        let mut slow = d("2020-01-01");
        while slow < d("2027-05-01") {
            slow = slow + chrono::Days::new(step);
        }
        assert_eq!(due_in(&data, "2027-05")[0], slow.to_string());
    }
    let (data, _) = with(31, "2015-01", "2015-01-01 10:00");
    assert_eq!(due_in(&data, "2027-05"), ["2027-05-31"]);
}

#[test]
fn each_week_is_paid_and_reminded_on_its_own() {
    let (mut data, id) = repeating(Repeat::Weekly, "2026-12-04", "2026-12-01 10:00");
    assert_eq!(deliver(&mut data, "2026-12-03 09:00"), [Kind::Tomorrow]);
    assert_eq!(deliver(&mut data, "2026-12-04 09:00"), [Kind::Today]);
    data.set_paid(&id, d("2026-12-04"), true, t("2026-12-04 10:00")).unwrap();
    let up = schedule::upcoming(&data, d("2026-12-04"));
    assert_eq!(up[0].due, d("2026-12-11"));
    assert_eq!(deliver(&mut data, "2026-12-10 09:00"), [Kind::Tomorrow]);
    let totals = view::totals(&schedule::month(&data, p("2026-12")));
    assert_eq!((&*totals[0].total, &*totals[0].left), ("$80.00", "$60.00"));
    // Three weeks away: one notice, for the latest.
    assert_eq!(kinds(&data, "2026-12-29 07:00"), [(Kind::Missed, "2026-12-25".into())]);
}

#[test]
fn reminders_follow_a_30_day_bill_into_the_next_month() {
    let (mut data, id) = repeating(DAYS_30, "2026-12-06", "2026-12-01 10:00");
    data.set_paid(&id, d("2026-12-06"), true, t("2026-12-06 10:00")).unwrap();
    assert!(kinds(&data, "2027-01-03 09:00").is_empty());
    assert_eq!(deliver(&mut data, "2027-01-04 09:00"), [Kind::Tomorrow]);
    assert_eq!(deliver(&mut data, "2027-01-05 09:00"), [Kind::Today]);
    assert!(kinds(&data, "2027-01-06 09:00").is_empty(), "not the 6th any more");
}

#[test]
fn switching_a_paid_monthly_bill_to_30_days_does_not_ask_twice() {
    let (mut data, id) = with(6, "2026-12", "2026-12-01 10:00");
    data.set_paid(&id, d("2026-12-06"), true, t("2026-12-06 10:00")).unwrap();
    let mut change = input("Internet", 6, "2026-12");
    (change.repeat, change.first) = (DAYS_30, d("2026-12-07"));
    data.edit(&id, change, t("2026-12-25 10:00")).unwrap();
    assert!(schedule::overdue(&data, d("2026-12-25")).is_empty());
    assert_eq!(due_in(&data, "2026-12"), ["2026-12-06"]);
    assert_eq!(schedule::upcoming(&data, d("2026-12-25"))[0].due, d("2027-01-06"));
}

#[test]
fn only_real_due_dates_can_be_paid() {
    let (mut data, id) = repeating(DAYS_30, "2026-12-06", "2026-12-01 10:00");
    assert!(data.set_paid(&id, d("2027-01-06"), true, t("2026-12-06 10:00")).is_err());
    assert!(data.set_paid(&id, d("2027-01-05"), true, t("2026-12-06 10:00")).is_ok());
    let mut bad = input("x", 1, "2026-12");
    bad.repeat = Repeat::Days { every: 1 };
    assert!(data.add(bad, t("2026-12-01 10:00")).is_err());
}

#[test]
fn a_version_1_file_opens_unchanged_and_is_backed_up() {
    let dir = temp_dir();
    std::fs::create_dir_all(&dir).unwrap();
    let old = r#"{"version":1,"items":[{"id":"a","name":"Rent","icon":"category:rent","amount":100,"currency":"IDR","day":31,"start":"2026-11","note":"n","since":"2026-11-01T10:00:00","payments":{"2026-11":{"due":"2026-11-30","amount":90,"currency":"IDR","paid_at":"2026-11-30T10:00:00"}}}],"sent":["a|2026-11-30|day"]}"#;
    std::fs::write(dir.join("tempo.json"), old).unwrap();
    let mut s = Store::open(&dir).unwrap();
    assert!(s.problem.is_none());
    assert_eq!(std::fs::read_to_string(dir.join("tempo-v1-backup.json")).unwrap(), old);
    assert_eq!(due_in(&s.data, "2026-11"), ["2026-11-30"]);
    assert_eq!(schedule::month(&s.data, p("2026-11"))[0].amount(), 90);
    assert_eq!(due_in(&s.data, "2026-12"), ["2026-12-31"]);
    assert!(s.data.sent.contains("a|2026-11-30|day"));
    // Saved in the new format and read back the same.
    s.change(|d| d.set_paid("a", "2026-12-31".parse().unwrap(), true, t("2026-12-25 10:00"))).unwrap();
    let again = Store::open(&dir).unwrap();
    assert_eq!(again.data, s.data);
    assert_eq!(std::fs::read_to_string(dir.join("tempo-v1-backup.json")).unwrap(), old);
    std::fs::remove_dir_all(dir).unwrap();
}

// Paid and overdue

#[test]
fn paid_belongs_to_one_month_and_can_be_undone() {
    let (mut data, id) = with(27, "2026-12", "2026-12-01 10:00");
    data.set_paid(&id, d("2026-12-27"), true, t("2026-12-20 10:00")).unwrap();
    assert!(schedule::month(&data, p("2026-12"))[0].paid.is_some());
    assert!(schedule::month(&data, p("2027-01"))[0].paid.is_none());
    assert_eq!(schedule::upcoming(&data, d("2026-12-20"))[0].due, d("2027-01-27"));

    data.set_paid(&id, d("2026-12-27"), false, t("2026-12-20 10:01")).unwrap();
    assert_eq!(schedule::upcoming(&data, d("2026-12-20"))[0].due, d("2026-12-27"));
}

#[test]
fn paying_stops_reminders_and_undo_brings_them_back() {
    let (mut data, id) = with(27, "2026-12", "2026-12-01 10:00");
    assert_eq!(deliver(&mut data, "2026-12-26 09:00"), [Kind::Tomorrow]);
    data.set_paid(&id, d("2026-12-27"), true, t("2026-12-26 12:00")).unwrap();
    assert!(kinds(&data, "2026-12-27 09:00").is_empty());
    assert!(kinds(&data, "2026-12-29 09:00").is_empty());
    data.set_paid(&id, d("2026-12-27"), false, t("2026-12-26 12:01")).unwrap();
    assert_eq!(deliver(&mut data, "2026-12-27 09:00"), [Kind::Today]);
}

#[test]
fn unpaid_past_payments_are_overdue_not_paid() {
    let (data, _) = with(10, "2026-10", "2026-10-01 10:00");
    assert!(schedule::overdue(&data, d("2026-10-10")).is_empty(), "not overdue on the day itself");
    let late: Vec<_> =
        schedule::overdue(&data, d("2026-12-25")).iter().map(|o| o.due.to_string()).collect();
    assert_eq!(late, ["2026-10-10", "2026-11-10", "2026-12-10"]);
    assert_eq!(view::countdown(&data, d("2026-10-13")).unwrap(), "3d late");
}

#[test]
fn a_paid_month_keeps_its_price_date_and_currency() {
    let (mut data, id) = with(10, "2026-12", "2026-12-01 10:00");
    data.set_paid(&id, d("2026-12-10"), true, t("2026-12-10 10:00")).unwrap();
    let mut change = input("Internet", 28, "2027-01");
    (change.amount, change.currency) = (350_000, "IDR".into());
    data.edit(&id, change, t("2026-12-11 10:00")).unwrap();
    let dec = schedule::month(&data, p("2026-12"));
    assert_eq!((dec.len(), dec[0].amount(), dec[0].currency()), (1, 2000, "USD"));
    assert_eq!(dec[0].due, d("2026-12-10"));
    let jan = schedule::month(&data, p("2027-01"));
    assert_eq!((jan[0].amount(), jan[0].due), (350_000, d("2027-01-28")));
}

#[test]
fn nothing_is_due_before_the_first_month() {
    let (data, _) = with(10, "2027-01", "2026-12-25 10:00");
    assert!(schedule::month(&data, p("2026-12")).is_empty());
    assert!(schedule::overdue(&data, d("2026-12-25")).is_empty());
    assert!(kinds(&data, "2026-12-25 09:00").is_empty());
}

// Reminder timing

#[test]
fn one_the_day_before_and_one_on_the_day_at_the_chosen_time() {
    let (mut data, _) = with(27, "2026-12", "2026-12-01 10:00");
    assert!(deliver(&mut data, "2026-12-25 23:59").is_empty());
    assert!(deliver(&mut data, "2026-12-26 08:59").is_empty());
    assert_eq!(deliver(&mut data, "2026-12-26 09:00"), [Kind::Tomorrow]);
    assert!(deliver(&mut data, "2026-12-26 09:01").is_empty());
    assert!(deliver(&mut data, "2026-12-27 08:59").is_empty());
    assert_eq!(deliver(&mut data, "2026-12-27 09:00"), [Kind::Today]);
    assert!(deliver(&mut data, "2026-12-28 09:00").is_empty());
    // And again next month.
    assert_eq!(deliver(&mut data, "2027-01-26 09:00"), [Kind::Tomorrow]);
}

#[test]
fn changing_the_time_moves_pending_reminders_without_repeating_sent_ones() {
    let (mut data, _) = with(27, "2026-12", "2026-12-01 10:00");
    data.settings.remind_at = "07:30:00".parse().unwrap();
    assert!(kinds(&data, "2026-12-26 07:29").is_empty());
    assert_eq!(deliver(&mut data, "2026-12-26 07:30"), [Kind::Tomorrow]);
    data.settings.remind_at = "18:00:00".parse().unwrap();
    assert!(kinds(&data, "2026-12-26 18:00").is_empty());
}

// Missed reminders

#[test]
fn asleep_at_reminder_time_gets_it_later_that_day_once() {
    let (mut data, _) = with(27, "2026-12", "2026-12-01 10:00");
    assert_eq!(deliver(&mut data, "2026-12-26 21:40"), [Kind::Tomorrow]);
    assert!(deliver(&mut data, "2026-12-26 21:41").is_empty());
}

#[test]
fn a_missed_day_before_is_dropped_once_it_would_be_wrong() {
    let (mut data, _) = with(27, "2026-12", "2026-12-01 10:00");
    assert!(deliver(&mut data, "2026-12-27 08:00").is_empty());
    assert_eq!(deliver(&mut data, "2026-12-27 09:00"), [Kind::Today]);
}

#[test]
fn off_through_the_due_date_gives_one_late_notice() {
    let (mut data, _) = with(27, "2026-12", "2026-12-01 10:00");
    assert_eq!(deliver(&mut data, "2026-12-30 07:00"), [Kind::Missed]);
    assert!(deliver(&mut data, "2026-12-30 09:00").is_empty());
    assert!(deliver(&mut data, "2027-01-03 09:00").is_empty());
}

#[test]
fn months_away_still_gives_only_one_notice_per_bill() {
    let (mut data, _) = with(10, "2026-09", "2026-09-01 10:00");
    assert_eq!(kinds(&data, "2026-12-05 09:00"), [(Kind::Missed, "2026-11-10".into())]);
    deliver(&mut data, "2026-12-05 09:00");
    assert!(deliver(&mut data, "2026-12-05 09:01").is_empty());
}

#[test]
fn a_paid_bill_has_no_late_notice() {
    let (mut data, id) = with(27, "2026-12", "2026-12-01 10:00");
    data.set_paid(&id, d("2026-12-27"), true, t("2026-12-20 10:00")).unwrap();
    assert!(kinds(&data, "2026-12-30 09:00").is_empty());
}

#[test]
fn entering_moving_or_unpaying_an_old_bill_does_not_nag() {
    let (mut data, id) = with(20, "2026-12", "2026-12-25 10:00");
    assert!(kinds(&data, "2026-12-25 10:00").is_empty(), "added after its date");
    data.edit(&id, input("Internet", 22, "2026-12"), t("2026-12-25 11:00")).unwrap();
    assert!(kinds(&data, "2026-12-25 11:00").is_empty(), "moved to a past date");

    let (mut data, id) = with(20, "2026-12", "2026-12-01 10:00");
    data.set_paid(&id, d("2026-12-20"), true, t("2026-12-10 10:00")).unwrap();
    data.set_paid(&id, d("2026-12-20"), false, t("2026-12-25 10:00")).unwrap();
    assert!(kinds(&data, "2026-12-25 10:00").is_empty(), "undone after its date");
    assert_eq!(schedule::overdue(&data, d("2026-12-25")).len(), 1, "but it shows as overdue");
}

#[test]
fn moving_the_due_day_reminds_about_the_new_date() {
    let (mut data, id) = with(27, "2026-12", "2026-12-01 10:00");
    deliver(&mut data, "2026-12-26 09:00");
    data.edit(&id, input("Internet", 29, "2026-12"), t("2026-12-26 10:00")).unwrap();
    assert!(deliver(&mut data, "2026-12-27 09:00").is_empty());
    assert_eq!(deliver(&mut data, "2026-12-28 09:00"), [Kind::Tomorrow]);
}

// Restarts and storage

fn temp_dir() -> std::path::PathBuf {
    std::env::temp_dir().join(format!("tempo-test-{}", uuid::Uuid::new_v4()))
}

#[test]
fn restart_keeps_everything_and_repeats_nothing() {
    let dir = temp_dir();
    {
        let mut s = Store::open(&dir).unwrap();
        let id = s.change(|d| d.add(input("Internet", 27, "2026-12"), t("2026-12-01 10:00"))).unwrap();
        s.change(|data| data.set_paid(&id, d("2027-01-27"), true, t("2026-12-02 10:00"))).unwrap();
        s.change(|d| {
            assert_eq!(deliver(d, "2026-12-26 09:00"), [Kind::Tomorrow]);
            Ok(())
        })
        .unwrap();
    }
    let s = Store::open(&dir).unwrap();
    assert!(kinds(&s.data, "2026-12-26 09:01").is_empty());
    assert_eq!(kinds(&s.data, "2026-12-27 09:00").len(), 1);
    assert!(schedule::month(&s.data, p("2027-01"))[0].paid.is_some());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_unreadable_file_is_kept_not_overwritten() {
    let dir = temp_dir();
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("tempo.json"), "{ broken").unwrap();
    let s = Store::open(&dir).unwrap();
    assert!(s.data.items.is_empty() && s.problem.is_some());
    let kept = std::fs::read_dir(&dir).unwrap().flatten().find(|f| {
        f.file_name().to_string_lossy().starts_with("tempo-unreadable")
    });
    assert_eq!(std::fs::read_to_string(kept.unwrap().path()).unwrap(), "{ broken");
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_rejected_change_changes_nothing() {
    let dir = temp_dir();
    let mut s = Store::open(&dir).unwrap();
    let mut bad = input("  ", 27, "2026-12");
    assert!(s.change(|d| d.add(bad.clone(), t("2026-12-01 10:00"))).is_err());
    bad.name = "x".into();
    bad.day = 32;
    assert!(s.change(|d| d.add(bad, t("2026-12-01 10:00"))).is_err());
    assert!(s.data.items.is_empty());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn delete_removes_the_payment_everywhere() {
    let (mut data, id) = with(27, "2026-11", "2026-11-01 10:00");
    deliver(&mut data, "2026-12-26 09:00");
    data.delete(&id).unwrap();
    assert!(data.sent.is_empty());
    assert!(schedule::month(&data, p("2026-12")).is_empty());
    assert!(kinds(&data, "2026-12-27 09:00").is_empty());
    assert_eq!(view::countdown(&data, d("2026-12-27")), None);
}

#[test]
fn old_delivery_records_are_dropped_recent_ones_kept() {
    let (mut data, _) = with(27, "2026-01", "2026-01-01 10:00");
    data.sent = ["a|2026-01-27|day", "a|2026-12-27|day"].map(String::from).into();
    schedule::prune_sent(&mut data, d("2026-12-28"));
    assert_eq!(data.sent.iter().collect::<Vec<_>>(), ["a|2026-12-27|day"]);
}

#[test]
fn light_is_the_default_theme_also_for_older_files() {
    let old = r#"{"version":1,"items":[],"settings":{"remind_at":"09:00:00","show_countdown":true,"currency":"IDR"}}"#;
    let data: Data = serde_json::from_str(old).unwrap();
    assert_eq!(data.settings.theme, crate::model::Theme::Light);
    assert_eq!(data.settings.currency, "IDR");
}

// What the UI shows

#[test]
fn totals_stay_separate_per_currency() {
    let (mut data, id) = with(27, "2026-12", "2026-12-01 10:00");
    let mut idr = input("Listrik", 5, "2026-12");
    (idr.amount, idr.currency) = (1_350_000, "IDR".into());
    data.add(idr, t("2026-12-01 10:00")).unwrap();
    data.add(input("Claude", 27, "2026-12"), t("2026-12-01 10:00")).unwrap();
    data.set_paid(&id, d("2026-12-27"), true, t("2026-12-20 10:00")).unwrap();
    let totals = view::totals(&schedule::month(&data, p("2026-12")));
    let rows: Vec<_> = totals.iter().map(|x| (&*x.total, &*x.paid, &*x.left)).collect();
    assert_eq!(rows, [("Rp1.350.000", "Rp0", "Rp1.350.000"), ("$40.00", "$20.00", "$20.00")]);
}

#[test]
fn grid_covers_the_month_and_respects_the_first_weekday() {
    let (data, _) = with(31, "2026-12", "2026-12-01 10:00");
    let sunday = view::build(&data, p("2026-12"), d("2026-12-25"), 0);
    assert_eq!(sunday.weeks[0][0].date, d("2026-11-29"));
    assert_eq!(sunday.weeks.len(), 5);
    assert!(sunday.weeks.iter().all(|w| w.len() == 7));
    let monday = view::build(&data, p("2026-12"), d("2026-12-25"), 1);
    assert_eq!(monday.weeks[0][0].date, d("2026-11-30"));
    let shown: Vec<_> = monday.weeks.iter().flatten().filter(|c| !c.payments.is_empty()).collect();
    assert_eq!((shown.len(), shown[0].date), (1, d("2026-12-31")));
}

#[test]
fn countdown_text() {
    let (data, _) = with(27, "2026-12", "2026-12-01 10:00");
    assert_eq!(view::countdown(&data, d("2026-12-25")).unwrap(), "2d");
    assert_eq!(view::countdown(&data, d("2026-12-27")).unwrap(), "Today");
    assert_eq!(view::countdown(&Data::default(), d("2026-12-27")), None);
}

#[test]
fn first_payment_defaults_to_the_next_time_the_day_comes_round() {
    assert_eq!(view::start_options(25, d("2026-12-25"), None).1, d("2026-12-25"));
    assert_eq!(view::start_options(24, d("2026-12-25"), None).1, d("2027-01-24"));
    assert_eq!(view::start_options(31, d("2027-02-28"), None).1, d("2027-02-28"));
    let (list, _) = view::start_options(5, d("2026-12-25"), Some(d("2026-01-05")));
    assert_eq!(list[0], d("2026-01-05"));
}

#[test]
fn money_and_notification_wording() {
    assert_eq!(money::format(1799, "USD"), "$17.99");
    assert_eq!(money::format(100_005, "USD"), "$1,000.05");
    assert_eq!(money::format(350_000, "IDR"), "Rp350.000");
    assert_eq!(money::format(1200, "JPY"), "¥1,200");
    let (data, _) = with(27, "2026-12", "2026-12-01 10:00");
    let text = |now| {
        let r = due_reminders(&data, t(now));
        let m = message(&r[0]);
        (m.title, m.body)
    };
    assert_eq!(
        text("2026-12-26 09:00"),
        ("Internet is due tomorrow".into(), "$20.00 on Sunday 27 December.".into())
    );
    assert_eq!(text("2026-12-27 09:00").0, "Internet is due today");
    assert_eq!(text("2026-12-29 09:00").0, "Internet was due Sunday 27 December");
}
