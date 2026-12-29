/* What the month views share: day states, the headline, and the colour of each month. */
import { type Cell, formatDate, type Payment, type View } from "./api";

export type DayState = "overdue" | "due" | "paid" | "none";

/** One month replacing another. It is quick when the user pages faster than a page can turn. */
export type Turn = { id: number; dir: "next" | "prev"; from: View; ms: number };

/** Like a wall calendar, every month has its own colour. Neighbours are always far apart. */
const MONTH_HUES = [245, 355, 160, 120, 330, 215, 80, 20, 135, 55, 275, 185];

export function monthHue(period: string): number {
  return MONTH_HUES[Number(period.slice(5, 7)) - 1] ?? 245;
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function byUrgency(payments: Payment[]): Payment[] {
  const rank = { overdue: 0, due: 1, paid: 2 };
  return [...payments].sort((a, b) => rank[a.state] - rank[b.state]);
}

export function dayState(payments: Payment[]): DayState {
  return byUrgency(payments)[0]?.state ?? "none";
}

export function dayLabel(cell: Cell, today: string): string {
  return [
    formatDate(cell.date, { weekday: "long", day: "numeric", month: "long" }),
    cell.date === today && "today",
    ...cell.payments.map((p) => `${p.name}, ${p.amount}, ${p.state}`),
  ]
    .filter(Boolean)
    .join(", ");
}

export function monthTitle(period: string): { month: string; year: string } {
  return { month: formatDate(`${period}-01`, { month: "long" }), year: period.slice(0, 4) };
}

/** "Today", "Tomorrow", "In 3 days", "5 days late" or "Paid". */
export function when(p: Payment): string {
  if (p.state === "paid") return "Paid";
  if (p.days < 0) return p.days === -1 ? "1 day late" : `${-p.days} days late`;
  if (p.days === 0) return "Today";
  return p.days === 1 ? "Tomorrow" : `In ${p.days} days`;
}

/** "4 payments, 2 paid" */
export function monthCount(view: View): string {
  const all = view.weeks.flat().flatMap((c) => (c.outside ? [] : c.payments));
  if (all.length === 0) return "No payments";
  const paid = all.filter((p) => p.state === "paid").length;
  const count = all.length === 1 ? "1 payment" : `${all.length} payments`;
  return paid === 0 ? count : `${count}, ${paid === all.length ? "all" : paid} paid`;
}

export type Summary = {
  /** Amounts to show large, one per currency. Empty when `text` says it instead. */
  values: { currency: string; text: string }[];
  text: string;
  label: string;
  /** Already paid this month, when there is a single currency. */
  paid: string | null;
  allPaid: boolean;
};

export function summarize(view: View): Summary {
  const { month } = monthTitle(view.period);
  const current = view.today.slice(0, 7);
  const isNow = view.period === current;
  const none = { values: [], paid: null, allPaid: false };

  if (view.count === 0) return { ...none, text: "No bills yet", label: "Add one to begin" };

  if (view.totals.length === 0) {
    const next = view.upcoming[0];
    const label =
      view.period < current
        ? `No payments in ${month}`
        : !isNow
          ? `in ${month}`
          : view.overdue.length > 0
            ? `${view.overdue.length} overdue from before`
            : next
              ? next.days === 1
                ? "Next payment tomorrow"
                : `Next payment in ${next.days} days`
              : "this month";
    return { ...none, text: "Nothing due", label };
  }

  if (isNow && view.totals.every((t) => t.paid_share >= 1)) {
    const only = view.totals.length === 1 ? view.totals[0] : undefined;
    return { ...none, text: "All paid", label: only ? `${only.total} this month` : "Nothing left this month", allPaid: true };
  }

  const only = view.totals.length === 1 ? view.totals[0] : undefined;
  return {
    values: view.totals.map((t) => ({ currency: t.currency, text: isNow ? t.left : t.total })),
    text: "",
    label: isNow ? "Left to pay this month" : view.period > current ? `Due in ${month}` : `Total in ${month}`,
    paid: isNow && only && only.paid_share > 0 ? `${only.paid} paid` : null,
    allPaid: false,
  };
}
