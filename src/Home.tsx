import { useState } from "react";
import { api, type Cell, formatDate, type Payment, type System, type View } from "./api";
import type { Page } from "./App";
import { SERVICES } from "./catalog";
import { MonthInstrument } from "./Dial";
import { Glyph, Icon, IconButton, PaidSeal, TempoMark } from "./parts";

type Props = {
  view: View;
  system: System | undefined;
  selected: string | null;
  onSelect: (date: string | null) => void;
  onShowDay: (date: string) => void;
  onMonth: (period: string | null) => void;
  onPage: (page: Page) => void;
};

function paymentKey(p: Payment): string {
  return `${p.id}:${p.due}`;
}

export function Home({ view, system, selected, onSelect, onShowDay, onMonth, onPage }: Props) {
  const cell = view.weeks.flat().find((c) => c.date === selected && !c.outside);

  return (
    <main className="home">
      <header className="topbar">
        <IconButton glyph="gear" label="Settings" onClick={() => onPage({ name: "settings" })} />
        <span className="brand-title">Tempo</span>
        <button type="button" className="add-btn" onClick={() => onPage({ name: "pick" })}>
          <Glyph name="plus" size={11} /> Add
        </button>
      </header>

      <MonthInstrument view={view} selected={selected} onSelect={onSelect} onMonth={onMonth} />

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
          <Upcoming view={view} onShowDay={onShowDay} />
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

function when(p: Payment): string {
  if (p.state === "paid") return "Paid";
  if (p.days < 0) return p.days === -1 ? "1 day late" : `${-p.days} days late`;
  if (p.days === 0) return "Today";
  return p.days === 1 ? "Tomorrow" : `In ${p.days} days`;
}

function rowSubtitle(p: Payment): string {
  const short = formatDate(p.due, { weekday: "short", day: "numeric", month: "short" });
  if (p.state === "overdue") return `${when(p)}, ${short}`;
  if (p.days === 0) return `Today, ${formatDate(p.due, { day: "numeric", month: "short" })}`;
  if (p.days === 1) return `Tomorrow, ${formatDate(p.due, { day: "numeric", month: "short" })}`;
  if (p.days <= 7) return `${when(p)}, ${short}`;
  return short;
}

function Pill({ payment }: { payment: Payment }) {
  const tone = payment.state !== "due" ? payment.state : payment.days <= 3 ? "soon" : "later";
  return <span className={`pill ${tone}`}>{when(payment)}</span>;
}

function Upcoming({ view, onShowDay }: Pick<Props, "view" | "onShowDay">) {
  const row = (p: Payment) => (
    <li key={paymentKey(p)}>
      <button type="button" className={`row ${p.state}`} onClick={() => onShowDay(p.due)}>
        <Icon icon={p.icon} size={30} />
        <span className="who">
          <strong>{p.name}</strong>
          <small className={p.state === "overdue" ? "late-text" : p.days <= 1 ? "soon-text" : undefined}>
            {rowSubtitle(p)}
          </small>
        </span>
        <span className="row-right">
          <span className="amount">{p.amount}</span>
          {p.state === "overdue" && <span className="row-flag overdue" aria-hidden="true">!</span>}
        </span>
      </button>
    </li>
  );

  return (
    <div className="lists">
      {view.overdue.length > 0 && (
        <div className="list-group">
          <h2 className="overdue-heading">
            <span className="overdue-mark" aria-hidden="true">!</span>
            <span>Overdue</span>
            <span className="group-count">{view.overdue.length}</span>
          </h2>
          <ul className="list-frame">{view.overdue.map(row)}</ul>
        </div>
      )}
      {view.upcoming.length > 0 && (
        <div className="list-group">
          <h2>
            <span>Upcoming</span>
            <span className="group-count">{view.upcoming.length}</span>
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
            const meta = [p.repeats, p.note].filter(Boolean).join(" · ");
            return (
              <article
                key={key}
                className={`detail-card single ${p.state}${justPaid === key ? " detent-nudge" : ""}`}
              >
                <div className="line">
                  <Icon icon={p.icon} size={36} />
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
