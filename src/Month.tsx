/* The month: a headline with the pager, and either the desk calendar or the dial under it. */
import { useEffect, useMemo, useState } from "react";
import type { View } from "./api";
import { monthCount, monthTitle, prefersReducedMotion, type Summary, summarize, type Turn } from "./calendar";
import { Dial } from "./Dial";
import "./month.css";
import { Pad } from "./Pad";
import { IconButton, PaidMark } from "./parts";
import { RollingAmount } from "./Rolling";

export type ViewMode = "dial" | "grid";

const MODE_KEY = "tempo.view";
const PAGE_MS = 720;
const QUICK_MS = 340;

export function readViewMode(): ViewMode {
  try {
    return window.localStorage.getItem(MODE_KEY) === "grid" ? "grid" : "dial";
  } catch {
    return "dial";
  }
}

export function saveViewMode(mode: ViewMode): void {
  try {
    window.localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Storage can be unavailable. The choice then lasts until Tempo quits.
  }
}

/** Notices when `view` moves to another month and describes the turn until it has played. */
function useTurn(view: View): Turn | null {
  const [shown, setShown] = useState(view);
  const [turn, setTurn] = useState<Turn | null>(null);

  if (view !== shown) {
    setShown(view);
    if (view.period !== shown.period && !prefersReducedMotion()) {
      setTurn({
        id: (turn?.id ?? 0) + 1,
        dir: view.period > shown.period ? "next" : "prev",
        from: shown,
        ms: turn ? QUICK_MS : PAGE_MS,
      });
    }
  }

  useEffect(() => {
    if (!turn) return;
    const timer = window.setTimeout(() => setTurn(null), turn.ms + 20);
    return () => window.clearTimeout(timer);
  }, [turn]);

  return turn;
}

/** True for a moment after the last unpaid bill of the shown month gets paid. */
function useParty(period: string, allPaid: boolean): boolean {
  const [seen, setSeen] = useState({ period, allPaid });
  const [party, setParty] = useState(false);
  if (seen.period !== period || seen.allPaid !== allPaid) {
    setSeen({ period, allPaid });
    setParty(allPaid && seen.period === period);
  }
  useEffect(() => {
    if (!party) return;
    const timer = window.setTimeout(() => setParty(false), 1400);
    return () => window.clearTimeout(timer);
  }, [party]);
  return party;
}

type Props = {
  view: View;
  mode: ViewMode;
  selected: string | null;
  /** A day to point out, because its payment is under the pointer in the list. */
  hint: string | null;
  /** The day of a payment that was just added. */
  landed: string | null;
  onSelect: (date: string | null) => void;
  onShowDay: (date: string) => void;
  onHint: (date: string | null) => void;
  onMonth: (period: string | null) => void;
};

export function Month({ view, mode, selected, hint, landed, onSelect, onShowDay, onHint, onMonth }: Props) {
  const turn = useTurn(view);
  const summary = useMemo(() => summarize(view), [view]);
  const party = useParty(view.period, summary.allPaid);
  const isNow = view.today.startsWith(view.period);

  return (
    <section className={`month${turn ? " is-turning" : ""}`} aria-label="Month view">
      <div className="headline">
        <div className="headline-read" key={mode}>
          {mode === "grid" ? <Amounts summary={summary} party={party} /> : <Title view={view} />}
        </div>
        <div className="month-controls">
          {!isNow && (
            <button type="button" className="today-pill" onClick={() => onMonth(null)}>
              Today
            </button>
          )}
          <div className="pager">
            <IconButton glyph="left" label="Previous month" className="icon-button to-prev" onClick={() => onMonth(view.prev)} />
            <IconButton glyph="right" label="Next month" className="icon-button to-next" onClick={() => onMonth(view.next)} />
          </div>
        </div>
      </div>

      <div className="stage" key={mode}>
        {mode === "grid" ? (
          <Pad view={view} turn={turn} selected={selected} hint={hint} landed={landed} onSelect={onSelect} onShowDay={onShowDay} onHint={onHint} />
        ) : (
          <Dial view={view} turn={turn} selected={selected} hint={hint} landed={landed} summary={summary} party={party} onSelect={onSelect} onHint={onHint} />
        )}
      </div>
    </section>
  );
}

function Title({ view }: { view: View }) {
  const { month, year } = monthTitle(view.period);
  return (
    <>
      <h1 className="headline-title">
        {month} <span>{year}</span>
      </h1>
      <p className="headline-label">{monthCount(view)}</p>
    </>
  );
}

function amountSize({ values }: Summary): string {
  const longest = Math.max(...values.map((v) => v.text.length));
  if (values.length > 2) return "many";
  if (values.length === 2) return longest <= 12 ? "two" : "many";
  return longest <= 11 ? "one" : longest <= 14 ? "one long" : "one longest";
}

function Amounts({ summary, party }: { summary: Summary; party: boolean }) {
  return (
    <div role="group" aria-label="Monthly summary">
      {summary.values.length > 0 ? (
        <p className={`headline-amounts ${amountSize(summary)}`}>
          {summary.values.map((v) => (
            <RollingAmount key={v.currency} value={v.text} />
          ))}
        </p>
      ) : (
        <p className={`headline-text${summary.allPaid ? " is-paid" : ""}`}>
          {summary.allPaid && <PaidMark party={party} />}
          {summary.text}
        </p>
      )}
      <p className="headline-label">
        {summary.label}
        {summary.paid && <span className="headline-paid">{summary.paid}</span>}
      </p>
    </div>
  );
}
