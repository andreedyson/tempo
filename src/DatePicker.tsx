import { useState } from "react";
import { formatDate } from "./api";
import { Glyph, IconButton } from "./parts";

type Props = { value: string; today: string; /** Any date on the first day of the week. */ weekStart: string; onChange: (date: string) => void };

const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const iso = (y: number, m: number, d: number) => {
  const date = new Date(y, m - 1, d);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};

/** One date: a button that opens a small month underneath it. */
export function DatePicker({ value, today, weekStart, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(value.slice(0, 7));
  const [y, m] = parts(`${month}-01`);
  const move = (by: number) => setMonth(iso(y, m + by, 1).slice(0, 7));

  const firstDay = new Date(...((([a, b, c]) => [a, b - 1, c])(parts(weekStart)) as [number, number, number])).getDay();
  const lead = (new Date(y, m - 1, 1).getDay() - firstDay + 7) % 7;
  const length = new Date(y, m, 0).getDate();
  const full = (d: string) => formatDate(d, { weekday: "short", day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="date-picker">
      <button type="button" className="date-value" aria-expanded={open} aria-label={`Date, ${full(value)}`} onClick={() => { setMonth(value.slice(0, 7)); setOpen(!open); }}>
        {full(value)}
        <Glyph name="updown" size={12} />
      </button>
      {open && (
        <div className="date-month">
          <header>
            <IconButton glyph="left" label="Earlier month" onClick={() => move(-1)} />
            <strong>{formatDate(`${month}-01`, { month: "long", year: "numeric" })}</strong>
            <IconButton glyph="right" label="Later month" onClick={() => move(1)} />
          </header>
          <div className="date-grid">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} aria-hidden="true">{formatDate(iso(2026, 11, 1 + firstDay + i), { weekday: "narrow" })}</span>
            ))}
            {Array.from({ length }, (_, i) => iso(y, m, i + 1)).map((d, i) => (
              <button
                type="button"
                key={d}
                style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
                className={d === today ? "is-today" : undefined}
                aria-pressed={d === value}
                aria-label={formatDate(d, { weekday: "long", day: "numeric", month: "long" })}
                onClick={() => { onChange(d); setOpen(false); }}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
