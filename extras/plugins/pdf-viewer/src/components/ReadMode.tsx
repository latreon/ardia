import * as widgets from "ardia/widgets";
import { Canvas, ScrollView } from "ardia/widgets";
import type { Leaf, ReadWash } from "../anchor.ts";
import { SELECTION_FILL, imageSrc, px, readStyle, withAlpha } from "../look.ts";
import { isPicture } from "../parse.ts";
import { claimPress, layerPress, pressIsClaimed } from "../press.ts";
import { MEASURE_TAIL, NUMBER_ROOM, PAGE_RULE, READ_COLUMN, READ_INSET, READ_PAD, READ_TOP, blockLook, measuredHeight, pictureSize, readColumn, readPill } from "../read.ts";
import { AUTHOR_LINE, BULLET, TITLE_SCALE } from "../read-text.ts";
import type { DocumentStore } from "../store.ts";
import type { FlowBlock, ReadSelection } from "../types.ts";
import { SelectionPill, pillWidth, stackHeight } from "./SelectionPill.tsx";
import { Spacer } from "./Sidebar.tsx";
import { Presence, paneLook } from "../ui/index.ts";

type Paper = ReturnType<typeof readStyle>;
type Selectable = (props: Record<string, unknown>) => unknown;
type Pointer = { x: number; y: number; button?: string; clickCount?: number; pressed?: boolean; modifiers?: { shift?: boolean } };

const SelectableText = (widgets as unknown as { SelectableText?: Selectable }).SelectableText;

function Words(props: { doc: DocumentStore; leaf: Leaf; group: string; washes: ReadWash[]; live: boolean; class: string }) {
  const { doc, leaf, live } = props;
  if (SelectableText) {
    return (
      <SelectableText
        key={`leaf-${leaf.order}`}
        class={props.class}
        text={leaf.text}
        group={props.group}
        order={leaf.order}
        marks={props.washes.map(({ start, end, color }) => ({ start, end, color: withAlpha(color, 0.34) }))}
        selectNonce={live ? doc.readSelectNonce : 0}
        clearNonce={live ? doc.readClearNonce : 0}
        onSelection={
          live
            ? (selection: ReadSelection) => {
                if (selection.pressed) claimPress();
                doc.setReadSelection(selection);
              }
            : undefined
        }
      />
    );
  }
  const box = doc.pageText(leaf.page).boxes.find((entry) => entry.leaf.order === leaf.order);
  if (!box) return null;
  return (
    <div key={`leaf-${leaf.order}`} class={`relative shrink-0 w-full h-[${px(box.lines.length * box.line)}] ${props.class} leading-[${px(box.line)}]`}>
      {box.lines.flatMap((line, index) =>
        line.runs.map((run) => (
          <div key={`${line.start}-${run.x}`} class={`absolute left-[${px(run.x)}] top-[${px(index * box.line)}] h-[${px(box.line)}] whitespace-nowrap`}>{run.text}</div>
        )),
      )}
    </div>
  );
}

function Picker(props: { doc: DocumentStore; first: number; pages: number[] }) {
  const { doc, first, pages } = props;
  const commands = pages.flatMap((page) => {
    const top = doc.readTopOf(page);
    const wash = doc.washedOn(page).map((rect) => ({ type: "rect", ...rect, y: rect.y + top, fill: withAlpha(rect.color, 0.34) }));
    const picked = doc.pickedOn(page).map((rect) => ({ type: "rect", ...rect, y: rect.y + top, fill: SELECTION_FILL }));
    return [...wash, ...picked].map(({ x, y, w, h, fill }) => ({ type: "rect", x, y, w, h, fill }));
  });
  return (
    <Canvas
      key="read-picker"
      class="absolute inset-0 cursor-text"
      commands={commands}
      onPointerDown={(event: Pointer) => {
        if ((event.button ?? "left") === "left") layerPress(() => doc.pressRead(first, event.x, event.y, event.clickCount ?? 1, !!event.modifiers?.shift));
      }}
      onPointerMove={(event: Pointer) => doc.dragRead(first, event.x, event.y, event.pressed === true)}
      onPointerUp={() => doc.releaseRead()}
    />
  );
}

function look(block: FlowBlock, size: number, paper: Paper): string {
  const at = blockLook(block, size);
  const face = SelectableText ? `text-[${px(at.size)}] leading-[${at.line}]` : `text-[${px(at.size)}]`;
  if (block.kind === "heading") return `${face} font-semibold ${paper.inkClass}`;
  if (block.kind === "quote") return `${face} ${SelectableText ? "italic" : ""} ${paper.inkClass}`;
  if (block.kind === "caption" || block.kind === "footnote") return `${face} ${paper.softClass}`;
  return `${face} ${paper.inkClass}`;
}

function Picture(props: { doc: DocumentStore; paper: Paper; block: FlowBlock }) {
  const { doc, paper, block } = props;
  const size = pictureSize(block, doc.readSize, doc.flowBody, readColumn(doc.viewport.width));
  const crop = doc.cropFor(block, size.w);
  const rect = block.rect;
  const zoom = rect ? size.w / rect.w : 1;
  const image = !crop || !rect ? null : crop.whole ? (
    <div class="absolute inset-0 overflow-hidden">
      <img src={imageSrc(crop.path)} class={`absolute -left-[${px(rect.x * zoom)}] -top-[${px(rect.y * zoom)}] w-[${px(crop.whole.w * zoom)}] h-[${px(crop.whole.h * zoom)}]`} />
    </div>
  ) : (
    <img src={imageSrc(crop.path)} class="size-full" />
  );
  const framed = block.kind === "figure" || !!crop?.whole;
  return (
    <div class="flex flex-row items-center w-full">
      {block.kind === "formula" && block.number ? <div class={`shrink-0 w-[${px(NUMBER_ROOM)}]`} /> : null}
      <div class="flex flex-row justify-center flex-1 min-w-0">
        <div class={`relative shrink-0 w-[${px(size.w)}] h-[${px(size.h)}] ${framed ? "rounded-lg overflow-hidden" : ""} ${crop ? "" : paper.codeClass}`}>{image}</div>
      </div>
      {block.kind === "formula" && block.number ? <div class={`shrink-0 w-[${px(NUMBER_ROOM)}] text-right text-[${px(doc.readSize * 0.9)}] ${paper.softClass}`}>{block.number}</div> : null}
    </div>
  );
}

function frame(block: FlowBlock, paper: Paper): string {
  if (block.kind === "heading") return `pt-[${px(blockLook(block, 1).before)}]`;
  if (block.kind === "quote") return `pl-4 border-l-2 ${paper.quoteBorderClass}`;
  return block.kind === "code" ? `px-4 py-3 rounded-xl ${paper.codeClass}` : "";
}

function ReadPage(props: { doc: DocumentStore; paper: Paper; page: number; live: boolean }) {
  const { doc, paper, page, live } = props;
  const group = live ? "read" : `measure-${page}`;
  const washes = live ? doc.readWashes() : new Map<number, ReadWash[]>();
  const words = (leaf: Leaf, style: string) => <Words doc={doc} leaf={leaf} group={group} washes={washes.get(leaf.order) ?? []} live={live} class={style} />;
  const blocks = doc.blocksOn(page).filter((block) => block.kind !== "title" || page > 0);
  const linesOf = doc.readLines(page);
  const placed = SelectableText ? null : doc.pageText(page).blocks;
  const top = placed ? doc.readTopOf(page) + doc.readRun.y : 0;
  return (
    <div key={`read-${page}`} class="flex flex-col gap-4 w-full pb-4">
      {page === 0 ? (
        <div class={`flex flex-col gap-2 pt-[${px(READ_TOP)}] pb-4`}>
          {words(doc.readLeaves()[0], `text-[${px(doc.readSize * TITLE_SCALE)}] ${SelectableText ? "leading-tight" : ""} font-bold ${paper.inkClass}`)}
          {doc.info?.author ? <div class={`h-[${px(AUTHOR_LINE)}] text-[13px] truncate ${paper.softClass}`}>{doc.info.author}</div> : null}
        </div>
      ) : (
        <div class={`flex flex-row items-center gap-4 h-[${px(PAGE_RULE)}]`}>
          <div class={`flex-1 h-px ${paper.ruleClass}`} />
          <div class={`text-[11px] font-medium ${paper.softClass}`}>{`Page ${page + 1}`}</div>
          <div class={`flex-1 h-px ${paper.ruleClass}`} />
        </div>
      )}
      {blocks.map((block, index) => {
        const at = placed?.[index];
        if (at && !doc.readNear(top + at.y, at.h)) return <div key={`away-${index}`} class={`shrink-0 h-[${px(at.h)}]`} />;
        if (isPicture(block)) return <Picture key={`picture-${index}`} doc={doc} paper={paper} block={block} />;
        const style = look(block, doc.readSize, paper);
        const lines = linesOf.get(block) ?? [];
        return block.kind === "list" ? (
          <div key={`block-${index}`} class="flex flex-col gap-1.5">
            {lines.map((leaf) => (
              <div key={`line-${leaf.order}`} class="flex flex-row gap-3">
                <div class={`shrink-0 w-[${px(BULLET)}] text-[${px(doc.readSize)}] leading-[1.625] ${paper.softClass}`}>•</div>
                <div class="flex-1 min-w-0">{words(leaf, style)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div key={`block-${index}`} class={frame(block, paper)}>
            {lines.map((leaf) => words(leaf, style))}
          </div>
        );
      })}
    </div>
  );
}

function Column(props: { children?: unknown }) {
  return (
    <div class={`flex flex-row justify-center w-full px-[${px(READ_PAD)}]`}>
      <div class={`relative flex flex-col w-full max-w-[${px(READ_COLUMN)}]`}>{props.children}</div>
    </div>
  );
}

function ReadPill(props: { doc: DocumentStore }) {
  const { doc } = props;
  const selection = doc.readSelection;
  const away = <Presence id="read-bar" open={false} away={{ y: 4 }} />;
  if (!selection || selection.pressed) return away;
  const wide = pillWidth(doc, true, false);
  const narrow = doc.viewport.width > 0 && doc.viewport.width < wide + 24;
  const width = narrow ? pillWidth(doc, true, true) : wide;
  const at = readPill(selection, doc.viewport, doc.readTop, width, stackHeight(doc));
  if (!at) return away;
  return (
    <Presence id="read-bar" open at={{ y: 0 }} class="absolute">
      <div
        class={`absolute left-[${px(at.x)}] top-[${px(at.y + doc.readTop - READ_INSET)}]`}
        onMouseDown={() => {
          claimPress();
          doc.blockCanvasPointer();
        }}
      >
        <SelectionPill doc={doc} read narrow={narrow} stacked={at.stacked} />
      </div>
    </Presence>
  );
}

function Placeholder(props: { doc: DocumentStore; paper: Paper }) {
  const { doc, paper } = props;
  if (!doc.flow) return <div class={`pt-32 text-[13px] text-center ${paper.softClass}`}>Making a reading view…</div>;
  return (
    <div class="flex flex-col items-center gap-1.5 pt-32">
      <div class={`text-[15px] font-semibold ${paper.inkClass}`}>No Text to Read</div>
      <div class={`max-w-[320px] text-[13px] leading-normal text-center ${paper.softClass}`}>These look like scanned pages. Open Tools and run OCR PDF to recognize their text first.</div>
    </div>
  );
}

export function ReadMode(props: { doc: DocumentStore }) {
  const { doc } = props;
  const paper = readStyle(doc.readPaper);
  const corners = doc.readPaper === "theme" ? "" : paneLook(doc.themeDark, doc.registry.pane).corners;
  const { first, y, end } = doc.readRun;
  const empty = !doc.flow?.length;
  const pages = empty ? [] : Array.from({ length: end - first }, (_, index) => first + index);
  const width = doc.viewport.width;
  const size = doc.readSize;
  const room = doc.toolbarEdge === "top" ? `bottom-0 top-[${px(READ_INSET)}]` : `top-0 bottom-[${px(READ_INSET)}]`;
  return (
    <div class={`relative size-full ${corners} ${paper.groundClass}`}>
      <div class={`absolute inset-x-0 ${room}`}>
        <ScrollView key="read-scroll" direction="vertical" class="size-full" scrollTop={doc.readTarget.top} scrollNonce={doc.readTarget.nonce} onViewport={(event: { scrollTop: number; viewportWidth: number; viewportHeight: number }) => doc.noteReadScroll(event)}>
          <div
            class="relative"
            onMouseDown={() => {
              if (!pressIsClaimed() && doc.readSelection) doc.clearReadSelection();
            }}
          >
            <Column>
              {empty ? <Placeholder doc={doc} paper={paper} /> : <Spacer id="read-lead" height={y} />}
              <div key="read-pages" class="relative flex flex-col w-full">
                {pages.map((page) => (
                  <ReadPage doc={doc} paper={paper} page={page} live />
                ))}
                {SelectableText || !pages.length ? null : <Picker doc={doc} first={first} pages={pages} />}
              </div>
              <Spacer id="read-trail" height={doc.readTail()} />
            </Column>
            <ReadPill doc={doc} />
          </div>
        </ScrollView>
      </div>
      {doc.readMeasures().map((page) => (
        <div key={`read-measure-${page}-${width}-${size}`} class={`absolute inset-x-0 ${room} opacity-0`}>
          <ScrollView
            key="scroll"
            direction="vertical"
            class="size-full"
            onViewport={(event: { contentHeight: number }) => {
              const high = measuredHeight(event.contentHeight);
              if (high !== null) doc.noteReadHeight(page, high, width, size);
            }}
          >
            <Column>
              <ReadPage doc={doc} paper={paper} page={page} live={false} />
              <div class={`w-px shrink-0 h-[${px(MEASURE_TAIL)}]`} />
            </Column>
          </ScrollView>
        </div>
      ))}
    </div>
  );
}
