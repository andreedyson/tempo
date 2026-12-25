import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Cell, formatDate, type Payment, type View } from "./api";
import { Glyph, Icon, IconButton } from "./parts";

export type ViewMode = "dial" | "grid";

const VIEW_STORAGE_KEY = "tempo.view";
const TURN_MS = 420;

const STAGE_W = 392;
const STAGE_H = 312;
const CX = STAGE_W / 2; // 196
const CY = STAGE_H / 2; // 156

const R_FACE = 84;
const R_COUNT = 93.5;
const R_ICON2 = 108;
const R_MAIN = 126.5;
const R_TICK_IN = 139;
const R_TICK_OUT = 144;
const R_BEZEL = 144.5;
const R_CUE = 151.5;

type TurnState = {
  id: number;
  dir: "next" | "prev";
  fromView: View;
};

type DayEntry = {
  cell: Cell;
  index: number;
  dayNum: number;
  weekdayShort: string;
  isWeekend: boolean;
  isMonday: boolean;
  isToday: boolean;
  isPast: boolean;
  state: "overdue" | "due" | "paid" | "none";
  isSoon: boolean;
  angleDeg: number;
  sortedPayments: Payment[];
};

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function readViewMode(): ViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return saved === "grid" ? "grid" : "dial";
  } catch {
    return "dial";
  }
}

function saveViewMode(mode: ViewMode): void {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, mode);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

function stateRank(state: Payment["state"]): number {
  if (state === "overdue") return 0;
  if (state === "due") return 1;
  return 2;
}

function polar(cx: number, cy: number, r: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function annularArcPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
): string {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.01) return "";
  if (sweep >= 359.9) {
    // Full ring split into two semicircles so SVG arc draws reliably.
    const a1 = annularArcPath(cx, cy, rInner, rOuter, startDeg, startDeg + 180);
    const a2 = annularArcPath(cx, cy, rInner, rOuter, startDeg + 180, startDeg + 359.9);
    return `${a1} ${a2}`;
  }
  const large = sweep > 180 ? 1 : 0;
  const [ox1, oy1] = polar(cx, cy, rOuter, startDeg);
  const [ox2, oy2] = polar(cx, cy, rOuter, endDeg);
  const [ix2, iy2] = polar(cx, cy, rInner, endDeg);
  const [ix1, iy1] = polar(cx, cy, rInner, startDeg);
  return [
    `M ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function arcLinePath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const sweep = endDeg - startDeg;
  if (sweep <= 0.01) return "";
  const clamped = Math.min(sweep, 359.5);
  const large = clamped > 180 ? 1 : 0;
  const [x1, y1] = polar(cx, cy, r, startDeg);
  const [x2, y2] = polar(cx, cy, r, startDeg + clamped);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function dayButtonLabel(cell: Cell, today: string): string {
  const isToday = cell.date === today;
  return [
    formatDate(cell.date, { weekday: "long", day: "numeric", month: "long" }),
    isToday && "today",
    ...cell.payments.map((p) => `${p.name}, ${p.amount}, ${p.state}`),
  ]
    .filter(Boolean)
    .join(", ");
}

function buildMonthDays(view: View): DayEntry[] {
  const cells = view.weeks.flat().filter((c) => !c.outside);
  const count = cells.length || 30;
  return cells.map((cell, index) => {
    const dayNum = Number(cell.date.slice(8));
    const weekdayShort = formatDate(cell.date, { weekday: "short" });
    const isWeekend = weekdayShort === "Sat" || weekdayShort === "Sun";
    const isMonday = weekdayShort === "Mon";
    const isToday = cell.date === view.today;
    const isPast = cell.date < view.today;
    const state: DayEntry["state"] = cell.payments.some((p) => p.state === "overdue")
      ? "overdue"
      : cell.payments.some((p) => p.state === "due")
        ? "due"
        : cell.payments.length > 0
          ? "paid"
          : "none";
    const isSoon = cell.payments.some((p) => p.state === "due" && p.days >= 0 && p.days <= 3);
    const angleDeg = (index / count) * 360 - 90;
    const sortedPayments = [...cell.payments].sort((a, b) => stateRank(a.state) - stateRank(b.state));
    return {
      cell,
      index,
      dayNum,
      weekdayShort,
      isWeekend,
      isMonday,
      isToday,
      isPast,
      state,
      isSoon,
      angleDeg,
      sortedPayments,
    };
  });
}

function getSummaryInfo(view: View) {
  const month = formatDate(`${view.period}-01`, { month: "long" });
  const year = view.period.slice(0, 4);
  const currentPeriod = view.today.slice(0, 7);
  const isNow = view.period === currentPeriod;
  const isFuture = view.period > currentPeriod;
  const isPast = view.period < currentPeriod;
  const totals = view.totals;

  if (view.count === 0) {
    return {
      month,
      year,
      isNow,
      isFuture,
      isPast,
      emptyKind: "no-bills" as const,
      values: [] as { currency: string; text: string }[],
      allPaid: false,
      label: "Add a bill to begin",
      paidNote: null as string | null,
    };
  }

  const values = totals.map((t) => ({
    currency: t.currency,
    text: isNow ? t.left : t.total,
  }));

  const allPaid = isNow && totals.length > 0 && totals.every((t) => t.paid_share >= 1);

  if (totals.length === 0) {
    return {
      month,
      year,
      isNow,
      isFuture,
      isPast,
      emptyKind: "nothing-due" as const,
      values: [],
      allPaid: false,
      label: isFuture ? `in ${month}` : `No payments in ${month}`,
      paidNote: null as string | null,
    };
  }

  const label = isNow
    ? allPaid
      ? "All paid this month"
      : "Left to pay this month"
    : isFuture
      ? `Due in ${month}`
      : `Total in ${month}`;

  const paidNote =
    isNow && totals.length === 1 && totals[0] && totals[0].paid_share > 0 && totals[0].paid_share < 1
      ? `${totals[0].paid} paid`
      : null;

  return {
    month,
    year,
    isNow,
    isFuture,
    isPast,
    emptyKind: null,
    values,
    allPaid,
    label,
    paidNote,
  };
}

function dialAmountSizeClass(values: { text: string }[]): string {
  const n = values.length;
  const maxLen = values.reduce((m, v) => Math.max(m, v.text.length), 0);
  if (n <= 1) {
    if (maxLen <= 7) return "dial-amt-xl";
    if (maxLen <= 11) return "dial-amt-lg";
    return "dial-amt-md";
  }
  if (n === 2) {
    return maxLen <= 12 ? "dial-amt-duo" : "dial-amt-duo-sm";
  }
  return "dial-amt-multi";
}

function gridAmountSizeClass(values: { text: string }[]): string {
  const n = values.length;
  const sumLen = values.reduce((s, v) => s + v.text.length, 0);
  if (n <= 1) return sumLen <= 11 ? "grid-amt-lg" : "grid-amt-md";
  if (n === 2) return sumLen <= 20 ? "grid-amt-duo" : "grid-amt-sm";
  return "grid-amt-multi";
}

/* ---------------- Rolling Digits (no tabular-nums) ---------------- */

export function RollingAmount({ value }: { value: string }) {
  const prevRef = useRef(value);
  const rollIdRef = useRef(0);
  const [roll, setRoll] = useState<{ id: number; from: string; to: string }>({
    id: 0,
    from: value,
    to: value,
  });

  if (prevRef.current !== value) {
    const prev = prevRef.current;
    prevRef.current = value;
    if (prefersReducedMotion()) {
      setRoll({ id: 0, from: value, to: value });
    } else {
      const id = ++rollIdRef.current;
      setRoll({ id, from: prev, to: value });
    }
  }

  const toChars = [...roll.to];
  const fromChars = [...roll.from];
  const lenDiff = toChars.length - fromChars.length;

  return (
    <span className="rolling-amount" aria-label={value}>
      {toChars.map((ch, idx) => {
        const isDigit = ch >= "0" && ch <= "9";
        const fromIdx = idx - lenDiff;
        const prevCh = fromIdx >= 0 && fromIdx < fromChars.length ? fromChars[fromIdx] : undefined;
        const prevIsDigit = prevCh !== undefined && prevCh >= "0" && prevCh <= "9";

        if (!isDigit || roll.id === 0 || (prevIsDigit && prevCh === ch)) {
          return (
            <span className="roll-char" key={`c-${toChars.length - idx}`} aria-hidden="true">
              {ch}
            </span>
          );
        }

        const target = Number(ch);
        const start = prevIsDigit ? Number(prevCh) : (target + 7) % 10;
        const steps = buildDigitSteps(start, target);
        const stagger = (toChars.length - 1 - idx) * 22;

        return (
          <span className="roll-slot" key={`d-${toChars.length - idx}-${roll.id}`} aria-hidden="true">
            <span className="roll-sizer">{ch}</span>
            <span
              className="roll-track"
              style={
                {
                  "--steps": steps.length - 1,
                  "--delay": `${stagger}ms`,
                } as CSSProperties
              }
            >
              {steps.map((d, sIdx) => (
                <span className="roll-digit" key={sIdx}>
                  {d}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}

function buildDigitSteps(start: number, target: number): number[] {
  const diff = (target - start + 10) % 10;
  const count = Math.min(Math.max(diff, 2), 5);
  const out: number[] = [start];
  for (let i = 1; i < count; i++) {
    out.push((start + Math.round((diff * i) / count)) % 10);
  }
  out.push(target);
  return out;
}

/* ---------------- Month Instrument (Controls + Dial / Grid) ---------------- */

export function MonthInstrument({
  view,
  selected,
  onSelect,
  onMonth,
}: {
  view: View;
  selected: string | null;
  onSelect: (date: string | null) => void;
  onMonth: (period: string | null) => void;
}) {
  const [mode, setMode] = useState<ViewMode>(readViewMode);
  const [trackedView, setTrackedView] = useState<View>(view);
  const [turn, setTurn] = useState<TurnState | null>(null);
  const turnIdRef = useRef(0);

  if (view.period !== trackedView.period) {
    const prev = trackedView;
    setTrackedView(view);
    if (prefersReducedMotion()) {
      setTurn(null);
    } else {
      const dir: "next" | "prev" = view.period > prev.period ? "next" : "prev";
      const id = ++turnIdRef.current;
      setTurn({ id, dir, fromView: prev });
    }
  } else if (view !== trackedView) {
    setTrackedView(view);
  }

  useEffect(() => {
    if (!turn) return;
    const id = turn.id;
    const timer = window.setTimeout(() => {
      if (turnIdRef.current === id) setTurn(null);
    }, TURN_MS + 30);
    return () => window.clearTimeout(timer);
  }, [turn]);

  const switchMode = useCallback((next: ViewMode) => {
    setMode(next);
    saveViewMode(next);
    setTurn(null);
  }, []);

  const isNow = view.today.startsWith(view.period);

  return (
    <section className="instrument" aria-label="Month view">
      <div className="instrument-bar">
        <div className="view-toggle" role="group" aria-label="Calendar layout">
          <button
            type="button"
            className={mode === "dial" ? "active" : undefined}
            aria-pressed={mode === "dial"}
            onClick={() => switchMode("dial")}
          >
            <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <circle cx="7" cy="7" r="5.2" stroke="currentColor" strokeWidth="1.5" />
              <path d="M7 7L10 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            Dial
          </button>
          <button
            type="button"
            className={mode === "grid" ? "active" : undefined}
            aria-pressed={mode === "grid"}
            onClick={() => switchMode("grid")}
          >
            <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <rect x="2" y="2.5" width="4" height="3.5" rx="0.8" fill="currentColor" />
              <rect x="8" y="2.5" width="4" height="3.5" rx="0.8" fill="currentColor" />
              <rect x="2" y="8" width="4" height="3.5" rx="0.8" fill="currentColor" />
              <rect x="8" y="8" width="4" height="3.5" rx="0.8" fill="currentColor" />
            </svg>
            Grid
          </button>
        </div>

        <div className="month-controls">
          {!isNow && (
            <button type="button" className="today-pill" onClick={() => onMonth(null)}>
              Today
            </button>
          )}
          <div className="pager">
            <IconButton glyph="left" label="Previous month" onClick={() => onMonth(view.prev)} />
            <IconButton glyph="right" label="Next month" onClick={() => onMonth(view.next)} />
          </div>
        </div>
      </div>

      <div className={`instrument-stage mode-${mode}`}>
        {mode === "dial" ? (
          <MonthDial view={view} turn={turn} selected={selected} onSelect={onSelect} />
        ) : (
          <MonthGrid view={view} turn={turn} selected={selected} onSelect={onSelect} />
        )}
      </div>
    </section>
  );
}

/* ---------------- Circular Month Dial ---------------- */

function MonthDial({
  view,
  turn,
  selected,
  onSelect,
}: {
  view: View;
  turn: TurnState | null;
  selected: string | null;
  onSelect: (date: string | null) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  // Clear hover preview whenever the month changes.
  useEffect(() => {
    setHovered(null);
  }, [view.period]);

  const days = useMemo(() => buildMonthDays(view), [view]);
  const summary = useMemo(() => getSummaryInfo(view), [view]);
  const inspected = useMemo(
    () => (hovered ? days.find((d) => d.cell.date === hovered) ?? null : null),
    [days, hovered],
  );

  const selectedEntry = selected ? days.find((d) => d.cell.date === selected) ?? null : null;

  return (
    <div className="dial-stage">
      {/* Outgoing ghost ring during month turn (pure transform + opacity, non-interactive) */}
      {turn && (
        <div
          key={`out-${turn.id}`}
          className={`dial-rotor dial-ghost out-${turn.dir}`}
          aria-hidden="true"
        >
          <DialRingLayer
            view={turn.fromView}
            selected={null}
            interactive={false}
            turnDir={null}
            onSelect={() => {}}
            onInspect={() => {}}
          />
        </div>
      )}

      {/* Live interactive ring */}
      <div
        key={turn ? `in-${turn.id}` : "steady"}
        className={`dial-rotor dial-live${turn ? ` in-${turn.dir}` : ""}`}
      >
        <DialRingLayer
          view={view}
          selected={selected}
          interactive={true}
          turnDir={turn?.dir ?? null}
          onSelect={onSelect}
          onInspect={setHovered}
        />
      </div>

      {/* Stationary center instrument face */}
      <div className="dial-center" aria-label="Monthly summary">
        <div className="dial-center-month">
          <span className="dial-month-name">{summary.month}</span>
          <span className="dial-year">{summary.year}</span>
        </div>

        <div className="dial-center-readout">
          {summary.emptyKind === "no-bills" ? (
            <span className="dial-amt-text">No bills yet</span>
          ) : summary.emptyKind === "nothing-due" ? (
            <span className="dial-amt-text">Nothing due</span>
          ) : summary.allPaid ? (
            <div className="dial-all-paid">
              <span className="dial-paid-emblem" aria-hidden="true">
                <Glyph name="check" size={14} />
              </span>
              <span className="dial-amt-text">All paid</span>
            </div>
          ) : (
            <div className={`dial-amounts ${dialAmountSizeClass(summary.values)}`}>
              {summary.values.map((v) => (
                <span className="dial-amt-row" key={v.currency}>
                  <RollingAmount value={v.text} />
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="dial-center-foot">
          {inspected ? (
            <span className={`dial-inspect ${inspected.state}${inspected.isToday ? " is-today" : ""}`}>
              <span className="inspect-date">
                {formatDate(inspected.cell.date, { weekday: "short", day: "numeric", month: "short" })}
              </span>
              <span className="inspect-sep" aria-hidden="true">·</span>
              <span className="inspect-detail">
                {inspected.cell.payments.length === 0
                  ? inspected.isToday
                    ? "Today"
                    : "Clear"
                  : inspected.cell.payments.length === 1 && inspected.sortedPayments[0]
                    ? inspected.sortedPayments[0].name
                    : `${inspected.cell.payments.length} bills`}
              </span>
            </span>
          ) : (
            <span className={`dial-sub${summary.allPaid ? " is-paid" : ""}`}>
              <span>{summary.label}</span>
              {summary.paidNote && (
                <span className="dial-sub-paid">{summary.paidNote}</span>
              )}
            </span>
          )}
        </div>

        {/* Subtle radial pip on inner rim pointing at selected day (only when no multi-bill stack occupies inner radius) */}
        {selectedEntry && selectedEntry.sortedPayments.length <= 1 && (
          <span
            className="dial-selected-pointer"
            style={{ "--deg": `${selectedEntry.angleDeg}deg` } as CSSProperties}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}

function DialRingLayer({
  view,
  selected,
  interactive,
  turnDir,
  onSelect,
  onInspect,
}: {
  view: View;
  selected: string | null;
  interactive: boolean;
  turnDir: "next" | "prev" | null;
  onSelect: (date: string | null) => void;
  onInspect: (date: string | null) => void;
}) {
  const days = useMemo(() => buildMonthDays(view), [view]);
  const count = days.length || 30;
  const stepDeg = 360 / count;
  const halfStep = stepDeg / 2;

  const currentPeriod = view.today.slice(0, 7);
  const isNow = view.period === currentPeriod;
  const isPastMonth = view.period < currentPeriod;
  const todayEntry = days.find((d) => d.isToday) ?? null;

  // Elapsed arc from just before Day 1 (-90 - halfStep) clockwise to Today's exact spoke.
  const elapsedStart = -90 - halfStep;
  const elapsedPath = isPastMonth
    ? annularArcPath(CX, CY, R_FACE + 1, R_BEZEL - 0.5, -90, 269.95)
    : isNow && todayEntry
      ? annularArcPath(CX, CY, R_FACE + 1, R_BEZEL - 0.5, elapsedStart, todayEntry.angleDeg)
      : "";

  const progressArcPath =
    isNow && todayEntry
      ? arcLinePath(CX, CY, R_BEZEL, -90, todayEntry.angleDeg)
      : "";

  return (
    <>
      <svg
        className="dial-svg"
        width={STAGE_W}
        height={STAGE_H}
        viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
        fill="none"
        aria-hidden="true"
      >
        {/* Main dial plate */}
        <circle cx={CX} cy={CY} r={R_BEZEL} className="dial-plate" />

        {/* Elapsed-month shaded sector */}
        {elapsedPath && <path d={elapsedPath} className="dial-elapsed" />}

        {/* Subtle weekend sector bands along outer tick track */}
        {days.map((d) =>
          d.isWeekend ? (
            <path
              key={`wknd-${d.cell.date}`}
              d={annularArcPath(
                CX,
                CY,
                R_TICK_IN - 0.5,
                R_BEZEL - 0.5,
                d.angleDeg - halfStep,
                d.angleDeg + halfStep,
              )}
              className="dial-weekend-band"
            />
          ) : null,
        )}

        {/* Outer hairline bezel & elapsed progress arc */}
        <circle cx={CX} cy={CY} r={R_BEZEL} className="dial-bezel-stroke" />
        {progressArcPath && <path d={progressArcPath} className="dial-progress-arc" />}

        {/* Subtle inner face bezel ring */}
        <circle cx={CX} cy={CY} r={R_FACE} className="dial-inner-face" />

        {/* 12 o'clock month-start anchor pip */}
        <path
          d={`M ${CX - 3} ${CY - R_BEZEL - 3.5} L ${CX + 3} ${CY - R_BEZEL - 3.5} L ${CX} ${CY - R_BEZEL + 0.5} Z`}
          className="dial-top-anchor"
        />

        {/* Day ticks & Monday weekday cues */}
        {days.map((d) => {
          const isOverdue = d.state === "overdue";
          const isPaid = d.state === "paid";
          // An icon covers its day's number, so that number moves outside the rim.
          const hasBill = d.state !== "none";
          const cue = hasBill ? (d.isToday ? null : d.dayNum) : d.isMonday ? "M" : null;
          const isSelectedTick = d.cell.date === selected;
          const tickIn = isSelectedTick ? R_TICK_IN - 1.5 : d.isMonday ? R_TICK_IN - 1 : R_TICK_IN + 0.8;
          const tickOut = isOverdue || isSelectedTick ? R_TICK_OUT + 1 : R_TICK_OUT;
          const [x1, y1] = polar(CX, CY, tickIn, d.angleDeg);
          const [x2, y2] = polar(CX, CY, tickOut, d.angleDeg);
          const [cxCue, cyCue] = polar(CX, CY, R_CUE, d.angleDeg);

          const tickClass = [
            "dial-tick",
            d.isMonday && "is-monday",
            d.isWeekend && "is-weekend",
            d.isPast && !isOverdue && "is-past",
            isOverdue && "is-overdue",
            d.isSoon && !isOverdue && "is-soon",
            isPaid && "is-paid",
            isSelectedTick && "is-selected",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <g key={`tick-${d.cell.date}`}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className={tickClass} />
              {cue && (
                // Day 1 sits under the month-start pip, so its cue moves aside.
                <text
                  x={d.dayNum === 1 ? cxCue + 10 : cxCue}
                  y={d.dayNum === 1 ? cyCue + 0.5 : cyCue}
                  className={`${hasBill ? "dial-date-cue" : "dial-weekday-cue"}${d.isMonday ? " is-monday" : ""}`}
                >
                  {cue}
                </text>
              )}
            </g>
          );
        })}

        {/* Today chronometer hand (sweeps into position on month change) */}
        {todayEntry && (
          <g
            className={`dial-hand${turnDir ? ` sweep-${turnDir}` : ""}`}
            style={{ "--hand-deg": `${todayEntry.angleDeg + 90}deg` } as CSSProperties}
          >
            {/* Outer bezel pointer triangle */}
            <path
              d={`M ${CX - 3.6} ${CY - R_BEZEL - 4.5} L ${CX + 3.6} ${CY - R_BEZEL - 4.5} L ${CX} ${CY - R_BEZEL + 1.5} Z`}
              className="dial-hand-tip"
            />
            {/* Radial needle behind the icon ring */}
            <line
              x1={CX}
              y1={CY - R_FACE - 2}
              x2={CX}
              y2={CY - R_BEZEL + 1}
              className="dial-hand-shaft"
            />
            {/* Inner pivot jewel collar */}
            <circle cx={CX} cy={CY - R_FACE} r="3.2" className="dial-hand-pivot" />
            <circle cx={CX} cy={CY - R_FACE} r="1.2" className="dial-hand-pivot-core" />
          </g>
        )}
      </svg>

      {/* Interactive day buttons & upright bill icons positioned on the ring */}
      <div className="dial-nodes">
        {days.map((d) => {
          const isSelected = d.cell.date === selected;
          const countBills = d.sortedPayments.length;
          const spokeDeg = d.angleDeg + 90; // 0deg at 12 o'clock, clockwise

          if (countBills === 0) {
            const [x, y] = polar(CX, CY, R_MAIN, d.angleDeg);
            const classes = [
              "dial-day",
              "bare",
              d.isWeekend && "weekend",
              d.isMonday && "monday",
              d.isPast && "past",
              d.isToday && "today",
              isSelected && "selected",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={d.cell.date}
                type="button"
                className={classes}
                style={{ left: `${x.toFixed(2)}px`, top: `${y.toFixed(2)}px` }}
                aria-label={dayButtonLabel(d.cell, view.today)}
                aria-pressed={isSelected}
                tabIndex={interactive ? 0 : -1}
                onMouseEnter={() => onInspect(d.cell.date)}
                onMouseLeave={() => onInspect(null)}
                onFocus={() => onInspect(d.cell.date)}
                onBlur={() => onInspect(null)}
                onClick={() => onSelect(isSelected ? null : d.cell.date)}
              >
                <span className="dial-num">{d.dayNum}</span>
              </button>
            );
          }

          if (countBills === 1 && d.sortedPayments[0]) {
            const p = d.sortedPayments[0];
            const [x, y] = polar(CX, CY, R_MAIN, d.angleDeg);
            // Place status pip radially inward along the spoke so it never crowds neighboring days.
            const rad = (d.angleDeg * Math.PI) / 180;
            const pipDx = (-12.5 * Math.cos(rad)).toFixed(2);
            const pipDy = (-12.5 * Math.sin(rad)).toFixed(2);
            const classes = [
              "dial-day",
              "has-bill",
              "single",
              d.state,
              d.isSoon && "soon",
              d.isToday && "today",
              isSelected && "selected",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={d.cell.date}
                type="button"
                className={classes}
                style={{ left: `${x.toFixed(2)}px`, top: `${y.toFixed(2)}px` }}
                aria-label={dayButtonLabel(d.cell, view.today)}
                aria-pressed={isSelected}
                tabIndex={interactive ? 0 : -1}
                onMouseEnter={() => onInspect(d.cell.date)}
                onMouseLeave={() => onInspect(null)}
                onFocus={() => onInspect(d.cell.date)}
                onBlur={() => onInspect(null)}
                onClick={() => onSelect(isSelected ? null : d.cell.date)}
              >
                <span className={`dial-icon-wrap ${p.state}`}>
                  <Icon icon={p.icon} size={20} />
                </span>
                {d.state === "paid" && (
                  <span
                    className="dial-pip radial paid"
                    style={{ "--pip-x": `${pipDx}px`, "--pip-y": `${pipDy}px` } as CSSProperties}
                    aria-hidden="true"
                  >
                    <Glyph name="check" size={6.5} />
                  </span>
                )}
                {d.state === "overdue" && (
                  <span
                    className="dial-pip radial overdue"
                    style={{ "--pip-x": `${pipDx}px`, "--pip-y": `${pipDy}px` } as CSSProperties}
                    aria-hidden="true"
                  >
                    !
                  </span>
                )}
              </button>
            );
          }

          // Multi-bill day (2 or 3+): radial stack capsule along the spoke, icons counter-rotated upright!
          const first = d.sortedPayments[0]!;
          const second = d.sortedPayments[1]!;
          const extra = countBills - 2;
          const rOuterEdge = R_MAIN + 11.5;
          const rInnerEdge = extra > 0 ? R_COUNT - 7 : R_ICON2 - 9.5;
          const capsuleH = rOuterEdge - rInnerEdge;
          const rMid = (rOuterEdge + rInnerEdge) / 2;
          const [mx, my] = polar(CX, CY, rMid, d.angleDeg);

          const outerTop = rOuterEdge - R_MAIN;
          const innerTop = rOuterEdge - R_ICON2;
          const countTop = rOuterEdge - R_COUNT;

          const classes = [
            "dial-day",
            "has-bill",
            "multi",
            extra > 0 && "has-extra",
            d.state,
            d.isSoon && "soon",
            d.isToday && "today",
            isSelected && "selected",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <button
              key={d.cell.date}
              type="button"
              className={classes}
              style={
                {
                  left: `${mx.toFixed(2)}px`,
                  top: `${my.toFixed(2)}px`,
                  height: `${capsuleH.toFixed(1)}px`,
                  "--spoke": `${spokeDeg.toFixed(2)}deg`,
                } as CSSProperties
              }
              aria-label={dayButtonLabel(d.cell, view.today)}
              aria-pressed={isSelected}
              tabIndex={interactive ? 0 : -1}
              onMouseEnter={() => onInspect(d.cell.date)}
              onMouseLeave={() => onInspect(null)}
              onFocus={() => onInspect(d.cell.date)}
              onBlur={() => onInspect(null)}
              onClick={() => onSelect(isSelected ? null : d.cell.date)}
            >
              <span
                className={`dial-stack-item outer ${first.state}`}
                style={{ top: `${outerTop.toFixed(1)}px` }}
              >
                <Icon icon={first.icon} size={19} />
              </span>

              <span
                className={`dial-stack-item inner ${second.state}`}
                style={{ top: `${innerTop.toFixed(1)}px` }}
              >
                <Icon icon={second.icon} size={15} />
              </span>

              {extra > 0 && (
                <span
                  className="dial-stack-count"
                  style={{ top: `${countTop.toFixed(1)}px` }}
                  aria-hidden="true"
                >
                  +{extra}
                </span>
              )}

              {d.state === "overdue" && (
                <span
                  className="dial-stack-pip overdue"
                  style={{ top: `${((outerTop + innerTop) / 2).toFixed(1)}px` }}
                  aria-hidden="true"
                >
                  !
                </span>
              )}
              {d.state === "paid" && (
                <span
                  className="dial-stack-pip paid"
                  style={{ top: `${((outerTop + innerTop) / 2).toFixed(1)}px` }}
                  aria-hidden="true"
                >
                  <Glyph name="check" size={6.5} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

/* ---------------- Quiet Flat Month Grid Alternative ---------------- */

function MonthGrid({
  view,
  turn,
  selected,
  onSelect,
}: {
  view: View;
  turn: TurnState | null;
  selected: string | null;
  onSelect: (date: string | null) => void;
}) {
  const summary = useMemo(() => getSummaryInfo(view), [view]);
  const compact = view.weeks.length >= 6;
  const weekdayLabels = useMemo(
    () =>
      (view.weeks[0] ?? []).map((c) => {
        const s = formatDate(c.date, { weekday: "short" });
        return { key: c.date, label: s, isWeekend: s === "Sat" || s === "Sun" };
      }),
    [view.weeks],
  );

  return (
    <div className="grid-stage">
      <div className="grid-plate">
        <div className="grid-summary" aria-label="Monthly summary">
          <div className="grid-month-title">
            <strong>{summary.month}</strong>
            <span>{summary.year}</span>
          </div>

          <div className="grid-totals">
            {summary.emptyKind === "no-bills" ? (
              <span className="grid-amt-text">No bills yet</span>
            ) : summary.emptyKind === "nothing-due" ? (
              <span className="grid-amt-text">Nothing due</span>
            ) : summary.allPaid ? (
              <span className="grid-amt-paid">
                <Glyph name="check" size={11} /> All paid this month
              </span>
            ) : (
              <>
                <div className={`grid-amounts ${gridAmountSizeClass(summary.values)}`}>
                  {summary.values.map((v, idx) => (
                    <span className="grid-amt-item" key={v.currency}>
                      {idx > 0 && <span className="grid-amt-sep" aria-hidden="true">·</span>}
                      <RollingAmount value={v.text} />
                    </span>
                  ))}
                </div>
                <span className="grid-sub">
                  {summary.label}
                  {summary.paidNote ? ` · ${summary.paidNote}` : ""}
                </span>
              </>
            )}
          </div>
        </div>

        <div
          key={turn ? `grid-${turn.id}` : "grid-steady"}
          className={`grid-table${turn ? ` glide-${turn.dir}` : ""}${compact ? " is-six" : ""}`}
          style={{ "--rows": view.weeks.length } as CSSProperties}
        >
          <div className="grid-weekdays" aria-hidden="true">
            {weekdayLabels.map((w) => (
              <span key={w.key} className={w.isWeekend ? "weekend" : undefined}>
                {w.label}
              </span>
            ))}
          </div>

          <div className="grid-weeks">
            {view.weeks.map((week) => (
              <div className="grid-week" key={week[0]?.date}>
                {week.map((c) => {
                  if (c.outside) {
                    return (
                      <span key={c.date} className="gday outside" aria-hidden="true">
                        <span className="gday-num">{Number(c.date.slice(8))}</span>
                      </span>
                    );
                  }
                  const dayNum = Number(c.date.slice(8));
                  const weekdayShort = formatDate(c.date, { weekday: "short" });
                  const isWeekend = weekdayShort === "Sat" || weekdayShort === "Sun";
                  const isToday = c.date === view.today;
                  const isPast = c.date < view.today;
                  const isSelected = c.date === selected;
                  const sorted = [...c.payments].sort((a, b) => stateRank(a.state) - stateRank(b.state));
                  const state = c.payments.some((p) => p.state === "overdue")
                    ? "overdue"
                    : c.payments.some((p) => p.state === "due")
                      ? "due"
                      : c.payments.length > 0
                        ? "paid"
                        : "none";

                  const classes = [
                    "gday",
                    state,
                    c.payments.length > 0 && "has-bills",
                    isWeekend && "weekend",
                    isToday && "today",
                    isPast && "past",
                    isSelected && "selected",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  return (
                    <button
                      key={c.date}
                      type="button"
                      className={classes}
                      aria-label={dayButtonLabel(c, view.today)}
                      aria-pressed={isSelected}
                      onClick={() => onSelect(isSelected ? null : c.date)}
                    >
                      <span className="gday-head">
                        <span className="gday-num">{dayNum}</span>
                        {state === "overdue" && <span className="gday-flag overdue" aria-hidden="true">!</span>}
                        {state === "paid" && (
                          <span className="gday-flag paid" aria-hidden="true">
                            <Glyph name="check" size={7} />
                          </span>
                        )}
                      </span>
                      {sorted.length > 0 && (
                        <span className="gday-icons">
                          <span className={`gday-icon ${sorted[0]!.state}`}>
                            <Icon icon={sorted[0]!.icon} size={compact ? 15 : 17} />
                          </span>
                          {sorted.length === 2 && sorted[1] && (
                            <span className={`gday-icon ${sorted[1].state}`}>
                              <Icon icon={sorted[1].icon} size={compact ? 15 : 17} />
                            </span>
                          )}
                          {sorted.length > 2 && (
                            <span className="gday-more">+{sorted.length - 1}</span>
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
