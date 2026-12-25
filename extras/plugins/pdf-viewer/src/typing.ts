import type { Point, Rect, Size } from "./layout.ts";

export type Typed = { text: string; caret: number; anchor: number };
export type TextLook = { size: number; color: string; opacity: number };
export type TypedLine = { start: number; end: number; words: Array<{ text: string; x: number }>; width: number };
export type Stroke = { key: string; keyChar?: string | null; modifiers: { shift: boolean; control: boolean; alt: boolean; platform: boolean } };

export const TEXT_PAD = 2;
export const LINE = 1.2;
const LEAST_ROOM = 48;
const LEAST_WIDTH = 12;

const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

export function widthOf(text: string, size: number): number {
  let sum = 0;
  for (const char of text) sum += WIDTHS[(char.codePointAt(0) ?? 0) - 32] ?? 556;
  return (sum * size) / 1000;
}

export function linesOf(text: string, size: number, room: number): TypedLine[] {
  const lines: TypedLine[] = [];
  const add = (start: number, end: number) => {
    const words: TypedLine["words"] = [];
    for (const match of text.slice(start, end).matchAll(/[^ ]+/g)) words.push({ text: match[0], x: widthOf(text.slice(start, start + match.index), size) });
    lines.push({ start, end, words, width: widthOf(text.slice(start, end), size) });
  };
  let from = 0;
  for (const part of text.split("\n")) {
    const stop = from + part.length;
    let start = from;
    let turn = from;
    for (let at = from; at < stop; at++) {
      if (text[at] === " ") {
        turn = at;
        continue;
      }
      if (at === start || (text.charCodeAt(at) & 0xfc00) === 0xdc00 || widthOf(text.slice(start, at + 1), size) <= room) continue;
      const cut = turn > start ? turn : at;
      add(start, cut);
      start = turn = cut === turn ? cut + 1 : cut;
    }
    add(start, stop);
    from = stop + 1;
  }
  return lines;
}

export function lineOfCaret(lines: readonly TypedLine[], caret: number): number {
  let row = 0;
  lines.forEach((line, index) => {
    if (caret >= line.start) row = index;
  });
  return row;
}

export function caretSpot(text: string, lines: readonly TypedLine[], caret: number, size: number): Point {
  const row = lineOfCaret(lines, caret);
  const line = lines[row];
  return { x: widthOf(text.slice(line.start, Math.min(line.end, caret)), size), y: row * size * LINE };
}

export function caretNear(text: string, lines: readonly TypedLine[], size: number, point: Point): number {
  const line = lines[Math.max(0, Math.min(lines.length - 1, Math.floor(point.y / (size * LINE))))];
  let at = line.start;
  let x = 0;
  while (at < line.end) {
    const char = String.fromCodePoint(text.codePointAt(at) ?? 32);
    const wide = widthOf(char, size);
    if (point.x < x + wide / 2) break;
    x += wide;
    at += char.length;
  }
  return at;
}

export function roomAt(at: Point, page: Size): number {
  return Math.max(LEAST_ROOM, page.w - at.x - 2 * TEXT_PAD - 4);
}

export function boxFor(at: Point, lines: readonly TypedLine[], size: number): Rect {
  const width = Math.max(LEAST_WIDTH, ...lines.map((line) => line.width));
  return { x: at.x, y: at.y, w: width + 2 * TEXT_PAD + 0.5, h: lines.length * size * LINE + 2 * TEXT_PAD };
}

export function startAt(point: Point, size: number, page: Size): Point {
  return { x: Math.max(0, Math.min(page.w - LEAST_ROOM, point.x - TEXT_PAD)), y: Math.max(0, Math.min(page.h - size * LINE - 2 * TEXT_PAD, point.y - TEXT_PAD - (size * LINE) / 2)) };
}

export function guessedSize(rect: Rect, text: string): number {
  const rows = Math.max(1, text.split("\n").length);
  return Math.max(6, Math.min(96, Math.round((rect.h - 2 * TEXT_PAD) / (rows * LINE))));
}

export function selectedText(typed: Typed): string {
  return typed.text.slice(Math.min(typed.caret, typed.anchor), Math.max(typed.caret, typed.anchor));
}

export function insert(typed: Typed, words: string): Typed {
  const [from, to] = [Math.min(typed.caret, typed.anchor), Math.max(typed.caret, typed.anchor)];
  const caret = from + words.length;
  return { text: typed.text.slice(0, from) + words + typed.text.slice(to), caret, anchor: caret };
}

const lastOf = (text: string, at: number): number => (at <= 0 ? 0 : at - ([...text.slice(Math.max(0, at - 2), at)].at(-1)?.length ?? 1));
const nextOf = (text: string, at: number): number => (at >= text.length ? text.length : at + String.fromCodePoint(text.codePointAt(at) ?? 32).length);

function wordEdge(text: string, at: number, step: -1 | 1): number {
  const blank = (index: number) => /\s/.test(text[index] ?? "");
  let to = at;
  if (step < 0) {
    while (to > 0 && blank(to - 1)) to--;
    while (to > 0 && !blank(to - 1)) to--;
    return to;
  }
  while (to < text.length && blank(to)) to++;
  while (to < text.length && !blank(to)) to++;
  return to;
}

export function typeStroke(typed: Typed, stroke: Stroke, size: number, room: number, mac = true): Typed | null {
  const { text, caret, anchor } = typed;
  const { shift, control, platform } = stroke.modifiers;
  const alt = stroke.modifiers.alt || (!mac && control);
  const key = stroke.key.toLowerCase();
  const lines = linesOf(text, size, room);
  const row = lineOfCaret(lines, caret);
  const go = (to: number): Typed => ({ text, caret: to, anchor: shift ? anchor : to });
  const cut = (to: number): Typed => insert(caret === anchor ? { text, caret, anchor: to } : typed, "");
  const beside = (step: -1 | 1): number => {
    if (platform || (control && key.startsWith(step < 0 ? "left" : "right") && !alt)) return step < 0 ? lines[row].start : lines[row].end;
    return alt ? wordEdge(text, caret, step) : step < 0 ? lastOf(text, caret) : nextOf(text, caret);
  };
  switch (key) {
    case "enter":
    case "return":
      return insert(typed, "\n");
    case "backspace":
      return cut(platform ? lines[row].start : alt ? wordEdge(text, caret, -1) : lastOf(text, caret));
    case "delete":
      return cut(alt ? wordEdge(text, caret, 1) : nextOf(text, caret));
    case "left":
    case "arrowleft":
      return !shift && !alt && !platform && caret !== anchor ? go(Math.min(caret, anchor)) : go(beside(-1));
    case "right":
    case "arrowright":
      return !shift && !alt && !platform && caret !== anchor ? go(Math.max(caret, anchor)) : go(beside(1));
    case "up":
    case "arrowup":
    case "down":
    case "arrowdown": {
      const step = key.endsWith("up") ? -1 : 1;
      if (platform || row + step < 0 || row + step >= lines.length) return go(step < 0 ? 0 : text.length);
      const spot = caretSpot(text, lines, caret, size);
      return go(caretNear(text, lines, size, { x: spot.x, y: spot.y + (step + 0.5) * size * LINE }));
    }
    case "home":
      return go(lines[row].start);
    case "end":
      return go(lines[row].end);
    case "tab":
      return null;
  }
  if (platform || control) return (key === "a" ? { text, caret: text.length, anchor: 0 } : null);
  const char = key === "space" ? " " : stroke.keyChar;
  return char && !/[\u0000-\u001f\u007f\uf700-\uf8ff]/.test(char) ? insert(typed, char) : null;
}
