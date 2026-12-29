import { type CSSProperties, useRef, useState } from "react";
import { prefersReducedMotion } from "./calendar";

/** An amount whose digits roll to their new value. */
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
