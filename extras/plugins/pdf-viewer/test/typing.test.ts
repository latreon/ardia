import { test } from "node:test";
import assert from "node:assert/strict";

import { hexOf, hsvOf, keptHsv, parseHex, wheelPick, wheelSpot } from "../src/color.ts";
import { LINE, TEXT_PAD, boxFor, caretNear, caretSpot, linesOf, typeStroke, widthOf } from "../src/typing.ts";
import type { Typed } from "../src/typing.ts";

const plain = { shift: false, control: false, alt: false, platform: false };
const press = (typed: Typed, key: string, mods: Partial<typeof plain> = {}, keyChar: string | null = null) => typeStroke(typed, { key, keyChar, modifiers: { ...plain, ...mods } }, 12, 400) ?? typed;

test("Control moves and deletes by word except on a Mac, and wrapping keeps an emoji whole", () => {
  const at = { text: "one two", caret: 7, anchor: 7 };
  const word = (key: string, mac: boolean) => typeStroke(at, { key, keyChar: null, modifiers: { ...plain, control: true } }, 12, 400, mac);
  assert.equal(word("left", false)?.caret, 4);
  assert.equal(word("backspace", false)?.text, "one ");
  assert.equal(word("left", true)?.caret, 0);
  assert.deepEqual(linesOf("😀😀", 96, 48).map((line) => "😀😀".slice(line.start, line.end)), ["😀", "😀"]);
});

test("letters are as wide as the engine's Helvetica", () => {
  assert.equal(widthOf("Quick (Brown) fox: 12.5% Way", 20).toFixed(1), "272.3");
  assert.equal(widthOf("Second line", 20).toFixed(1), "104.5");
});

test("typing, moving, selecting and deleting behave like a text field", () => {
  let typed: Typed = { text: "", caret: 0, anchor: 0 };
  for (const char of "Hey you") typed = press(typed, char === " " ? "space" : char.toLowerCase(), {}, char);
  assert.deepEqual(typed, { text: "Hey you", caret: 7, anchor: 7 });
  typed = press(typed, "backspace", { alt: true });
  assert.equal(typed.text, "Hey ");
  typed = press(typed, "enter");
  for (const char of "two") typed = press(typed, char, {}, char);
  assert.equal(typed.text, "Hey \ntwo");
  typed = press(typed, "up");
  assert.ok(typed.caret < 4);
  typed = press(typed, "end", { shift: true });
  assert.equal(typed.caret, 4);
  typed = press(press(typed, "a", { platform: true }), "x", {}, "x");
  assert.deepEqual(typed, { text: "x", caret: 1, anchor: 1 }, "typing replaces what's selected");
  const pair = press({ text: "a\u{1f600}", caret: 3, anchor: 3 }, "backspace");
  assert.equal(pair.text, "a", "a pair of halves goes together");
  assert.equal(typeStroke(typed, { key: "s", keyChar: "s", modifiers: { ...plain, platform: true } }, 12, 400), null, "a command isn't typed");
});

test("the box holds its words, and a click lands on the letter under it", () => {
  const text = "The directors agree that nothing should wait\nfor anything";
  const lines = linesOf(text, 12, 120);
  assert.ok(lines.length > 2 && lines.every((line) => line.width <= 120));
  assert.equal(lines.map((line) => text.slice(line.start, line.end)).join(" "), text.replace("\n", " "));
  const box = boxFor({ x: 10, y: 20 }, lines, 12);
  assert.equal(box.h, lines.length * 12 * LINE + 2 * TEXT_PAD);
  const again = linesOf(text, 12, box.w - 2 * TEXT_PAD);
  assert.deepEqual(again, lines, "the engine wraps the kept box the same way");
  for (const at of [0, 5, 14, 30, text.length]) {
    const spot = caretSpot(text, lines, at, 12);
    assert.equal(caretNear(text, lines, 12, { x: spot.x + 0.01, y: spot.y + 4 }), at);
  }
});

test("the wheel gives back the color it was given, and gray keeps its place", () => {
  for (const hex of ["#1971c2", "#ffd400", "#e03131", "#ffffff", "#000000", "#459a00"]) assert.equal(hexOf(hsvOf(hex)), hex);
  const picked = wheelPick({ x: 120, y: 40 }, 146, 0.8);
  const spot = wheelSpot(picked, 146);
  assert.ok(Math.abs(spot.x - 120) < 1e-6 && Math.abs(spot.y - 40) < 1e-6);
  assert.equal(wheelPick({ x: 73, y: 900 }, 146, 1).s, 1, "past the rim stays on it");
  assert.equal(wheelPick({ x: 100, y: 73 }, 146, 0).v, 1, "a pick on black isn't black");
  const gray = { h: 210, s: 0, v: 0.5 };
  assert.deepEqual(keptHsv(hexOf(gray), gray), gray);
  assert.deepEqual([parseHex("FC0"), parseHex(" #1971c2 "), parseHex("#12"), parseHex("red")], ["#ffcc00", "#1971c2", null, null]);
});
