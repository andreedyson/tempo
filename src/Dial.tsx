import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { type Cell, formatDate, type Payment, type View } from "./api";
import { byUrgency, dayLabel, type DayState, dayState, type Summary, type Turn } from "./calendar";
import { Glyph, Icon, PaidMark } from "./parts";
import { RollingAmount } from "./Rolling";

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

type DayEntry = {
  cell: Cell;
  index: number;
  dayNum: number;
  weekdayShort: string;
  isWeekend: boolean;
  isMonday: boolean;
  isToday: boolean;
  isPast: boolean;
  state: DayState;
  isSoon: boolean;
  angleDeg: number;
  sortedPayments: Payment[];
};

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
    const state = dayState(cell.payments);
    const isSoon = cell.payments.some((p) => p.state === "due" && p.days >= 0 && p.days <= 3);
    const angleDeg = (index / count) * 360 - 90;
    const sortedPayments = byUrgency(cell.payments);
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

/** The month as a watch face: day 1 at the top, a hand on today, bills pinned to their days. */
export function Dial({
  view,
  turn,
  selected,
  hint,
  landed,
  summary,
  party,
  onSelect,
  onHint,
}: {
  view: View;
  turn: Turn | null;
  selected: string | null;
  hint: string | null;
  landed: string | null;
  summary: Summary;
  party: boolean;
  onSelect: (date: string | null) => void;
  onHint: (date: string | null) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  useEffect(() => setHovered(null), [view.period]);

  const days = useMemo(() => buildMonthDays(view), [view]);
  const inspected = hovered ? days.find((d) => d.cell.date === hovered) : undefined;
  const pointed = selected ? days.find((d) => d.cell.date === selected) : undefined;

  return (
    <div className="dial-stage">
      <div className="dial-plate" />

      {/* The month that is leaving turns away under the one arriving. */}
      {turn && (
        <div key={`out-${turn.id}`} className={`dial-rotor dial-ghost out-${turn.dir}`} inert>
          <DialRingLayer view={turn.from} selected={null} interactive={false} turnDir={null} onSelect={() => {}} onInspect={() => {}} />
        </div>
      )}
      <div key={turn ? `in-${turn.id}` : "steady"} className={`dial-rotor dial-live${turn ? ` in-${turn.dir}` : ""}`}>
        <DialRingLayer
          view={view}
          selected={selected}
          hint={hint}
          landed={landed}
          interactive
          turnDir={turn?.dir ?? null}
          onSelect={onSelect}
          onInspect={(date) => {
            setHovered(date);
            onHint(date);
          }}
        />
      </div>

      <div className="dial-center" role="group" aria-label="Monthly summary">
        {summary.values.length > 0 ? (
          <div className={`dial-amounts ${dialAmountSizeClass(summary.values)}`}>
            {summary.values.map((v) => (
              <span className="dial-amt-row" key={v.currency}>
                <RollingAmount value={v.text} />
              </span>
            ))}
          </div>
        ) : (
          <div className={`dial-text${summary.allPaid ? " is-paid" : ""}`}>
            {summary.allPaid && <PaidMark party={party} />}
            {summary.text}
          </div>
        )}
        <div className="dial-foot">
          {inspected ? (
            <span className={`dial-inspect ${inspected.state}`}>
              <strong>{formatDate(inspected.cell.date, { weekday: "short", day: "numeric", month: "short" })}</strong>
              <span>
                {inspected.sortedPayments.length > 1
                  ? `${inspected.sortedPayments.length} payments`
                  : (inspected.sortedPayments[0]?.name ?? (inspected.isToday ? "Today" : "Nothing due"))}
              </span>
            </span>
          ) : (
            <span className="dial-label">
              {summary.label}
              {summary.paid && <span className="headline-paid">{summary.paid}</span>}
            </span>
          )}
        </div>
        {/* A dot on the rim pointing at the selected day, unless a stack of bills reaches that far in. */}
        {pointed && pointed.sortedPayments.length <= 1 && (
          <span className="dial-pointer" style={{ transform: `rotate(${pointed.angleDeg + 90}deg)` }} aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

function DialRingLayer({
  view,
  selected,
  hint = null,
  landed = null,
  interactive,
  turnDir,
  onSelect,
  onInspect,
}: {
  view: View;
  selected: string | null;
  hint?: string | null;
  landed?: string | null;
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
            {/* The needle, coming out from under the raised centre */}
            <line
              x1={CX}
              y1={CY - R_FACE + 6}
              x2={CX}
              y2={CY - R_BEZEL + 1}
              className="dial-hand-shaft"
            />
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
              d.cell.date === hint && "hinted",
              d.cell.date === landed && "landed",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={d.cell.date}
                type="button"
                className={classes}
                style={{ left: `${x.toFixed(2)}px`, top: `${y.toFixed(2)}px` }}
                aria-label={dayLabel(d.cell, view.today)}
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
              d.cell.date === hint && "hinted",
              d.cell.date === landed && "landed",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <button
                key={d.cell.date}
                type="button"
                className={classes}
                style={{ left: `${x.toFixed(2)}px`, top: `${y.toFixed(2)}px` }}
                aria-label={dayLabel(d.cell, view.today)}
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
            d.cell.date === hint && "hinted",
            d.cell.date === landed && "landed",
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
              aria-label={dayLabel(d.cell, view.today)}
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
