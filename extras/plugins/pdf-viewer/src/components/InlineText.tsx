import { Canvas } from "ardia/widgets";
import type { Rect } from "../layout.ts";
import { SELECTION_FILL, inkOnPaper, paperIsDark, px, withAlpha } from "../look.ts";
import type { DocumentStore } from "../store.ts";
import { LINE, TEXT_PAD, caretSpot, lineOfCaret, linesOf, widthOf } from "../typing.ts";
import type { TypedLine } from "../typing.ts";

const LIFT = 0.155;

export function Words(props: { id: string; at: { x: number; y: number }; lines: readonly TypedLine[]; size: number; color: string; opacity: number; zoom: number }) {
  const { at, lines, size, zoom } = props;
  const high = size * LINE * zoom;
  return (
    <div key={props.id} class={`absolute left-[${px((at.x + TEXT_PAD) * zoom)}] top-[${px((at.y + TEXT_PAD - size * LIFT) * zoom)}] text-[${px(size * zoom)}] text-[${withAlpha(props.color, props.opacity)}]`}>
      {lines.flatMap((line, row) =>
        line.words.map((word) => (
          <div key={`${row}-${word.x}`} class={`absolute left-[${px(word.x * zoom)}] top-[${px(row * high)}] h-[${px(high)}] leading-[${px(high)}] whitespace-nowrap`}>{word.text}</div>
        )),
      )}
    </div>
  );
}

export function markWords(text: string, rect: Rect, size: number): TypedLine[] {
  return linesOf(text, size, rect.w - 2 * TEXT_PAD);
}

function marks(text: string, lines: readonly TypedLine[], size: number, zoom: number, caret: number, anchor: number): Record<string, unknown>[] {
  const [from, to] = [Math.min(caret, anchor), Math.max(caret, anchor)];
  const high = size * LINE;
  if (from === to) {
    const spot = caretSpot(text, lines, caret, size);
    return [{ type: "rect", x: (TEXT_PAD + spot.x) * zoom - 0.75, y: (TEXT_PAD + spot.y) * zoom, w: 1.5, h: high * zoom, fill: "accent" }];
  }
  return lines.slice(lineOfCaret(lines, from), lineOfCaret(lines, to) + 1).flatMap((line, index) => {
    const row = lineOfCaret(lines, from) + index;
    const x = widthOf(text.slice(line.start, Math.max(line.start, Math.min(line.end, from))), size);
    const end = widthOf(text.slice(line.start, Math.max(line.start, Math.min(line.end, to))), size);
    return [{ type: "rect", x: (TEXT_PAD + x) * zoom, y: (TEXT_PAD + row * high) * zoom, w: Math.max(3, (end - x) * zoom), h: high * zoom, fill: SELECTION_FILL }];
  });
}

export function InlineText(props: { doc: DocumentStore; page: number; zoom: number }) {
  const { doc, page, zoom } = props;
  const { draft } = doc;
  const box = doc.textBox();
  if (!draft || !box || draft.page !== page) return null;
  const { rect, lines, size } = box;
  const caret = draft.caret ?? draft.text.length;
  const ink = inkOnPaper(draft.look?.color ?? doc.inkColor, paperIsDark(doc.paper, doc.themeDark));
  return (
    <div key="inline-text" class="absolute left-0 top-0">
      <Words id="inline-words" at={rect} lines={lines} size={size} color={ink} opacity={draft.look?.opacity ?? 1} zoom={zoom} />
      <Canvas
        key="inline-caret"
        class={`absolute left-[${px(rect.x * zoom)}] top-[${px(rect.y * zoom)}] w-[${px(rect.w * zoom + 2)}] h-[${px(rect.h * zoom)}] cursor-text`}
        commands={[{ type: "roundedRect", x: 0, y: 0, w: rect.w * zoom + 2, h: rect.h * zoom, radius: 3, stroke: withAlpha("#2f6fed", 0.55), width: 1 }, ...marks(draft.text, lines, size, zoom, caret, draft.anchor ?? caret)]}
      />
    </div>
  );
}
