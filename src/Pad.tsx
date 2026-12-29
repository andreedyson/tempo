/* The desk calendar: a spiral-bound pad of paper whose page really turns over the rings. */
import { type CSSProperties, memo, useLayoutEffect, useMemo, useRef } from "react";
import { type Cell, formatDate, type Payment, type View } from "./api";
import { byUrgency, dayLabel, dayState, monthCount, monthTitle, type Turn } from "./calendar";
import { Glyph, Icon } from "./parts";

const RINGS = Array.from({ length: 13 }, (_, i) => i);

type Props = {
  view: View;
  turn: Turn | null;
  selected: string | null;
  hint: string | null;
  landed: string | null;
  onSelect: (date: string | null) => void;
  onShowDay: (date: string) => void;
  onHint: (date: string | null) => void;
};

export function Pad({ view, turn, ...rest }: Props) {
  // Going back, the earlier page comes over the rings and lands on the one still lying there.
  const lying = turn?.dir === "prev" ? turn.from : view;
  const flying = turn && (turn.dir === "prev" ? view : turn.from);
  return (
    <div className="pad">
      <div className="pad-sheet third" />
      <div className="pad-sheet second" />
      <div className="pad-page">
        <Page view={lying} {...rest} />
      </div>
      {turn && flying && <FlyingPage key={turn.id} view={flying} turn={turn} />}
      <div className="rings" aria-hidden="true">
        {RINGS.map((i) => (
          <i key={i} />
        ))}
      </div>
    </div>
  );
}

/* ---------------- One page ---------------- */

const TILTS = [-6, 4, -3, 6, -4, 3];
const tilt = (p: Payment) => TILTS[[...p.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TILTS.length]!;

/** Where the weeks start and end on the page, as set by .page-face in month.css. */
const PAGE_H = 290;
const WEEKS_TOP = 64;
const WEEKS_BOTTOM = 283;

/** The next payments, which also show on the days of the coming month at the bottom of a page. */
function nextByDay(view: View): Map<string, Payment[]> {
  const byDay = new Map<string, Payment[]>();
  for (const p of view.upcoming) byDay.set(p.due, [...(byDay.get(p.due) ?? []), p]);
  return byDay;
}

function dayClasses(cell: Cell, today: string): string {
  return [
    "day",
    dayState(cell.payments),
    cell.payments.length > 0 && "has-bills",
    cell.outside && "outside",
    [0, 6].includes(new Date(`${cell.date}T12:00`).getDay()) && "weekend",
    cell.date === today && "today",
    cell.date < today && "past",
  ]
    .filter(Boolean)
    .join(" ");
}

function PageTop({ view }: { view: View }) {
  const { month, year } = monthTitle(view.period);
  return (
    <>
      <header className="page-title">
        <h2>
          {month} <span>{year}</span>
        </h2>
        <p>{monthCount(view)}</p>
      </header>
      <div className="weekdays" aria-hidden="true">
        {(view.weeks[0] ?? []).map((c) => (
          <span key={c.date}>{formatDate(c.date, { weekday: "short" })}</span>
        ))}
      </div>
    </>
  );
}

const Page = memo(function Page({ view, selected, hint, landed, onSelect, onShowDay, onHint }: Omit<Props, "turn">) {
  const cells = view.weeks.flat();
  const rows = view.weeks.length;
  const at = selected ? cells.findIndex((c) => c.date === selected && !c.outside) : -1;

  const later = useMemo(() => nextByDay(view), [view]);

  return (
    <div className={`page-face rows-${rows}`}>
      <PageTop view={view} />
      <div className="day-grid" style={{ "--rows": rows } as CSSProperties}>
        {at >= 0 && (
          <span className="day-marker" style={{ transform: `translate(${(at % 7) * 100}%, ${Math.floor(at / 7) * 100}%)` }} aria-hidden="true" />
        )}
        {cells.map((cell) => {
          const extra = cell.outside && cell.date > view.today ? later.get(cell.date) : undefined;
          const shown = extra ? { ...cell, payments: extra } : cell;
          if (cell.outside && !extra) {
            return (
              <span key={cell.date} className="day outside" aria-hidden="true">
                <DayFace cell={shown} small={rows > 5} />
              </span>
            );
          }
          const has = shown.payments.length > 0;
          const marks = [cell.date === selected && " selected", cell.date === hint && " hinted", cell.date === landed && " landed"];
          return (
            <button
              key={cell.date}
              type="button"
              className={dayClasses(shown, view.today) + marks.filter(Boolean).join("")}
              aria-label={dayLabel(shown, view.today)}
              aria-pressed={cell.date === selected}
              onClick={() => (cell.outside ? onShowDay(cell.date) : onSelect(cell.date === selected ? null : cell.date))}
              onMouseEnter={has ? () => onHint(cell.date) : undefined}
              onMouseLeave={has ? () => onHint(null) : undefined}
            >
              <DayFace cell={shown} small={rows > 5} />
            </button>
          );
        })}
      </div>
    </div>
  );
});

/** The same page as a picture, and only the part of it between two heights. */
function PageSlice({ view, top, bottom }: { view: View; top: number; bottom: number }) {
  const rows = view.weeks.length;
  const later = nextByDay(view);
  const rowH = (WEEKS_BOTTOM - WEEKS_TOP) / rows;
  const near = 10; // Stickers reach a little outside their row.
  return (
    <div className={`page-face rows-${rows}${top > 0 ? " no-holes" : ""}`}>
      {top < WEEKS_TOP && <PageTop view={view} />}
      <div className="day-grid slice" style={{ "--rows": rows } as CSSProperties}>
        {view.weeks.map((week, row) => {
          const y = WEEKS_TOP + row * rowH;
          if (y - near > bottom || y + rowH + near < top) return null;
          return week.map((cell, column) => {
            const extra = cell.outside && cell.date > view.today ? later.get(cell.date) : undefined;
            const shown = extra ? { ...cell, payments: extra } : cell;
            return (
              <span key={cell.date} className={dayClasses(shown, view.today)} style={{ gridRow: row + 1, gridColumn: column + 1 }}>
                <DayFace cell={shown} small={rows > 5} />
              </span>
            );
          });
        })}
      </div>
    </div>
  );
}

function DayFace({ cell, small }: { cell: Cell; small: boolean }) {
  const day = Number(cell.date.slice(8));
  if (cell.payments.length === 0) return <span className="day-num">{day}</span>;
  const payments = byUrgency(cell.payments);
  const many = payments.length > 1;
  const size = (small ? 23 : 28) - (many ? 4 : 0);
  return (
    <>
      <span className={`stickers${many ? " two" : ""}`}>
        {payments.slice(0, payments.length > 2 ? 1 : 2).map((p) => (
          <span key={p.id} className={`sticker ${p.state}`} style={{ "--tilt": `${tilt(p)}deg` } as CSSProperties}>
            <Icon icon={p.icon} size={size} />
          </span>
        ))}
        {payments.length > 2 && (
          <span className="sticker">
            <span className="icon more" style={{ width: size, height: size }}>
              +{payments.length - 1}
            </span>
          </span>
        )}
      </span>
      <span className="day-chip">
        <span className="chip-mark">{dayState(payments) === "overdue" ? "!" : <Glyph name="check" size={8} />}</span>
        {day}
      </span>
    </>
  );
}

/* ---------------- The turning page ----------------
   The page is cut into strips, each hinged on the one above it, so bending every hinge a
   little makes paper curl. All frames are worked out once; the browser then only plays them. */

const STRIPS = 16;
const FRAMES = 30;
/** The part of the page, measured along the paper, that is bent at any one time. */
const BEND = 0.42;

type Pose = { angle: number[]; hinge: number[]; /** At each strip edge, so one more than there are strips. */ dark: number[]; crease: number; lift: number; /** The paper is passing in front of the rings. */ overRings: boolean };

const smooth = (t: number) => t * t * (3 - 2 * t);
const between = (t: number, from: number, to: number) => smooth(Math.min(Math.max((t - from) / (to - from), 0), 1));

const POSES: Pose[] = Array.from({ length: FRAMES + 1 }, (_, f) => {
  const t = f / FRAMES;
  // The bend starts under the bottom edge and runs up to the rings…
  const crease = 1 - (1 + BEND) * between(t, -0.14, 0.72);
  // …and then the whole page falls behind the pad.
  const fall = 90 * between(t, 0.4, 1);
  const bent = (along: number) => Math.min(Math.max((along - crease) / BEND, 0), 1) * 180 + fall;
  // Paper is darkest seen edge-on, and catches the light when it lies flat.
  const shade = (a: number) => (a <= 180 ? Math.sin((a * Math.PI) / 180) * 0.26 : (a - 180) / 300);
  const angle = Array.from({ length: STRIPS }, (_, i) => bent((i + 0.5) / STRIPS));
  return {
    angle,
    hinge: angle.map((a, i) => a - (angle[i - 1] ?? 0)),
    dark: Array.from({ length: STRIPS + 1 }, (_, i) => shade(bent(i / STRIPS))),
    crease,
    overRings: angle.reduce((y, a) => y + (Math.cos((a * Math.PI) / 180) * PAGE_H) / STRIPS, 0) < 14 && angle[0]! < 165,
    lift: Math.sin(Math.PI * Math.min(t / 0.9, 1)),
  };
});

function FlyingPage({ view, turn }: { view: View; turn: Turn }) {
  const root = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const timing: KeyframeAnimationOptions = {
      duration: turn.ms,
      fill: "both",
      direction: turn.dir === "prev" ? "reverse" : "normal",
    };
    const all: Animation[] = [];
    root.current!.querySelectorAll(".strip").forEach((strip, i) => {
      all.push(strip.animate(POSES.map((p) => ({ transform: `rotateX(${p.hinge[i]!.toFixed(2)}deg)` })), timing));
      const [front, back] = strip.querySelectorAll(":scope > .side");
      const faces = (p: Pose) => p.angle[i]! < 90;
      all.push(front!.animate(POSES.map((p) => ({ opacity: faces(p) ? 1 : 0 })), timing));
      all.push(back!.animate(POSES.map((p) => ({ opacity: faces(p) ? 0 : 1 })), timing));
      // One shade grows towards the strip's upper edge and one towards its lower, so strips blend.
      for (const [edge, name] of [".dark-upper", ".dark-lower"].entries()) {
        strip.querySelectorAll(`:scope > .side > ${name}`).forEach((dark) => {
          all.push(dark.animate(POSES.map((p) => ({ opacity: p.dark[i + edge]!.toFixed(3) })), timing));
        });
      }
    });
    // Paper is never picked up perfectly level.
    all.push(root.current!.animate(POSES.map((p) => ({ transform: `rotate(${(-1.6 * p.lift).toFixed(2)}deg)` })), timing));
    all.push(
      shadow.current!.animate(
        POSES.map((p) => ({ transform: `translateY(${(Math.max(p.crease, -0.3) * 100).toFixed(1)}%)`, opacity: (p.lift * 0.9).toFixed(3) })),
        timing,
      ),
    );
    // The rings are at 3 in month.css.
    all.push(scene.current!.animate(POSES.map((p) => ({ zIndex: p.overRings ? 4 : 2 })), timing));
    return () => all.forEach((a) => a.cancel());
  }, [turn]);

  let page = null;
  for (let i = STRIPS - 1; i >= 0; i--) {
    page = (
      <div className="strip">
        <div className="side front">
          <div className="strip-window" style={{ transform: `translateY(${(-100 * i) / STRIPS}%)` }}>
            <PageSlice view={view} top={(PAGE_H * i) / STRIPS} bottom={(PAGE_H * (i + 1)) / STRIPS} />
          </div>
          <i className="dark-upper" />
          <i className="dark-lower" />
        </div>
        <div className="side back">
          <i className="dark-upper" />
          <i className="dark-lower" />
        </div>
        {page}
      </div>
    );
  }

  return (
    <>
      <div className="pad-shadow" aria-hidden="true">
        <div ref={shadow} />
      </div>
      <div className="pad-scene" ref={scene} inert aria-hidden="true">
        <div className="flyer" ref={root} style={{ "--strips": STRIPS } as CSSProperties}>
          {page}
        </div>
      </div>
    </>
  );
}
