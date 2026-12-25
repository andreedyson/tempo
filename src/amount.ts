/** Reads a typed price into the smallest unit (cents, rupiah). Null if it isn't one. */
export function parseAmount(text: string, decimals: number): number | null {
  const s = text.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;

  // "350.000,00" pasted for a currency without cents.
  let whole = decimals ? s : s.replace(/^(\d{1,3}(?:[.,]\d{3})+)[.,]00$/, "$1");
  let fraction = "";
  if (decimals > 0) {
    // The last separator is the decimal point if one or two digits follow it.
    // Otherwise separators only group thousands: "1,200" or "1.200".
    const m = /^(.*)[.,](\d{0,2})$/.exec(s);
    if (m) {
      whole = m[1] ?? "";
      fraction = m[2] ?? "";
    }
  }
  // Groups must be real thousands, so "12.3456" is a typo, not 123456.
  if (/[.,]/.test(whole) && !/^\d{1,3}([.,]\d{3})+$/.test(whole)) return null;
  const n = Number(whole.replace(/[.,]/g, "") + fraction.padEnd(decimals, "0"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export type Style = { decimals: number; group: string; point: string };

const grouped = (digits: string, group: string) => digits.replace(/\B(?=(\d{3})+$)/g, group);

/** An exact price as text: "1,234.50", "350.000". */
export function amountText(amount: number, { decimals, group, point }: Style): string {
  const unit = 10 ** decimals;
  const whole = grouped(String(Math.floor(amount / unit)), group);
  return decimals ? `${whole}${point}${String(amount % unit).padStart(decimals, "0")}` : whole;
}

/** A half-typed price with its thousands grouped: "1234.5" becomes "1,234.5". */
export function groupTyped(text: string, { decimals, group, point }: Style): string {
  const at = decimals ? text.indexOf(point) : -1;
  const digits = (t: string) => t.replace(/\D/g, "");
  const whole = digits(at < 0 ? text : text.slice(0, at)).replace(/^0+(?=\d)/, "");
  if (at < 0) return grouped(whole, group);
  return `${grouped(whole || "0", group)}${point}${digits(text.slice(at)).slice(0, decimals)}`;
}

/**
 * What the price field shows after an edit, and where the cursor goes.
 * `typed` is the character just entered, or null after deleting; `pasted` text may use
 * either separator style.
 */
export function editAmount(
  raw: string,
  caret: number,
  how: { typed: string | null; pasted: boolean },
  style: Style,
): { text: string; caret: number } {
  const { decimals, group, point } = style;
  if (how.pasted) {
    const value = parseAmount(raw, decimals);
    if (value !== null) {
      const text = amountText(value, style);
      return { text, caret: text.length };
    }
  }
  let before = raw.slice(0, caret);
  const after = raw.slice(caret);
  // Either separator key starts the cents. The grouping ones are added for you.
  if (decimals && how.typed === group) {
    before = before.slice(0, -1) + (before.slice(0, -1).includes(point) || after.includes(point) ? "" : point);
  }
  const text = groupTyped(before + after, style);
  // Keep the same digits to the right of the cursor.
  const counts = (c: string) => /\d/.test(c) || (decimals > 0 && c === point);
  let right = [...after].filter(counts).length;
  let at = text.length;
  while (at > 0 && right > 0) if (counts(text[--at]!)) right--;
  // Before a separator, not after it, so Backspace always removes a digit.
  if (text[at - 1] === group) at--;
  return { text, caret: at };
}
