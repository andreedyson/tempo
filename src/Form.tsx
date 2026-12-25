import { type ComponentProps, type FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { amountText, editAmount, parseAmount, type Style } from "./amount";
import { api, formatDate, type Item, type Repeat, type View } from "./api";
import { DatePicker } from "./DatePicker";
import "./form.css";
import { Icon, PageHeader, Select } from "./parts";
import { Picker } from "./Picker";

/** A new payment has `id: null` and only what the user picked so far. */
export type Draft = Item | { id: null; icon: string; name: string; date?: string | undefined };

const REPEATS: [Repeat["kind"], string][] = [
  ["weekly", "Weekly"],
  ["monthly", "Monthly"],
  ["days", "Every … days"],
  ["yearly", "Yearly"],
  ["once", "Once"],
];

type Props = { view: View; draft: Draft; onDone: () => void; onSaved: (date: string) => void };

export function Form({ view, draft, onDone, onSaved }: Props) {
  const existing = draft.id === null ? null : draft;
  const styleOf = (code: string): Style =>
    view.currencies.find((c) => c.code === code) ?? { decimals: 2, group: ",", point: "." };

  const [icon, setIcon] = useState(draft.icon);
  const [name, setName] = useState(draft.name);
  const [currency, setCurrency] = useState(existing?.currency ?? view.settings.currency);
  const [amount, setAmount] = useState(existing ? amountText(existing.amount, styleOf(existing.currency)) : "");
  const [kind, setKind] = useState<Repeat["kind"]>(existing?.repeat.kind ?? "monthly");
  const [every, setEvery] = useState(existing?.repeat.kind === "days" ? String(existing.repeat.every) : "30");
  const [day, setDay] = useState(existing?.day ?? Number((draft.id === null && draft.date ? draft.date : view.today).slice(8)));
  // Monthly bills pick a day and then a month. The others start from one exact date.
  const [start, setStart] = useState<string | null>(existing?.first ?? null);
  const [date, setDate] = useState(existing?.first ?? (draft.id === null ? draft.date : undefined) ?? view.today);
  const [note, setNote] = useState(existing?.note ?? "");
  const [options, setOptions] = useState<string[]>([]);
  const [next, setNext] = useState<string[]>([]);
  const [fallback, setFallback] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [choosingIcon, setChoosingIcon] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const monthly = kind === "monthly";
  const everyDays = Number(every);
  const validEvery = Number.isInteger(everyDays) && everyDays >= 2 && everyDays <= 366;
  const wanted = start ?? fallback;
  // Changing the day keeps the chosen month: the option in it, whatever its date is now.
  const first = monthly ? (options.find((o) => o.slice(0, 7) === wanted.slice(0, 7)) ?? fallback) : date;

  useEffect(() => {
    let live = true;
    void api.startOptions(day, existing?.first ?? null).then(([list, soonest]) => {
      if (!live) return;
      setOptions(list);
      setFallback(soonest);
    });
    return () => {
      live = false;
    };
  }, [day, existing?.first]);

  useEffect(() => {
    let live = true;
    if (!first || kind === "once" || (kind === "days" && !validEvery)) setNext([]);
    else {
      const repeat: Repeat = kind === "days" ? { kind, every: everyDays } : { kind };
      void api.nextDates(repeat, first, day).then((list) => live && setNext(list.slice(1)));
    }
    return () => {
      live = false;
    };
  }, [kind, everyDays, validEvery, first, day]);

  if (choosingIcon) {
    return (
      <Picker
        title="Choose an icon"
        onBack={() => setChoosingIcon(false)}
        onPick={(next) => {
          setIcon(next);
          setChoosingIcon(false);
        }}
      />
    );
  }

  const style = styleOf(currency);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const value = parseAmount(amount, style.decimals);
    if (!name.trim()) return setError("Give this payment a name.");
    if (value === null) return setError(style.decimals ? "Enter an amount, like 19.99." : "Enter an amount, like 350.000.");
    if (kind === "days" && !validEvery) return setError("Enter a number of days from 2 to 366.");
    setBusy(true);
    try {
      await api.save(draft.id, { name, icon, amount: value, currency, repeat: kind === "days" ? { kind, every: everyDays } : { kind }, first, day, note });
      if (existing) onDone();
      else onSaved(first);
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api.remove(draft.id!);
      onDone();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <form className="page" onSubmit={save} noValidate>
      <PageHeader title={existing ? "Edit payment" : "New payment"} onBack={onDone}>
        <button type="submit" className="primary" disabled={busy || !first}>
          Save
        </button>
      </PageHeader>
      <div className="scroll fields">
        <div className="identity">
          <button type="button" className="change-icon" aria-label="Change icon" title="Change icon" onClick={() => setChoosingIcon(true)}>
            <Icon icon={icon} size={56} />
          </button>
          <label>
            <span>Name</span>
            <input value={name} autoFocus={!name} maxLength={80} spellCheck={false} placeholder="Home internet" onChange={(e) => setName(e.target.value)} />
          </label>
        </div>

        <div className="pair">
          <label className="grow">
            <span>Amount</span>
<AmountInput value={amount} style={style} autoFocus={!!name && !existing} onText={setAmount} />
          </label>
          <label>
            <span>Currency</span>
            <Select value={currency} onChange={(e) => {
                const value = parseAmount(amount, style.decimals);
                const to = styleOf(e.target.value);
                // Same number, new separators. Never converted.
                if (value !== null) setAmount(amountText(Math.floor(value / 10 ** style.decimals) * 10 ** to.decimals + (style.decimals === to.decimals ? value % 10 ** style.decimals : 0), to));
                setCurrency(e.target.value);
              }}>
              {view.currencies.map((c) => (
                <option key={c.code}>{c.code}</option>
              ))}
            </Select>
          </label>
        </div>

        <fieldset>
          <legend>Repeats</legend>
          <div className="repeats">
            {REPEATS.map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === kind}
                onClick={() => {
                  if (first && id === "monthly" && !monthly) {
                    setDay(Number(first.slice(8)));
                    setStart(first);
                  } else if (first && monthly && id !== "monthly") setDate(first);
                  setKind(id);
                }}
              >
                {id === "days" && validEvery && kind === "days" ? `Every ${everyDays} days` : label}
              </button>
            ))}
          </div>
          {kind === "days" && (
            <label className="every">
              Every
              <input
                value={every}
                inputMode="numeric"
                maxLength={3}
                aria-label="Number of days"
                onChange={(e) => setEvery(e.target.value.replace(/\D/g, ""))}
              />
              days
            </label>
          )}
        </fieldset>

        {monthly ? (
          <>
            <fieldset>
              <legend>Due on day</legend>
              <div className="days">
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <button type="button" key={d} aria-pressed={d === day} onClick={() => { setDay(d); if (!existing) setStart(null); }}>
                    {d}
                  </button>
                ))}
              </div>
              {day > 28 && <p className="hint">In shorter months it falls on the last day.</p>}
            </fieldset>
            <label>
              <span>First payment</span>
              <Select value={first} onChange={(e) => setStart(e.target.value)}>
                {options.map((o) => (
                  <option key={o} value={o}>
                    {formatDate(o, { weekday: "short", day: "numeric", month: "long", year: "numeric" })}
                  </option>
                ))}
              </Select>
            </label>
          </>
        ) : (
          <fieldset>
            <legend>{kind === "once" ? "Due date" : "First payment"}</legend>
            <DatePicker key={kind} value={date} today={view.today} weekStart={view.weeks[0]?.[0]?.date ?? "2026-11-29"} onChange={setDate} />
          </fieldset>
        )}
        {next.length > 0 && (
          <p className="next-dates">
            <span>Then</span> {next.map((d) => formatDate(d, { day: "numeric", month: "short", ...(kind === "yearly" && { year: "numeric" }) })).join(", ")}
          </p>
        )}

        <label>
          <span>Note (optional)</span>
          <input value={note} maxLength={200} placeholder="Plan or customer number" onChange={(e) => setNote(e.target.value)} />
        </label>

        {existing &&
          (confirming ? (
            <div className="confirm" role="alert">
              <p>Delete {existing.name} and its payment history?</p>
              <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                Keep
              </button>
              <button type="button" className="danger" onClick={() => void remove()}>
                Delete
              </button>
            </div>
          ) : (
            <button type="button" className="delete" onClick={() => setConfirming(true)}>
              Delete payment
            </button>
          ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function AmountInput({ value, style, onText, ...rest }: { value: string; style: Style; onText: (text: string) => void } & Omit<ComponentProps<"input">, "style" | "value">) {
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current !== null) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  // Lets React redraw even when the edit changes nothing, so a rejected key doesn't stay.
  const [, redraw] = useState(0);
  return (
    <input
      {...rest}
      ref={input}
      className="money"
      value={value}
      inputMode="decimal"
      maxLength={20}
      placeholder={style.decimals ? "0.00" : "0"}
      onChange={(e) => {
        const event = e.nativeEvent as InputEvent;
        const pasted = /Paste|Drop|Replacement/.test(event.inputType ?? "");
        const next = editAmount(e.target.value, e.target.selectionStart ?? e.target.value.length, { typed: event.data ?? null, pasted }, style);
        caret.current = next.caret;
        redraw((n) => n + 1);
        onText(next.text);
      }}
      onBlur={() => {
        const amount = parseAmount(value, style.decimals);
        if (amount !== null) onText(amountText(amount, style));
      }}
    />
  );
}
