import { invoke } from "@tauri-apps/api/core";

export type Payment = {
  id: string;
  name: string;
  icon: string;
  note: string;
  /** "Weekly", "Every 30 days", "Monthly", "Yearly" or "Once". */
  repeats: string;
  /** With `id`, identifies this one payment. A bill can be due several times in a month. */
  due: string;
  days: number;
  amount: string;
  state: "paid" | "overdue" | "due";
};
export type Cell = { date: string; outside: boolean; payments: Payment[] };
export type Total = { currency: string; total: string; paid: string; left: string; paid_share: number };
export type Currency = { code: string; symbol: string; decimals: number; group: string; point: string };
export type Repeat =
  | { kind: "weekly" | "monthly" | "yearly" | "once" }
  | { kind: "days"; every: number };
export type Settings = { remind_at: string; show_countdown: boolean; currency: string; theme: "light" | "dark" | "system" };
export type View = {
  today: string;
  period: string;
  prev: string;
  next: string;
  weeks: Cell[][];
  overdue: Payment[];
  upcoming: Payment[];
  totals: Total[];
  count: number;
  settings: Settings;
  currencies: Currency[];
  problem: string | null;
};
export type System = {
  notifications: "allowed" | "denied" | "undecided" | "unavailable";
  launch_at_login: boolean;
};
export type ItemInput = {
  name: string;
  icon: string;
  amount: number;
  currency: string;
  repeat: Repeat;
  /** First due date. */
  first: string;
  /** Monthly and yearly: the wanted day, kept when a short month moves `first` earlier. */
  day: number;
  note: string;
};
export type Item = ItemInput & { id: string };

export const api = {
  view: (period: string | null) => invoke<View>("get_view", { period }),
  system: () => invoke<System>("get_system"),
  item: (id: string) => invoke<Item | null>("get_item", { id }),
  startOptions: (day: number, current: string | null) =>
    invoke<[string[], string]>("get_start_options", { day, current }),
  nextDates: (repeat: Repeat, first: string, day: number) =>
    invoke<string[]>("get_next_dates", { repeat, first, day }),
  save: (id: string | null, input: ItemInput) => invoke<string>("save_item", { id, input }),
  remove: (id: string) => invoke<void>("delete_item", { id }),
  setPaid: (p: Payment, paid: boolean) =>
    invoke<void>("set_paid", { id: p.id, due: p.due, paid }),
  saveSettings: (s: Settings) =>
    invoke<void>("save_settings", {
      remindAt: s.remind_at.slice(0, 5),
      showCountdown: s.show_countdown,
      currency: s.currency,
      theme: s.theme,
    }),
  launchAtLogin: (on: boolean) => invoke<void>("set_launch_at_login", { on }),
  askPermission: () => invoke<void>("ask_permission"),
  testNotification: () => invoke<void>("test_notification"),
  openNotificationSettings: () => invoke<void>("open_notification_settings"),
  dismissProblem: () => invoke<void>("dismiss_problem"),
  hide: () => invoke<void>("hide"),
  quit: () => invoke<void>("quit"),
};

// Making a formatter is slow and a month needs dozens, so each kind is made once.
const formatters = new Map<string, Intl.DateTimeFormat>();

/** Dates arrive as "2026-12-27". Built from parts so no time zone can shift them. */
export function formatDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  const kind = JSON.stringify(options);
  let formatter = formatters.get(kind);
  if (!formatter) formatters.set(kind, (formatter = new Intl.DateTimeFormat("en-GB", options)));
  return formatter.format(new Date(y, m - 1, d));
}
