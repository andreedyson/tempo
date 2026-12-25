import assert from "node:assert/strict";
import { test } from "node:test";
import { amountText, editAmount, groupTyped, parseAmount, type Style } from "./amount.ts";

const USD: Style = { decimals: 2, group: ",", point: "." };
const IDR: Style = { decimals: 0, group: ".", point: "," };
/** Presses keys one at a time at the end of the field. "<" is Backspace. */
function type(keys: string, style: Style, start = ""): string {
  let text = start;
  for (const k of keys) {
    const raw = k === "<" ? text.slice(0, -1) : text + k;
    text = editAmount(raw, raw.length, { typed: k === "<" ? null : k, pasted: false }, style).text;
  }
  return text;
}

test("dollars and cents", () => {
  for (const [text, want] of [
    ["20", 2000], ["17.99", 1799], ["17,99", 1799], ["$1,234.50", 123450],
    ["1,200", 120000], ["9.5", 950], [".99", 99], ["5.", 500],
    ["", null], ["abc", null], ["0", null], ["12.3456", null], ["1.2.3", null],
  ] as const) assert.equal(parseAmount(text, 2), want, text);
});

test("rupiah has no cents, dots are thousands", () => {
  for (const [text, want] of [
    ["350000", 350000], ["350.000", 350000], ["Rp1.350.000", 1350000], ["35.00", null], ["350.000,00", 350000],
  ] as const) assert.equal(parseAmount(text, 0), want, text);
});

test("saved prices round-trip", () => {
  for (const [n, style, text] of [[1799, USD, "17.99"], [100005, USD, "1,000.05"], [350000, IDR, "350.000"]] as const) {
    assert.equal(amountText(n, style), text);
    assert.equal(parseAmount(text, style.decimals), n);
  }
});

test("typing adds the separators", () => {
  assert.equal(type("1350000", IDR), "1.350.000");
  assert.equal(type("350.000", IDR), "350.000", "typed dots are harmless");
  assert.equal(type("350000<", IDR), "35.000");
  assert.equal(type("1234567.891", USD), "1,234,567.89");
  assert.equal(type("17,99", USD), "17.99", "comma key works for cents");
  assert.equal(type("1234,5", USD), "1,234.5");
  assert.equal(type(".99", USD), "0.99");
  assert.equal(type("1.2.3", USD), "1.23");
  assert.equal(type("007", USD), "7");
  assert.equal(type("abc", USD), "");
});

test("the cursor stays with its digit", () => {
  // 1,234 with the cursor after "1", typing 9.
  assert.deepEqual(editAmount("19,234", 2, { typed: "9", pasted: false }, USD), { text: "19,234", caret: 2 });
  assert.deepEqual(editAmount("9123.456", 1, { typed: "9", pasted: false }, IDR), { text: "9.123.456", caret: 1 });
  assert.deepEqual(editAmount("1350.000", 1, { typed: null, pasted: false }, IDR), { text: "1.350.000", caret: 1 });
});

test("pasting either style, and changing currency", () => {
  const paste = (t: string, s: Style) => editAmount(t, t.length, { typed: null, pasted: true }, s).text;
  assert.equal(paste("Rp1.350.000", IDR), "1.350.000");
  assert.equal(paste("Rp350.000,00", IDR), "350.000");
  assert.equal(paste("$1.234,50", USD), "1,234.50");
  assert.equal(groupTyped("350.000".replaceAll(".", ""), USD), "350,000");
});
