import { useState } from "react";
import { BILLS, SERVICES } from "./catalog";
import { Glyph, Icon, PageHeader } from "./parts";

type Props = { title: string; onBack: () => void; onPick: (icon: string, name: string) => void };

export function Picker({ title, onBack, onPick }: Props) {
  const [query, setQuery] = useState("");
  const q = query.trim();
  const hit = ([, name]: readonly [string, string]) => name.toLowerCase().includes(q.toLowerCase());
  const services = SERVICES.filter(hit);
  const bills = BILLS.filter(hit);

  const tiles = (kind: string, list: readonly (readonly [string, string])[]) => (
    <div className="picks">
      {list.map(([id, name]) => (
        <button type="button" key={id} onClick={() => onPick(`${kind}:${id}`, id === "other" ? "" : name)}>
          <Icon icon={`${kind}:${id}`} size={42} />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );

  return (
    <main className="page">
      <PageHeader title={title} onBack={onBack} />
      <label className="search">
        <Glyph name="search" size={14} />
        <input autoFocus placeholder="Search, or type any name" aria-label="Search" value={query} maxLength={80} spellCheck={false} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !q) return;
            const [s] = services;
            const [b] = bills;
            if (s) onPick(`brand:${s[0]}`, s[1]);
            else if (b) onPick(`category:${b[0]}`, b[1]);
            else onPick("category:other", q);
          }}
        />
      </label>
      <div className="scroll">
        {q && (
          <button type="button" className="custom" onClick={() => onPick("category:other", q)}>
            <Icon icon="category:other" size={34} />
            <span>
              Use “{q}” as the name
            </span>
          </button>
        )}
        {bills.length > 0 && (
          <>
            <h2>Bills</h2>
            {tiles("category", bills)}
          </>
        )}
        {services.length > 0 && (
          <>
            <h2>Services</h2>
            {tiles("brand", services)}
          </>
        )}
      </div>
    </main>
  );
}
