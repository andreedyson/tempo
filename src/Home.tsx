import { type CSSProperties, useState } from "react";
import { api, type Cell, formatDate, type Payment, type System, type View } from "./api";
import type { Page } from "./App";
import { when } from "./calendar";
import { SERVICES } from "./catalog";
import { Month, readViewMode, saveViewMode, type ViewMode } from "./Month";
import { Glyph, Icon, IconButton, PaidSeal, Segments, TempoMark } from "./parts";

type Props = {
  view: View;
  system: System | undefined;
  selected: string | null;
  landed: string | null;
  /** "open" when the popover just appeared, "back" when returning from another page. */
  arrival: "open" | "back";
  onSelect: (date: string | null) => void;
  onShowDay: (date: string) => void;
  onMonth: (period: string | null) => void;
  onPage: (page: Page) => void;
};

function paymentKey(p: Payment): string {
  return `${p.id}:${p.due}`;
}

const MODES = [
  [
    "dial",
    <>
      <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <circle cx="7" cy="7" r="5.2" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7 7L10 4.5" className="mode-hand" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      Dial
    </>,
  ],
  [
    "grid",
    <>
      <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
        <path d="M2.8 3.2h8.4c.6 0 1 .4 1 1v6.6c0 .6-.4 1-1 1H2.8c-.6 0-1-.4-1-1V4.2c0-.6.4-1 1-1Zm.5 3v4.1h7.4V6.2H3.3Z" fillRule="evenodd" />
        <path d="M4.4 1.6v2.6M9.6 1.6v2.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      Grid
    </>,
  ],
] as const;

export function Home({ view, system, selected, landed, arrival, onSelect, onShowDay, onMonth, onPage }: Props) {
  const [mode, setMode] = useState<ViewMode>(readViewMode);
  // The day whose payment is under the pointer, in the month or in the list. Both point it out.
  const [hint, setHint] = useState<string | null>(null);
  const cell = view.weeks.flat().find((c) => c.date === selected && !c.outside);

  return (
    <main className={`home arrive-${arrival}`}>
      <header className="topbar">
        <IconButton glyph="gear" label="Settings" className="icon-button gear" onClick={() => onPage({ name: "settings" })} />
        <Segments
          label="Calendar layout"
          value={mode}
          options={MODES}
          onChange={(next) => {
            setMode(next);
            saveViewMode(next);
          }}
        />
        <button type="button" className="primary add" onClick={() => onPage({ name: "pick" })}>
          <Glyph name="plus" size={11} /> Add
        </button>
      </header>

      <Month
        view={view}
        mode={mode}
        selected={selected}
        hint={hint}
        landed={landed}
        onSelect={onSelect}
        onShowDay={onShowDay}
        onHint={setHint}
        onMonth={onMonth}
      />

      <section className="below">
        {view.problem && (
          <Notice text={view.problem} action="Got it" onAction={() => void api.dismissProblem()} />
        )}
        {!view.problem && view.count > 0 && system?.notifications === "denied" && (
          <Notice
            text="Notifications are off, so Tempo can't remind you."
            action="Turn on"
            onAction={() => void api.openNotificationSettings()}
          />
        )}
        {cell ? (
          <Day key={cell.date} cell={cell} onClose={() => onSelect(null)} onPage={onPage} />
        ) : view.count === 0 ? (
          <Empty onPage={onPage} />
        ) : (
          <Upcoming view={view} hint={hint} onHint={setHint} onShowDay={onShowDay} />
        )}
      </section>
    </main>
  );
}

/* ---------------- Notices, Upcoming, Day Card, Empty ---------------- */

function Notice({ text, action, onAction }: { text: string; action: string; onAction: () => void }) {
  return (
    <div className="notice" role="status">
      <p>{text}</p>
      <button type="button" className="quiet" onClick={onAction}>
        {action}
      </button>
    </div>
  );
}

function Pill({ payment }: { payment: Payment }) {
  const tone = payment.state !== "due" ? payment.state : payment.days <= 3 ? "soon" : "later";
  return <span className={`pill ${tone}`}>{when(payment)}</span>;
}

type UpcomingProps = Pick<Props, "view" | "onShowDay"> & { hint: string | null; onHint: (date: string | null) => void };

function Upcoming({ view, hint, onHint, onShowDay }: UpcomingProps) {
  const row = (p: Payment, index: number) => (
    <li key={paymentKey(p)} style={{ "--i": Math.min(index, 6) } as CSSProperties}>
      <button
        type="button"
        className={`row ${p.state}${p.due === hint ? " hinted" : ""}`}
        onClick={() => onShowDay(p.due)}
        onMouseEnter={() => onHint(p.due)}
        onMouseLeave={() => onHint(null)}
      >
        <Icon icon={p.icon} size={34} />
        <span className="who">
          <strong>{p.name}</strong>
          <small>{formatDate(p.due, { weekday: "short", day: "numeric", month: "short" })}</small>
        </span>
        <span className="how-much">
          <strong>{p.amount}</strong>
          <small className={p.state === "overdue" ? "late-text" : p.days <= 3 ? "soon-text" : undefined}>{when(p)}</small>
        </span>
      </button>
    </li>
  );

  return (
    <div className="lists">
      {view.overdue.length > 0 && (
        <div className="list-group">
          <h2 className="overdue-heading">
            Overdue <span className="group-count">{view.overdue.length}</span>
          </h2>
          <ul className="list-frame">{view.overdue.map(row)}</ul>
        </div>
      )}
      {view.upcoming.length > 0 && (
        <div className="list-group">
          <h2>
            Upcoming <span className="group-count">{view.upcoming.length}</span>
          </h2>
          <ul className="list-frame">{view.upcoming.map(row)}</ul>
        </div>
      )}
    </div>
  );
}

function Day({ cell, onClose, onPage }: { cell: Cell; onClose: () => void; onPage: (p: Page) => void }) {
  const [error, setError] = useState("");
  const [justPaid, setJustPaid] = useState<string | null>(null);

  const run = (work: Promise<unknown>) => {
    setError("");
    work.catch((e) => setError(String(e)));
  };

  const togglePaid = (p: Payment) => {
    const key = paymentKey(p);
    const nextPaid = p.state !== "paid";
    if (nextPaid) setJustPaid(key);
    else if (justPaid === key) setJustPaid(null);
    run(api.setPaid(p, nextPaid));
  };

  const edit = async (id: string) => {
    const item = await api.item(id);
    if (item) onPage({ name: "form", draft: item });
  };

  return (
    <div className="card">
      <header>
        <h2>{formatDate(cell.date, { weekday: "long", day: "numeric", month: "long" })}</h2>
        <IconButton glyph="close" label="Close" onClick={onClose} />
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {cell.payments.length === 0 && (
        <div className="nothing">
          <p>Nothing due on this day.</p>
          <button type="button" className="secondary" onClick={() => onPage({ name: "pick", date: cell.date })}>
            Add a payment for this day
          </button>
        </div>
      )}
      {cell.payments.length === 1
        ? cell.payments.map((p) => {
            const key = paymentKey(p);
            const meta = [p.repeats, p.note].filter(Boolean).join(", ");
            return (
              <article
                key={key}
                className={`detail-card single ${p.state}${justPaid === key ? " detent-nudge" : ""}`}
              >
                <div className="line">
                  <Icon icon={p.icon} size={42} />
                  <span className="who">
                    <strong>{p.name}</strong>
                    {meta && <small>{meta}</small>}
                  </span>
                  <span className="price">
                    <strong>{p.amount}</strong>
                    {p.state === "paid" ? (
                      <PaidSeal fresh={justPaid === key} />
                    ) : (
                      <Pill payment={p} />
                    )}
                  </span>
                </div>
                <div className="actions">
                  <PaidButton payment={p} onClick={() => togglePaid(p)} />
                  <button type="button" className="secondary" onClick={() => run(edit(p.id))}>
                    <Glyph name="pencil" size={13} /> Edit
                  </button>
                </div>
              </article>
            );
          })
        : cell.payments.map((p) => {
            const key = paymentKey(p);
            const extraMeta = [p.repeats, p.note].filter(Boolean).join(" · ");
            return (
              <article
                key={key}
                className={`detail-card compact ${p.state}${justPaid === key ? " detent-nudge" : ""}`}
              >
                <Icon icon={p.icon} size={30} />
                <span className="who">
                  <span className="compact-title-row">
                    <strong>{p.name}</strong>
                    {p.state === "paid" ? (
                      <PaidSeal compact fresh={justPaid === key} />
                    ) : (
                      <span className={`status ${p.state}`}>{when(p)}</span>
                    )}
                  </span>
                  <small className="compact-meta">
                    <span className="compact-amount">{p.amount}</span>
                    {extraMeta && (
                      <>
                        <span className="meta-dot" aria-hidden="true">·</span>
                        <span className="compact-repeats">{extraMeta}</span>
                      </>
                    )}
                  </small>
                </span>
                <PaidButton payment={p} onClick={() => togglePaid(p)} />
                <IconButton glyph="pencil" label={`Edit ${p.name}`} onClick={() => run(edit(p.id))} />
              </article>
            );
          })}
    </div>
  );
}

function PaidButton({ payment, onClick }: { payment: Payment; onClick: () => void }) {
  const paid = payment.state === "paid";
  return (
    <button type="button" className={paid ? "secondary" : "primary"} onClick={onClick}>
      <Glyph name={paid ? "undo" : "check"} size={12.5} /> {paid ? "Undo paid" : "Mark as paid"}
    </button>
  );
}

function Empty({ onPage }: { onPage: (p: Page) => void }) {
  const pick = (icon: string, name: string) => onPage({ name: "form", draft: { id: null, icon, name } });
  return (
    <div className="empty">
      <div className="empty-head">
        <TempoMark size={48} />
        <div>
          <h2>What do you pay every month?</h2>
          <p>Tempo maps your bills around the month and reminds you before they are due.</p>
        </div>
      </div>
      <div className="starters">
        {SERVICES.slice(0, 5).map(([id, name]) => (
          <button type="button" key={id} aria-label={`Add ${name}`} title={name} onClick={() => pick(`brand:${id}`, name)}>
            <Icon icon={`brand:${id}`} size={36} />
          </button>
        ))}
        <button type="button" aria-label="Add Internet" title="Internet" onClick={() => pick("category:internet", "Internet")}>
          <Icon icon="category:internet" size={36} />
        </button>
      </div>
      <button type="button" className="primary" onClick={() => onPage({ name: "pick" })}>
        See all services and bills
      </button>
    </div>
  );
}
