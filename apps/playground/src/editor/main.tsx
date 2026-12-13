// The editor playground (#36): the registry's editor (apps/website/components/typst-editor/, composed
// as an app composes it) on the real worker with the plugins an app uses, the
// source it writes beside it, and how long the pages take to catch up with a key. `window.typstreamEditor`
// holds the view and the document, for driving it from a browser's console or a test.

import {
  EditorPages,
  type EditorView,
  type EngineDocument,
  TypstEditorProvider,
  useTypstEditor,
} from "@typstream/editor-react";
import { edu } from "@typstream/edu";
import { googleFonts } from "@typstream/google-fonts";
import { htmlCompat } from "@typstream/html-compat";
import { mindmap } from "@typstream/mindmap";
import { TypstreamProvider } from "@typstream/react";
import { universe } from "@typstream/universe";
import { memo, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { FixedToolbarButtons } from "@/components/typst-editor/fixed-toolbar-buttons";
import { FloatingToolbar } from "@/components/typst-editor/floating-toolbar";
import { FloatingToolbarButtons } from "@/components/typst-editor/floating-toolbar-buttons";
import { FixedToolbar } from "@/components/typst-editor/toolbar";
import { EditorOverlays, EditorRoot } from "@/components/typst-editor/typst-editor";
import { sharedEngine } from "../engine";
import { SAMPLES } from "./samples";
import "./editor.css";

const PLUGINS = [htmlCompat, universe, edu, mindmap, googleFonts];

declare global {
  interface Window {
    typstreamEditor?: { view: EditorView; doc: EngineDocument | null; latencies: number[] };
  }
}

/** Keys pressed and when, until the pages show the text they made. */
const useLatency = (view: EditorView | null, doc: EngineDocument | null) => {
  const [stats, setStats] = useState({ last: 0, median: 0, compiles: 0, compileMs: 0 });
  useEffect(() => {
    if (!view || !doc) return;
    const latencies: number[] = [];
    if (window.typstreamEditor) window.typstreamEditor.latencies = latencies;
    let pressed: number | null = null;
    let compiles = 0;
    const onKey = () => {
      pressed ??= performance.now();
    };
    view.element.addEventListener("keydown", onKey, true);
    let shown: unknown = null;
    const off = doc.subscribe((s) => {
      if (s.artifact === shown) return;
      shown = s.artifact;
      compiles++;
      const compileMs = s.lastCompile?.timings.totalMs ?? 0;
      if (pressed !== null && view.laidOut) {
        // The pages are painted at the next frame.
        const start = pressed;
        pressed = null;
        requestAnimationFrame(() => {
          latencies.push(performance.now() - start);
          const sorted = [...latencies].sort((a, b) => a - b);
          setStats({
            last: latencies[latencies.length - 1] ?? 0,
            median: sorted[sorted.length >> 1] ?? 0,
            compiles,
            compileMs,
          });
        });
      } else setStats((x) => ({ ...x, compiles, compileMs }));
    });
    return () => {
      off();
      view.element.removeEventListener("keydown", onKey, true);
    };
  }, [view, doc]);
  return stats;
};

type Stats = ReturnType<typeof useLatency>;

const Layout = memo(function Layout() {
  return (
    <EditorRoot className="ed-editor">
      <FixedToolbar>
        <FixedToolbarButtons />
      </FixedToolbar>
      <EditorPages />
      <FloatingToolbar>
        <FloatingToolbarButtons />
      </FloatingToolbar>
      <EditorOverlays />
    </EditorRoot>
  );
});

/** The editor, composed from the registry's pieces, and how long its pages take after a key. */
const Editor = ({
  source,
  onChange,
  onStats,
}: {
  source: string;
  onChange: (s: string) => void;
  onStats: (s: Stats) => void;
}) => {
  const editor = useTypstEditor({ source, onChange, layout: "fit-width", autoFocus: true });
  const stats = useLatency(editor.view, editor.document);
  useEffect(() => onStats(stats), [stats, onStats]);
  useEffect(() => {
    if (editor.view) window.typstreamEditor = { view: editor.view, doc: editor.document, latencies: [] };
  }, [editor.view, editor.document]);
  return (
    <TypstEditorProvider editor={editor}>
      <Layout />
    </TypstEditorProvider>
  );
};

const App = () => {
  const [sample, setSample] = useState(() => new URLSearchParams(location.search).get("sample") ?? "worksheet");
  const [source, setSource] = useState(SAMPLES[sample] ?? "");
  const [stats, setStats] = useState<Stats>({ last: 0, median: 0, compiles: 0, compileMs: 0 });

  return (
    <TypstreamProvider engine={sharedEngine()} plugins={PLUGINS}>
      <div className="ed-shell">
        <header className="ed-header">
          <strong>typstream editor</strong>
          <select
            value={sample}
            onChange={(e) => {
              setSample(e.target.value);
              setSource(SAMPLES[e.target.value] ?? "");
              history.replaceState(null, "", `?sample=${e.target.value}`);
            }}
          >
            {Object.keys(SAMPLES).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <span className="ed-stats" data-testid="stats">
            key → pages: last {stats.last.toFixed(0)} ms, median {stats.median.toFixed(0)} ms · compiles{" "}
            {stats.compiles} · last compile {stats.compileMs.toFixed(1)} ms
          </span>
        </header>
        <main className="ed-main">
          <Editor key={sample} source={source} onChange={setSource} onStats={setStats} />
          <pre className="ed-source" data-testid="source">
            {source}
          </pre>
        </main>
      </div>
    </TypstreamProvider>
  );
};

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
