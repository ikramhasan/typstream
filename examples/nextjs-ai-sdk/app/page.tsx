"use client";
// A chat whose answers are Typst documents: useChat streams the model's
// answers, and each one renders as a <Typstream> (@typstream/ai's isStreaming
// says whether it is still being written). It heals every prefix so it
// compiles, keeps the last good render while one doesn't, and finishes the
// document (strict compile, no caret) once the answer is complete. All answers
// share one engine worker; only visible or streaming ones compile. <Telemetry>
// wires typstream's events to the console and an analytics sink. The model
// writes with @typstream/edu's vocabulary (the route's prompt), so answers
// render with its plugin; "Show answers" turns on the teacher's copy. Images
// come from the model's Wikimedia Commons searches (app/api/chat/images.ts),
// fetched here by `fetchImages`.
//
// The chat around it is built from shadcn/ui's AI Elements patterns (Chat,
// Message, Prompt Input, Suggestion): Message Scroller follows the answer while
// you stay at the bottom and lets you scroll away from it. As pages, an answer
// is cut off below the text being written, so that bottom is the text.
//
// An answer can be edited on its pages (#36): Edit shows it in <TypstEditor>,
// installed from typstream's shadcn registry into components/typst-editor/
// (`pnpm registry:sync`, #176), the same pages, with a toolbar, and Done shows
// the edited document again (here, for exports; the chat itself is never
// rewritten).
//
// A follow-up ("make it harder") gets a new answer: the document again, with
// the changes. The chat goes to the route as it is, and nothing in it is ever
// rewritten (app/api/chat/route.ts says why).
//
// A deployment has no Anthropic key of its own: when the route says so, a
// dialog asks for the visitor's (app/api/chat/key.ts). It stays in this page's
// memory, goes with each request, and is gone when the page closes; without
// one, the route replays a recorded worksheet.

import { useChat } from "@ai-sdk/react";
import { isStreaming, textOf } from "@typstream/ai";
import { EditorPages, type TypstEditorOptions, TypstEditorProvider, useTypstEditor } from "@typstream/editor-react";
import { edu, SHOW_ANSWERS_INPUT } from "@typstream/edu";
import { googleFonts } from "@typstream/google-fonts";
import { mermaid } from "@typstream/mermaid";
import { mindmap } from "@typstream/mindmap";
import { mindmapIslands } from "@typstream/mindmap/react";
import { DefaultChatTransport, type UIDataTypes, type UIMessage } from "ai";
import {
  ArrowUpIcon,
  CheckIcon,
  ClipboardCopyIcon,
  CopyIcon,
  FileDownIcon,
  FileTextIcon,
  FileTypeIcon,
  ImageIcon,
  KeyRoundIcon,
  LoaderCircleIcon,
  PencilIcon,
  RotateCwIcon,
  SquareIcon,
  SquarePenIcon,
} from "lucide-react";
import { type FormEvent, memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type DocumentState,
  fetchImages,
  htmlCompat,
  Typstream,
  type TypstreamInfo,
  universe,
  useTypstream,
} from "typstream";
import { FixedToolbarButtons } from "@/components/typst-editor/fixed-toolbar-buttons";
import { FloatingToolbar } from "@/components/typst-editor/floating-toolbar";
import { FloatingToolbarButtons } from "@/components/typst-editor/floating-toolbar-buttons";
import { FixedToolbar, ToolbarEnd } from "@/components/typst-editor/toolbar";
import { EditorOverlays, EditorRoot } from "@/components/typst-editor/typst-editor";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Message, MessageContent, MessageFooter } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ChatTools } from "./api/chat/images";
import { type ChatConfig, KEY_HEADER } from "./api/chat/key";
import { Telemetry } from "./telemetry";

type Target = "html" | "paged";

const TARGETS = [
  { label: "HTML", value: "html" },
  { label: "Pages", value: "paged" },
] satisfies { label: string; value: Target }[];

/**
 * The vocabulary and fonts the route's prompt teaches: edu, any Google Fonts family, which the
 * engine downloads from jsDelivr the first time an answer names it, mind maps, and Mermaid diagrams,
 * which the engine's worker draws with pele (its module loads with the first answer). A constant: a new
 * array would reopen every answer.
 */
const PLUGINS = [edu, googleFonts, mindmap, mermaid];
/**
 * The editor's: `typstream`'s <Typstream> adds html-compat and universe (CeTZ and the other packages) before
 * the plugins it's given, and the editor must open the document with the same ones to draw the same pages.
 */
const EDITOR_PLUGINS = [htmlCompat, universe, ...PLUGINS];

/**
 * The images the model's searches found: resized ones on thumb.wikimedia.org, small originals on
 * upload.wikimedia.org. Both send CORS headers, so no proxy. Only these hosts: a model can be
 * steered into writing an image URL that carries what it read to someone else's server. One
 * resolver for every answer, so each image downloads once.
 */
const IMAGES = fetchImages({ hosts: ["thumb.wikimedia.org", "upload.wikimedia.org"] });

/** Messages with the route's tools: an image search shows up as a `tool-searchImages` part. */
type ChatMessage = UIMessage<unknown, UIDataTypes, ChatTools>;
type ImageSearchPart = Extract<ChatMessage["parts"][number], { type: "tool-searchImages" }>;
/** edu's answers (blanks filled in, worked answers, answer keys) appear only with this input. */
const ANSWERS = { [SHOW_ANSWERS_INPUT]: "true" };

type Suggestion = { label: string; prompt: string };

/**
 * One request per thing edu and its Universe packages can write, to try each with a click. Most are
 * tools/llm-corpus's requests (src/requests.mjs), the ones the prompt kit was measured on; number
 * lines, graph paper, photos (the image search), mind maps and the fletcher, cetz-plot and alchemist
 * ones are new.
 */
const SUGGESTIONS: { group: string; items: Suggestion[] }[] = [
  {
    group: "Templates",
    items: [
      {
        label: "Worksheet",
        prompt:
          "A grade 7 science worksheet on photosynthesis with fill-in-the-blank, multiple choice and one question where students label a diagram of a leaf.",
      },
      { label: "Quiz", prompt: "A 10-question multiple-choice quiz on European capitals for grade 6." },
      {
        label: "Exam",
        prompt:
          "A 90-minute Algebra II final exam in three sections (multiple choice, short answer, extended response) with points for each question and an answer key.",
      },
      {
        label: "Handout",
        prompt: "A handout explaining the Pythagorean theorem, with a labelled right triangle and a worked example.",
      },
      { label: "Lesson plan", prompt: "A 45-minute lesson plan for grade 4 on the water cycle." },
      { label: "Rubric", prompt: "A rubric for an argumentative essay with 4 criteria and 4 performance levels." },
    ],
  },
  {
    group: "Questions and answers",
    items: [
      {
        label: "True or false",
        prompt: "A true/false quiz on cell biology for grade 9: 12 statements, with the answers.",
      },
      {
        label: "Matching",
        prompt: "A beginner Spanish vocabulary quiz on food: a matching section and a fill-in-the-blank section.",
      },
      {
        label: "Room for working",
        prompt:
          "A grade 8 worksheet on solving linear equations in one variable, getting harder as it goes, with room for working.",
      },
      {
        label: "Written answers",
        prompt:
          "A grade 5 reading comprehension worksheet: a short original story (about 250 words) followed by 6 questions.",
      },
      {
        label: "Worked solutions",
        prompt: "A 60-minute calculus midterm on limits and derivatives, with worked solutions for the teacher.",
      },
    ],
  },
  {
    group: "Drawings and science",
    items: [
      {
        label: "Coordinate plane",
        prompt: "A grade 7 worksheet on plotting points in the coordinate plane and reading coordinates off a grid.",
      },
      {
        label: "Number line",
        prompt: "A grade 6 worksheet on adding and subtracting negative numbers, using number lines.",
      },
      {
        label: "Graph paper",
        prompt: "A grade 5 worksheet where students draw a bar chart of a class survey on graph paper.",
      },
      {
        label: "Line graph",
        prompt:
          "A grade 8 worksheet on reading a line graph of a city's temperature over one week, with the graph plotted.",
      },
      {
        label: "Diagram",
        prompt: "A grade 7 handout on food chains in a pond, with a diagram of arrows showing who eats whom.",
      },
      {
        label: "Chemical equations",
        prompt: "A grade 9 chemistry worksheet: balance 10 chemical equations, from easy to hard, with an answer key.",
      },
      {
        label: "Molecules",
        prompt: "A grade 11 chemistry handout on alkanes, with the skeletal structures of methane to pentane.",
      },
      { label: "Units", prompt: "A short grade 10 physics quiz on SI units and unit conversions." },
      {
        label: "Photos",
        prompt: "A grade 6 geography handout on the New Seven Wonders of the World, with a photo of each.",
      },
    ],
  },
  {
    // @typstream/mindmap: interactive in the HTML target (pan, zoom, open and close branches), the
    // Typst drawing as pages and in exports.
    group: "Mind maps",
    items: [
      { label: "Mind map", prompt: "A mind map of photosynthesis for grade 7, standard depth, as a teaching aid." },
      {
        label: "Revision map",
        prompt:
          "A detailed, text-focused revision mind map of the causes of World War I for grade 10, with a colour per kind of cause and the immediate trigger in red.",
      },
      {
        label: "Map with photos",
        prompt: "A visual mind map of the water cycle for grade 4, with photos on the main stages.",
      },
    ],
  },
  {
    // @typstream/mermaid: ```mermaid blocks, drawn by pele in the engine's worker, the same as pages,
    // in HTML and in both exports.
    group: "Diagrams",
    items: [
      {
        label: "Flowchart",
        prompt: "A grade 6 handout on the water cycle, with a flowchart of its stages.",
      },
      {
        label: "Sequence diagram",
        prompt: "A grade 9 biology handout on how a nerve signal travels, with a sequence diagram of each step.",
      },
      {
        label: "Timeline",
        prompt: "A grade 8 history handout on the Industrial Revolution, with a timeline of its key inventions.",
      },
      {
        label: "Pie chart",
        prompt: "A grade 7 worksheet on percentages, using a pie chart of how a class gets to school.",
      },
    ],
  },
  {
    group: "Languages and fonts",
    items: [
      { label: "Arabic", prompt: "A short multiple-choice quiz in Arabic for grade 4 on the solar system." },
      { label: "Bengali", prompt: "A grade 3 multiplication quiz in Bengali, 8 questions." },
      {
        label: "Fonts",
        prompt:
          "A grade 2 handwriting practice sheet on animal names, in a friendly handwritten font with rounded headings.",
      },
    ],
  },
];

/** Once there's a document, changes a teacher asks for: each answer is the document again, changed. */
const FOLLOW_UPS: Suggestion[] = [
  { label: "Harder", prompt: "Make the practice questions a little harder." },
  { label: "One more question", prompt: "Add one more question at the end of the practice, in the same style." },
  { label: "Simpler words", prompt: "Rewrite the explanations in simpler words for younger students." },
  { label: "Fix a mistake", prompt: "Check the worked example and fix it if anything is wrong." },
];

/**
 * The document in an answer: its text after the last image search. The model is told to search
 * first and write nothing before the document, so anything it says before a search is chatter, not
 * Typst; and one answer is one document even if its text comes in several parts.
 */
const documentOf = (message: ChatMessage) => {
  const searches = message.parts.map((part, i) => (part.type === "tool-searchImages" ? i : -1));
  return textOf({ ...message, parts: message.parts.slice(Math.max(...searches) + 1) });
};

/** One image search: what it's looking for while it runs, then what it found. */
const ImageSearch = ({ part }: { part: ImageSearchPart }) => {
  const query = part.input?.query ? `“${part.input.query}”` : "images";
  let text = `Searching Wikimedia Commons for ${query}…`;
  if (part.state === "output-available") {
    const output = part.output;
    text =
      "error" in output
        ? `Image search for ${query} failed: ${output.error}`
        : `Found ${output.images.length} images for ${query} on Wikimedia Commons`;
  } else if (part.state === "output-error") {
    text = `Image search for ${query} failed: ${part.errorText}`;
  }
  const running = part.state === "input-streaming" || part.state === "input-available";
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <ImageIcon className="size-3.5 shrink-0" />
      <span className={running ? "shimmer" : undefined}>{text}</span>
    </p>
  );
};

/** A ghost icon button with a tooltip, as Message's actions are. */
const Action = ({ label, onClick, disabled, children }: ActionProps) => (
  <Tooltip>
    <TooltipTrigger
      render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} disabled={disabled} />}
    >
      {children}
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

type ActionProps = { label: string; onClick: () => void; disabled?: boolean; children: ReactNode };

type CopySourceProps = { target: Target; text: string; exportHtml: TypstreamInfo["exportHtml"]; disabled: boolean };

/**
 * Copies the answer in the view's form: as pages, its Typst source; as HTML, the file
 * `useTypstream().exportHtml()` makes (the export with edu's CSS, the theme and the fonts the answer
 * uses), which opens on its own. The HTML is a promise in a ClipboardItem, since Safari copies only
 * within the click, not after an await.
 */
const CopySource = ({ target, text, exportHtml, disabled }: CopySourceProps) => {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const what = target === "html" ? "HTML" : "Typst source";
  const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : `Copy ${what}`;
  const copy = () => {
    const content = target === "html" ? exportHtml() : Promise.resolve(text);
    return typeof ClipboardItem === "undefined"
      ? content.then((t) => navigator.clipboard.writeText(t))
      : navigator.clipboard.write([
          new ClipboardItem({ "text/plain": content.then((t) => new Blob([t], { type: "text/plain" })) }),
        ]);
  };
  return (
    <Action
      label={label}
      disabled={disabled}
      onClick={() => {
        copy()
          .then(() => setState("copied"))
          .catch((e: unknown) => {
            console.error(`[typstream] copying the ${what} failed:`, e);
            setState("failed");
          })
          .finally(() => setTimeout(() => setState("idle"), 2000));
      }}
    >
      {state === "copied" ? <CheckIcon /> : <CopyIcon />}
    </Action>
  );
};

/**
 * Copies the answer formatted, for a paste into Google Docs, Word or LibreOffice: `useTypstream().copyToClipboard()`
 * writes HTML with its fonts, headings, lists, tables, pictures and equations, and its text. It starts the write
 * within the click, as Safari needs.
 */
const CopyFormatted = ({ copy, disabled }: { copy: TypstreamInfo["copyToClipboard"]; disabled: boolean }) => {
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const label =
    state === "copying"
      ? "Copying…"
      : state === "copied"
        ? "Copied for Google Docs and Word"
        : state === "failed"
          ? "Copy failed"
          : "Copy for Google Docs and Word";
  return (
    <Action
      label={label}
      disabled={disabled || state === "copying"}
      onClick={() => {
        setState("copying");
        copy()
          .then(() => setState("copied"))
          .catch((e: unknown) => {
            console.error("[typstream] copying the document failed:", e);
            setState("failed");
          })
          .finally(() => setTimeout(() => setState("idle"), 2000));
      }}
    >
      {state === "copied" ? <CheckIcon /> : <ClipboardCopyIcon />}
    </Action>
  );
};

/** A file name from the document's title (an edu template's `title:` or the first heading). */
const fileName = (source: string, extension: string) => {
  const title = /title:\s*\[([^\]\n]+)\]/.exec(source)?.[1] ?? /^=+\s+(.+)$/m.exec(source)?.[1] ?? "document";
  const name = title
    .replace(/[*_#$\\]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${name || "document"}.${extension}`;
};

type ExportFormat = "pdf" | "html" | "docx";

const FORMATS: Record<ExportFormat, { what: string; type: string }> = {
  pdf: { what: "PDF", type: "application/pdf" },
  html: { what: "HTML", type: "text/html" },
  docx: { what: "Word (.docx)", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
};

type ExportProps = { format: ExportFormat; source: string; disabled: boolean; children: ReactNode } & Pick<
  TypstreamInfo,
  "exportPdf" | "exportHtml" | "exportDocx"
>;

/**
 * Downloads the answer, compiled in final mode with the component's `inputs`, so with "Show answers"
 * on it's the teacher's copy too. A PDF (`useTypstream().exportPdf()`) has the pages the preview
 * shows (fit-width only scales them); HTML is the file `exportHtml()` makes (edu's CSS, the theme
 * and the fonts the answer uses), which opens on its own; a Word file (`exportDocx()`, beta) is an
 * editable DOCX laid out as the PDF, whichever view is shown (a mind map is a picture in it).
 */
const Export = ({ format, exportPdf, exportHtml, exportDocx, source, disabled, children }: ExportProps) => {
  const [state, setState] = useState<"idle" | "exporting" | "failed">("idle");
  const { what, type } = FORMATS[format];
  const label = state === "exporting" ? "Exporting…" : state === "failed" ? "Export failed" : `Export ${what}`;
  const file = (): Promise<Blob> =>
    (format === "html" ? exportHtml() : format === "docx" ? exportDocx() : exportPdf()).then(
      (content) => new Blob([content as BlobPart], { type }),
    );
  return (
    <Action
      label={label}
      disabled={disabled || state === "exporting"}
      onClick={() => {
        setState("exporting");
        file()
          .then((blob) => {
            const url = URL.createObjectURL(blob);
            const download = fileName(source, format);
            Object.assign(window.document.createElement("a"), { href: url, download }).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setState("idle");
          })
          .catch((e: unknown) => {
            console.error(`[typstream] ${what} export failed:`, e);
            setState("failed");
            setTimeout(() => setState("idle"), 3000);
          });
      }}
    >
      {state === "exporting" ? <LoaderCircleIcon className="animate-spin" /> : children}
    </Action>
  );
};

/** Page headers and footers sit in the margins; the text being written never does. */
const MARGIN = 0.08;

/**
 * Where the text being written is: the last run, in reading order, on the last page with text in its
 * body. `y` is in the page's points, from its top. (As the website's live demo finds it.)
 */
function streamPosition(state: DocumentState | null): { page: number; y: number; height: number } | null {
  const artifact = state?.artifact;
  if (artifact?.target !== "paged") return null;
  for (let i = artifact.pages.length - 1; i >= 0; i--) {
    const page = artifact.pages[i];
    const body = page?.text?.filter((run) => run.y > page.height * MARGIN && run.y < page.height * (1 - MARGIN));
    const run = body?.[body.length - 1];
    if (page && run) return { page: page.index, y: run.y, height: page.height };
  }
  return null;
}

/** How much of the page shows below the line being written, in points: about two lines. */
const BELOW = 36;

/**
 * While an answer streams, the height to cut it off at: just below the text being written. A page is
 * there whole as soon as it starts, mostly blank, and the scroller follows the bottom of the content;
 * cut off, the bottom is the text, and the page grows as it's written. `null` shows everything (the
 * answer is complete).
 */
function useStreamClip(state: DocumentState | null, streaming: boolean, target: Target) {
  const host = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<number | null>(null);
  const latest = useRef(state);
  latest.current = state;
  const measure = useCallback(() => {
    const el = host.current;
    if (!el || !streaming) return setClip(null);
    if (target === "html") {
      // HTML is laid out on pages too: cut it off below the caret, which follows the text being written.
      const caret = el.querySelector(".typstream-caret");
      const flow = el.querySelector<HTMLElement>(".typstream-flow");
      if (!caret || !flow) return setClip((clip) => clip ?? 48);
      // BELOW is in points, 4/3 px each in the flow, which is scaled as its pages are.
      const scale = flow.getBoundingClientRect().width / flow.offsetWidth;
      const y = caret.getBoundingClientRect().bottom - el.getBoundingClientRect().top + BELOW * (4 / 3) * scale;
      return setClip(Math.ceil(y));
    }
    const position = streamPosition(latest.current);
    const page = position && el.querySelector(`.typstream-page[data-page="${position.page + 1}"]`);
    // No text yet: show the top of the first page, not a blank sheet.
    if (!page) return setClip((clip) => clip ?? 48);
    const rect = page.getBoundingClientRect();
    const y = rect.top - el.getBoundingClientRect().top + ((position.y + BELOW) / position.height) * rect.height;
    setClip(Math.ceil(y));
  }, [streaming, target]);
  useLayoutEffect(measure, [measure]);
  return { host, clip, measure };
}

type AnswerProps = {
  text: string;
  streaming: boolean;
  target: Target;
  answers: boolean;
  busy: boolean;
  onRetry: () => void;
};

const Answer = ({ text: answered, streaming, target, answers, busy, onRetry }: AnswerProps) => {
  const t = useTypstream();
  // Edited on its pages: the teacher's text, shown and exported in place of the answer's.
  const [editing, setEditing] = useState(false);
  // The same function on every render: each key re-renders the answer, and the editor's toolbars render
  // again only when what they show changes.
  const done = useCallback(() => setEditing(false), []);
  const [edited, setEdited] = useState<string | null>(null);
  // Images uploaded in the editor: the edited text names them, so the page view and its exports need them too.
  const [files, setFiles] = useState<Record<string, Uint8Array | string | null>>({});
  const text = streaming ? answered : (edited ?? answered);
  // Compiles that failed while streaming. The last good render stays on screen, so a reader never
  // sees them; the smoke test checks there were none.
  const [stale, setStale] = useState(0);
  const frame = t.openFrames[0]?.frame;
  const { host, clip, measure } = useStreamClip(t.state, streaming, target);
  return (
    <Message>
      <MessageContent>
        {editing ? (
          // The editor shows the pages as the page view does (either target: HTML is laid out on the same
          // pages), and edits them there.
          <article className="answer editing px-4 pt-2 pb-8" data-target="paged">
            <AnswerEditor
              source={text}
              onChange={setEdited}
              files={files}
              // What this editor added since it opened: merged, so a second session keeps the first one's uploads.
              onFilesChange={(added) => setFiles((before) => ({ ...before, ...added }))}
              inputs={answers ? ANSWERS : undefined}
              onDone={done}
            />
          </article>
        ) : (
          <article
            // Pages on their own, as sheets with shadows (app/globals.css), inset so the chat's scroll area doesn't
            // cut the shadows off at the sides. HTML is laid out on the same pages, so it looks the same.
            className="answer px-4 pt-2 pb-8"
            data-status={t.status}
            data-stale={stale}
            data-target={target}
          >
            <div
              ref={host}
              // Clipped vertically only: the pages' shadows stay at their sides while the answer streams.
              className={clip === null ? undefined : "overflow-y-clip"}
              style={clip === null ? undefined : { height: clip }}
            >
              <Typstream
                ref={t.ref}
                source={text}
                isStreaming={streaming}
                target={target}
                plugins={PLUGINS}
                files={files}
                // A mind map is interactive in the HTML target (pan, zoom, open and close branches): React Flow,
                // loaded the first time an answer has one. Pages show its drawing.
                islands={mindmapIslands}
                resolveImage={IMAGES}
                inputs={answers ? ANSWERS : undefined}
                layout="fit-width"
                animated
                caret
                onRendered={measure}
                onStatusChange={(status) => {
                  if (status === "stale" || status === "error") setStale((n) => n + 1);
                }}
              />
            </div>
          </article>
        )}
        <MessageFooter className="gap-1 px-0">
          {/* Exports compile the page view's document, which isn't mounted while the editor shows. */}
          <CopySource target={target} text={text} exportHtml={t.exportHtml} disabled={streaming || editing} />
          <CopyFormatted copy={t.copyToClipboard} disabled={streaming || editing} />
          <Export
            format={target === "html" ? "html" : "pdf"}
            exportPdf={t.exportPdf}
            exportHtml={t.exportHtml}
            exportDocx={t.exportDocx}
            source={text}
            disabled={streaming || editing}
          >
            <FileDownIcon />
          </Export>
          <Export
            format="docx"
            exportPdf={t.exportPdf}
            exportHtml={t.exportHtml}
            exportDocx={t.exportDocx}
            source={text}
            disabled={streaming || editing}
          >
            <FileTypeIcon />
          </Export>
          <Action
            label={editing ? "Done editing" : "Edit"}
            onClick={() => setEditing((on) => !on)}
            disabled={streaming}
          >
            {editing ? <CheckIcon /> : <PencilIcon />}
          </Action>
          <Action label="Retry" onClick={onRetry} disabled={busy}>
            <RotateCwIcon />
          </Action>
          <span className={streaming ? "shimmer ml-2" : "ml-2"}>
            {t.status}
            {streaming && frame ? ` · writing a ${frame}…` : ""}
            {t.diagnostics.length ? ` · ${t.diagnostics.length} diagnostics` : ""}
          </span>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
};

/** The visitor's Anthropic key, when the server has none: in memory only, never stored, and sent with each request. */
let visitorKey = "";

/** Where the chat is sent. Headers are read on each request, so a key entered later goes with the next one. */
const transport = new DefaultChatTransport<ChatMessage>({
  api: "/api/chat",
  headers: (): Record<string, string> => (visitorKey ? { [KEY_HEADER]: visitorKey } : {}),
});

/**
 * Asks for the visitor's Anthropic key. Use sets it for the requests that follow; Replay a sample (or no key)
 * leaves the route replaying its recorded worksheet.
 */
const KeyDialog = ({
  open,
  onOpenChange,
  onKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onKey: (key: string) => void;
}) => {
  const [value, setValue] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            onKey(value.trim());
            setValue("");
          }}
        >
          <DialogHeader>
            <DialogTitle>Your Anthropic API key</DialogTitle>
            <DialogDescription>
              This demo asks Claude with your key. It stays in this tab's memory and goes only with your requests: it
              isn't saved, and closing the page forgets it. Without one, a recorded worksheet replays.
            </DialogDescription>
          </DialogHeader>
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-ant-…"
            aria-label="Anthropic API key"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onKey("")}>
              Replay a sample
            </Button>
            <Button type="submit" disabled={!value.trim()}>
              Use key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** A suggestion: its label on the button, its request (also the tooltip) sent on click. */
const SuggestionButton = ({ item, onSend, disabled, className }: SuggestionButtonProps) => (
  <Tooltip>
    <TooltipTrigger
      render={
        <Button
          variant="outline"
          size="sm"
          className={className}
          disabled={disabled}
          onClick={() => onSend(item.prompt)}
        />
      }
    >
      {item.label}
    </TooltipTrigger>
    <TooltipContent className="max-w-xs">{item.prompt}</TooltipContent>
  </Tooltip>
);

type SuggestionButtonProps = {
  item: Suggestion;
  onSend: (prompt: string) => void;
  disabled?: boolean;
  className?: string;
};

export default function Page() {
  const chat = useChat<ChatMessage>({ transport });
  const { messages, setMessages, sendMessage, regenerate, stop, status, error } = chat;
  const [input, setInput] = useState("");
  const [target, setTarget] = useState<Target>("paged");
  const [answers, setAnswers] = useState(false);
  // Whether to ask for a key (only when the server has none), whether the dialog is open, and whether one is set.
  const [askForKey, setAskForKey] = useState(false);
  const [keyDialog, setKeyDialog] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  useEffect(() => {
    void fetch("/api/chat")
      .then((response) => response.json() as Promise<ChatConfig>)
      .then(({ serverKey }) => {
        setAskForKey(!serverKey);
        setKeyDialog(!serverKey);
      });
  }, []);
  const formRef = useRef<HTMLFormElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const hasDocument = messages.some((message) => message.role === "assistant" && documentOf(message));

  const send = (text: string) => {
    if (!text.trim() || busy) return;
    void sendMessage({ text: text.trim() });
    setInput("");
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) void stop();
    else send(input);
  };

  return (
    <Telemetry>
      <MessageScrollerProvider autoScroll>
        <main className="mx-auto flex h-dvh max-w-3xl flex-col">
          <KeyDialog
            open={keyDialog}
            onOpenChange={setKeyDialog}
            onKey={(key) => {
              visitorKey = key;
              setHasKey(key !== "");
              setKeyDialog(false);
            }}
          />
          <header className="flex items-center justify-between gap-4 px-4 py-4">
            <h1 className="font-medium">typstream × AI SDK</h1>
            {messages.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setMessages([])} disabled={busy}>
                <SquarePenIcon data-icon="inline-start" />
                New chat
              </Button>
            )}
            {askForKey && (
              <Button variant="ghost" size="sm" onClick={() => setKeyDialog(true)}>
                <KeyRoundIcon data-icon="inline-start" />
                {hasKey ? "Change key" : "Add key"}
              </Button>
            )}
            <Label className="ml-auto font-normal">
              <Switch checked={answers} onCheckedChange={setAnswers} />
              Show answers
            </Label>
            <Select items={TARGETS} value={target} onValueChange={(value) => value && setTarget(value as Target)}>
              <SelectTrigger size="sm" aria-label="Render as">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TARGETS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </header>

          <div className="min-h-0 flex-1">
            {messages.length === 0 ? (
              <Empty className="h-full justify-start overflow-y-auto">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <FileTextIcon />
                  </EmptyMedia>
                  <EmptyTitle>What should we write?</EmptyTitle>
                  <EmptyDescription>
                    Ask for a worksheet, quiz, handout or mind map, or try one of the capabilities below. The model
                    writes Typst, and it renders as it streams.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="max-w-2xl gap-4">
                  {SUGGESTIONS.map(({ group, items }) => (
                    <section key={group} className="flex flex-col items-center gap-2">
                      <h2 className="text-xs text-muted-foreground">{group}</h2>
                      <div className="flex flex-wrap justify-center gap-2">
                        {items.map((item) => (
                          <SuggestionButton key={item.label} item={item} onSend={send} />
                        ))}
                      </div>
                    </section>
                  ))}
                </EmptyContent>
              </Empty>
            ) : (
              <MessageScroller>
                {/* No scrollbar: the scroller follows the answer, and its button jumps to the end. Important,
                    since the component's own `scrollbar-thin` sets the same property. */}
                <MessageScrollerViewport className="no-scrollbar!">
                  <MessageScrollerContent aria-busy={busy} className="px-4 pb-4">
                    {messages.map((message) => (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor={message.role === "user"}
                      >
                        {message.role === "user" ? (
                          <Message align="end">
                            <MessageContent>
                              <Bubble align="end" variant="muted">
                                <BubbleContent className="whitespace-pre-wrap">{textOf(message)}</BubbleContent>
                              </Bubble>
                            </MessageContent>
                          </Message>
                        ) : (
                          <div className="flex flex-col gap-3">
                            {message.parts.map((part, i) =>
                              part.type === "tool-searchImages" ? (
                                // biome-ignore lint/suspicious/noArrayIndexKey: a message's parts never reorder.
                                <ImageSearch key={i} part={part} />
                              ) : null,
                            )}
                            {documentOf(message) && (
                              <Answer
                                text={documentOf(message)}
                                streaming={isStreaming(message, chat)}
                                target={target}
                                answers={answers}
                                busy={busy}
                                onRetry={() => void regenerate({ messageId: message.id })}
                              />
                            )}
                          </div>
                        )}
                      </MessageScrollerItem>
                    ))}
                    {/* Until the first token arrives there's no answer to show: say the model is on it. */}
                    {status === "submitted" && (
                      <MessageScrollerItem>
                        <p className="shimmer text-sm text-muted-foreground">Writing…</p>
                      </MessageScrollerItem>
                    )}
                    {error && (
                      <MessageScrollerItem>
                        <Message>
                          <MessageContent>
                            <Bubble variant="destructive">
                              <BubbleContent>Something went wrong: {error.message}</BubbleContent>
                            </Bubble>
                            <MessageFooter className="px-0">
                              <Button variant="outline" size="sm" onClick={() => void regenerate()}>
                                <RotateCwIcon data-icon="inline-start" />
                                Try again
                              </Button>
                            </MessageFooter>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            )}
          </div>

          {/* Once the chat has started, suggestions in a row: changes to the document once there is one, the
              same requests as before until then. Each sends its request in this chat. */}
          {messages.length > 0 && (
            <div className="no-scrollbar flex scroll-fade-x gap-2 overflow-x-auto overscroll-x-contain px-4 pt-2">
              {(hasDocument ? FOLLOW_UPS : SUGGESTIONS.flatMap(({ items }) => items)).map((item) => (
                <SuggestionButton key={item.label} item={item} onSend={send} disabled={busy} className="shrink-0" />
              ))}
            </div>
          )}

          <form ref={formRef} onSubmit={onSubmit} className="px-4 pt-2 pb-4">
            <InputGroup>
              <InputGroupTextarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends, Shift+Enter starts a new line.
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!busy) formRef.current?.requestSubmit();
                  }
                }}
                placeholder={hasDocument ? "Ask for a change…" : "Ask for a worksheet…"}
                aria-label="Message"
                className="min-h-14"
              />
              <InputGroupAddon align="block-end">
                <InputGroupButton
                  type="submit"
                  variant="default"
                  size="icon-sm"
                  className="ml-auto rounded-full"
                  disabled={!busy && !input.trim()}
                  aria-label={busy ? "Stop" : "Send"}
                >
                  {busy ? <SquareIcon /> : <ArrowUpIcon />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        </main>
      </MessageScrollerProvider>
    </Telemetry>
  );
}

/**
 * An answer on its pages in the editor, composed from the registry's pieces (components/typst-editor/):
 * the default toolbars, with Done at the fixed toolbar's end.
 */
function AnswerEditor({
  onDone,
  ...options
}: Omit<TypstEditorOptions, "plugins" | "resolveImage"> & { onDone: () => void }) {
  const editor = useTypstEditor({
    ...options,
    plugins: EDITOR_PLUGINS,
    resolveImage: IMAGES,
    layout: "fit-width",
    autoFocus: true,
  });
  return (
    <TypstEditorProvider editor={editor}>
      <AnswerEditorLayout onDone={onDone} />
    </TypstEditorProvider>
  );
}

/** Rendered again only when the editor's state does: each key re-renders the answer, not its toolbars. */
const AnswerEditorLayout = memo(function AnswerEditorLayout({ onDone }: { onDone: () => void }) {
  return (
    <EditorRoot>
      <FixedToolbar>
        <FixedToolbarButtons />
        <ToolbarEnd>
          <Button size="sm" onClick={onDone}>
            <CheckIcon data-icon="inline-start" />
            Done
          </Button>
        </ToolbarEnd>
      </FixedToolbar>
      <EditorPages />
      <FloatingToolbar>
        <FloatingToolbarButtons />
      </FloatingToolbar>
      <EditorOverlays />
    </EditorRoot>
  );
});
