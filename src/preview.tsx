/* Development only: the popover in a normal browser with sample data and no Rust.
   pnpm dev, then http://localhost:5183/preview.html?theme=dark&data=empty|one|few|full
   It isn't part of the built app. Real date rules live in src-tauri/src/schedule.rs. */
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import type { Payment, Repeat, Settings, View } from "./api";

const query = new URLSearchParams(location.search);
const TODAY = "2026-12-25";
const settings: Settings = {
  remind_at: "09:00:00", show_countdown: true, currency: "USD",
  theme: (query.get("theme") ?? "light") as Settings["theme"],
};
type Row = [id: string, name: string, icon: string, note: string, amount: number, currency: "USD" | "IDR", first: string, repeat: Repeat];
const M: Repeat = { kind: "monthly" };
const all: Row[] = [
  ["a", "Gemini", "brand:gemini", "", 1999, "USD", "2026-12-03", M],
  ["b", "Spotify", "brand:spotify", "", 1199, "USD", "2026-12-12", M],
  ["c", "iCloud+", "brand:icloud", "", 299, "USD", "2026-12-15", M],
  ["d", "Home internet", "category:internet", "Customer 1234", 350000, "IDR", "2026-12-06", { kind: "days", every: 30 }],
  ["e", "Claude", "brand:claude", "Pro plan", 2000, "USD", "2026-12-27", M],
  ["f", "ChatGPT", "brand:chatgpt", "", 2000, "USD", "2026-12-28", M],
  ["g", "Electricity", "category:electricity", "", 612500, "IDR", "2026-12-28", M],
  ["h", "Water", "category:water", "", 98000, "IDR", "2026-12-28", M],
  ["i", "Netflix", "brand:netflix", "", 1799, "USD", "2026-12-30", M],
  ["j", "GitHub", "brand:github", "", 400, "USD", "2026-12-30", M],
  ["k", "Rent", "category:rent", "", 4500000, "IDR", "2026-12-31", M],
  ["l", "Laundry", "category:other", "", 45000, "IDR", "2026-12-04", { kind: "weekly" }],
  ["m", "Domain", "category:hosting", "", 1200, "USD", "2026-12-22", { kind: "yearly" }],
  ["n", "Concert ticket", "category:other", "", 750000, "IDR", "2027-01-16", { kind: "once" }],
];
const data = query.get("data") ?? "full";
// Nothing left this month, a long name and a large amount.
const few: Row[] = [
  ["a", "MacBook installments", "category:loan", "12 months", 3142000, "IDR", "2027-01-01", M],
  ["b", "Internet", "category:internet", "", 222000, "IDR", "2027-01-05", M],
  ["c", "Claude", "brand:claude", "", 387000, "IDR", "2027-01-07", M],
  ["d", "Office rent for the second floor, including parking", "category:rent", "", 128450000, "IDR", "2027-01-11", M],
];
let rows = data === "empty" ? [] : data === "few" ? few : data === "one" ? all.filter((r) => r[5] === "USD") : all;
const paid = new Set(["a2026-12-03", "b2026-12-12", "c2026-12-15", "l2026-12-04", "l2026-12-11", "l2026-12-18"]);

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const at = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8) || 1));
const shift = (p: string, by: number) => { const d = at(p); d.setMonth(d.getMonth() + by); return iso(d).slice(0, 7); };
const money = (n: number, c: string) =>
  c === "IDR" ? `Rp${n.toLocaleString("de-DE")}` : `$${(n / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

const label = (r: Repeat) =>
  r.kind === "days" ? `Every ${r.every} days` : { weekly: "Weekly", monthly: "Monthly", yearly: "Yearly", once: "Once" }[r.kind];
/** The first due dates of a bill. */
function dates(first: string, repeat: Repeat, count = 70): string[] {
  const step = repeat.kind === "weekly" ? 7 : repeat.kind === "days" ? repeat.every : 0;
  return Array.from({ length: repeat.kind === "once" ? 1 : count }, (_, n) => {
    const d = at(first);
    if (step) { d.setDate(d.getDate() + n * step); return iso(d); }
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n * (repeat.kind === "yearly" ? 12 : 1));
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return iso(d);
  });
}
function payments(r: Row): Payment[] {
  return dates(r[6], r[7]).map((due) => {
    const days = Math.round((at(due).getTime() - at(TODAY).getTime()) / 864e5);
    const state = paid.has(r[0] + due) ? "paid" : days < 0 ? "overdue" : "due";
    return { id: r[0], name: r[1], icon: r[2], note: r[3], repeats: label(r[7]), due, days, amount: money(r[4], r[5]), state };
  });
}
function view(period: string): View {
  const list = rows.flatMap((r) => payments(r).filter((p) => p.due.startsWith(period)));
  const first = at(period);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first.getDay() + last) / 7) * 7 }, (_, i) => {
    const date = iso(new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i));
    return { date, outside: !date.startsWith(period), payments: list.filter((p) => p.due === date) };
  });
  const byDate = (a: Payment, b: Payment) => a.due.localeCompare(b.due);
  return {
    today: TODAY, period, prev: shift(period, -1), next: shift(period, 1),
    weeks: Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7)),
    overdue: rows.flatMap(payments).filter((p) => p.state === "overdue").sort(byDate),
    upcoming: rows.flatMap((r) => payments(r).find((p) => p.state === "due") ?? []).sort(byDate),
    totals: (["IDR", "USD"] as const).flatMap((c) => {
      const mine = rows.filter((r) => r[5] === c).flatMap((r) => list.filter((p) => p.id === r[0]).map((p) => ({ n: r[4], paid: p.state === "paid" })));
      if (!mine.length) return [];
      const total = mine.reduce((sum, p) => sum + p.n, 0);
      const done = mine.reduce((sum, p) => sum + (p.paid ? p.n : 0), 0);
      return [{ currency: c, total: money(total, c), paid: money(done, c), left: money(total - done, c), paid_share: done / total }];
    }),
    count: rows.length, settings,
    currencies: [{ code: "USD", symbol: "$", decimals: 2, group: ",", point: "." }, { code: "IDR", symbol: "Rp", decimals: 0, group: ".", point: "," }],
    problem: null,
  };
}

const theme = () => { document.documentElement.style.colorScheme = settings.theme === "system" ? "light dark" : settings.theme; };
theme();
Object.assign(document.body.style, { width: "392px", height: "700px" });

// biome-ignore lint: arguments are whatever each command takes
mockIPC((cmd, args: any) => {
  switch (cmd) {
    case "get_view": return view(args.period ?? "2026-12");
    case "get_system": return { notifications: "allowed", launch_at_login: false };
    case "get_item": {
      const r = rows.find((x) => x[0] === args.id);
      return r ? { id: r[0], name: r[1], icon: r[2], note: r[3], amount: r[4], currency: r[5], first: r[6], repeat: r[7], day: Number(r[6].slice(8)) } : null;
    }
    case "get_start_options": return [[-1, 0, 1, 2].map((n) => `${shift("2026-12", n)}-${String(Math.min(args.day, 28)).padStart(2, "0")}`), `2027-01-${String(Math.min(args.day, 28)).padStart(2, "0")}`];
    case "get_next_dates": return dates(args.first, args.repeat, 4);
    case "set_paid": args.paid ? paid.add(args.id + args.due) : paid.delete(args.id + args.due); break;
    case "delete_item": rows = rows.filter((r) => r[0] !== args.id); break;
    case "save_item": {
      const i = args.input;
      const row: Row = [args.id ?? `n${rows.length}`, i.name, i.icon, i.note, i.amount, i.currency, i.first, i.repeat];
      rows = args.id ? rows.map((r) => (r[0] === args.id ? row : r)) : [...rows, row];
      break;
    }
    case "save_settings": Object.assign(settings, { theme: args.theme, currency: args.currency, show_countdown: args.showCountdown }); theme(); break;
    default: return null;
  }
  setTimeout(() => void emit("changed"), 0);
  return "ok";
}, { shouldMockEvents: true });

await import("./main");
