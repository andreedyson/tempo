import { type ComponentProps, type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { GLYPHS } from "./glyphs";

export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name, size = 16 }: { name: GlyphName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
      <path d={GLYPHS[name]} />
    </svg>
  );
}

/** Compact horological Tempo dial emblem for brand moments such as the empty state. */
export function TempoMark({ size = 48 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" className="tempo-mark">
      {/* Outer instrument bezel & dial face */}
      <circle cx="24" cy="24" r="21" className="tm-bezel" />
      <circle cx="24" cy="24" r="18.5" className="tm-face" />
      {/* Elapsed quarter-arc */}
      <path d="M24 5.5A18.5 18.5 0 0 1 42.5 24H24V5.5Z" className="tm-elapsed" />
      {/* Inner chapter face */}
      <circle cx="24" cy="24" r="11" className="tm-inner" />
      {/* Cardinal precision ticks */}
      <line x1="24" y1="6.5" x2="24" y2="10" className="tm-tick-major" />
      <line x1="41.5" y1="24" x2="38" y2="24" className="tm-tick-major" />
      <line x1="24" y1="41.5" x2="24" y2="38" className="tm-tick-major" />
      <line x1="6.5" y1="24" x2="10" y2="24" className="tm-tick-major" />
      {/* Diagonal minor ticks */}
      <line x1="36.4" y1="11.6" x2="34.5" y2="13.5" className="tm-tick" />
      <line x1="36.4" y1="36.4" x2="34.5" y2="34.5" className="tm-tick" />
      <line x1="11.6" y1="36.4" x2="13.5" y2="34.5" className="tm-tick" />
      <line x1="11.6" y1="11.6" x2="13.5" y2="13.5" className="tm-tick" />
      {/* Blued-steel chronometer hand pointing to 2 o'clock */}
      <line x1="24" y1="24" x2="33.5" y2="15.5" className="tm-hand" />
      <circle cx="24" cy="24" r="2.6" className="tm-pivot" />
      {/* Paid verification pip at 4 o'clock */}
      <circle cx="35.2" cy="31.5" r="3.2" className="tm-pip" />
    </svg>
  );
}

/** The rubber stamp a payment gets on the day card. `fresh` lands it. */
export function PaidSeal({ fresh = false, compact = false }: { fresh?: boolean; compact?: boolean }) {
  return (
    <span className={`paid-seal${compact ? " compact" : ""}${fresh ? " fresh" : ""}`}>
      <Glyph name="check" size={compact ? 8 : 10} />
      <span>Paid</span>
    </span>
  );
}

/** `icon` is "brand:claude" or "category:internet". */
export function Icon({ icon, size }: { icon: string; size: number }) {
  const [kind, id = "other"] = icon.split(":");
  return (
    <span className={`icon ${kind === "brand" ? "" : `category cat-${id}`}`} style={{ width: size, height: size }}>
      {kind === "brand" ? (
        <img src={`/brands/${id}.svg`} alt="" draggable={false} decoding="sync" />
      ) : (
        <Glyph name={(id in GLYPHS ? id : "other") as GlyphName} size={size * 0.6} />
      )}
    </span>
  );
}

export function IconButton({ glyph, label, ...rest }: { glyph: GlyphName; label: string } & ComponentProps<"button">) {
  return (
    <button type="button" className="icon-button" aria-label={label} title={label} {...rest}>
      <Glyph name={glyph} size={14} />
    </button>
  );
}

export function PageHeader({ title, onBack, children }: { title: string; onBack: () => void; children?: ReactNode }) {
  return (
    <header className="page-header">
      <IconButton glyph="left" label="Back" onClick={onBack} />
      <h1>{title}</h1>
      <div className="page-action">{children}</div>
    </header>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

export function Select({ children, ...rest }: ComponentProps<"select">) {
  return (
    <span className="select">
      <select {...rest}>{children}</select>
      <Glyph name="updown" size={12} />
    </span>
  );
}

/** A segmented control. The raised part slides to the chosen segment, whatever its width. */
export function Segments<T extends string>({
  value,
  options,
  onChange,
  label,
  className = "",
}: {
  value: T;
  options: readonly (readonly [id: T, content: ReactNode])[];
  onChange: (id: T) => void;
  label?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<string>();

  useLayoutEffect(() => {
    const active = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box.current || !active) return;
    const whole = box.current;
    const measure = () => {
      const left = active.offsetLeft;
      const right = whole.clientWidth - left - active.offsetWidth;
      setClip(`inset(0 ${right}px 0 ${left}px round var(--segment-radius))`);
    };
    measure();
    // The font arrives after the first paint and changes the widths.
    const watch = new ResizeObserver(measure);
    watch.observe(active);
    return () => watch.disconnect();
  }, [value]);

  return (
    <div className={`segments ${className}`} role="group" aria-label={label} ref={box}>
      <span className="segments-thumb" aria-hidden="true">
        <i style={{ clipPath: clip ?? "inset(0 100% 0 0)" }} />
      </span>
      {options.map(([id, content]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
          {content}
        </button>
      ))}
    </div>
  );
}

/** The check beside "All paid". Paying the last bill, and only that, throws paper confetti. */
export function PaidMark({ party }: { party: boolean }) {
  return (
    <span className={`paid-mark${party ? " fresh" : ""}`} aria-hidden="true">
      <Glyph name="check" size={13} />
      {party && <Confetti />}
    </span>
  );
}

function Confetti() {
  const bits = useRef(
    Array.from({ length: 22 }, (_, i) => {
      const angle = (-100 + (i / 21) * 150 + (Math.random() - 0.5) * 16) * (Math.PI / 180);
      const reach = 46 + Math.random() * 74;
      return {
        "--x": `${(Math.cos(angle) * reach).toFixed(0)}px`,
        "--y": `${(Math.sin(angle) * reach * 0.6).toFixed(0)}px`,
        "--spin": `${Math.round(Math.random() * 540 - 270)}deg`,
        animationDelay: `${Math.round(Math.random() * 70)}ms`,
      } as CSSProperties;
    }),
  );
  return (
    <span className="confetti">
      {bits.current.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </span>
  );
}
