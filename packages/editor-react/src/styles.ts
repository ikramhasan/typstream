// The editor's chrome: a fixed toolbar as Google Docs draws its own (a rounded bar in a light tint,
// dark grey icons, pressed toggles in a light blue, boxes for the style, font and size), menus and
// popovers with a border and a shadow after shadcn/ui's. The document itself is the pages, as the page view draws
// them: nothing here styles it. Plain CSS on shadcn's variables (`--background`, `--foreground`,
// `--muted`, `--accent`, `--border`, `--ring`, `--popover`, `--primary`, `--radius`), so it fits a
// shadcn app as it is and has defaults elsewhere; a published package can't rely on the app's
// Tailwind. Injected as a constructable stylesheet, so strict CSPs need no `'unsafe-inline'`.

/**
 * The dark palette: under the system's dark mode (unless the app is in a `.light` or
 * `[data-theme="light"]` element), and in a `.dark` or `[data-theme="dark"]` element (shadcn's and
 * next-themes' switches) whatever the system's.
 */
const DARK = `    --tse-bg: var(--background, #0a0a0a);
    --tse-fg: var(--foreground, #fafafa);
    --tse-muted: var(--muted, #27272a);
    --tse-muted-fg: var(--muted-foreground, #a1a1aa);
    --tse-accent: var(--accent, #27272a);
    --tse-accent-fg: var(--accent-foreground, #fafafa);
    --tse-border: var(--border, #27272a);
    --tse-popover: var(--popover, #18181b);
    --tse-popover-fg: var(--popover-foreground, #fafafa);
    --tse-primary: var(--primary, #fafafa);
    --tse-primary-fg: var(--primary-foreground, #18181b);
    --tse-bar: var(--typstream-toolbar, #282a2c);
    --tse-bar-fg: var(--typstream-toolbar-foreground, #e3e3e3);
    --tse-bar-hover: var(--typstream-toolbar-hover, rgb(227 227 227 / 0.08));
    --tse-pressed: var(--typstream-toolbar-pressed, #004a77);
    --tse-pressed-fg: var(--typstream-toolbar-pressed-foreground, #c2e7ff);
`;

/**
 * The CSS of the editor's toolbars, menus and panels (the pages are the page view's), for an app that
 * renders them somewhere `ensureEditorStyles` can't reach (a shadow root). @beta
 */
export const EDITOR_CSS: string = `
.tse-root {
  --tse-bar: var(--typstream-toolbar, #edf2fa);
  --tse-bar-fg: var(--typstream-toolbar-foreground, #444746);
  --tse-bar-hover: var(--typstream-toolbar-hover, rgb(68 71 70 / 0.08));
  --tse-pressed: var(--typstream-toolbar-pressed, #d3e3fd);
  --tse-pressed-fg: var(--typstream-toolbar-pressed-foreground, #0b57d0);
  --tse-bg: var(--background, #fff);
  --tse-fg: var(--foreground, #0a0a0a);
  --tse-muted: var(--muted, #f4f4f5);
  --tse-muted-fg: var(--muted-foreground, #71717a);
  --tse-accent: var(--accent, #f4f4f5);
  --tse-accent-fg: var(--accent-foreground, #18181b);
  --tse-border: var(--border, #e4e4e7);
  --tse-ring: var(--ring, #a1a1aa);
  --tse-popover: var(--popover, #fff);
  --tse-popover-fg: var(--popover-foreground, #0a0a0a);
  --tse-primary: var(--primary, #18181b);
  --tse-primary-fg: var(--primary-foreground, #fafafa);
  --tse-destructive: var(--destructive, #dc2626);
  --tse-radius: var(--radius, 0.625rem);
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  color: var(--tse-fg);
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 14px;
}
.tse-root *, .tse-layer * { box-sizing: border-box; }
.tse-layer {
  --tse-bar: var(--typstream-toolbar, #edf2fa);
  --tse-bar-fg: var(--typstream-toolbar-foreground, #444746);
  --tse-bar-hover: var(--typstream-toolbar-hover, rgb(68 71 70 / 0.08));
  --tse-pressed: var(--typstream-toolbar-pressed, #d3e3fd);
  --tse-pressed-fg: var(--typstream-toolbar-pressed-foreground, #0b57d0);
  --tse-bg: var(--background, #fff);
  --tse-fg: var(--foreground, #0a0a0a);
  --tse-muted: var(--muted, #f4f4f5);
  --tse-muted-fg: var(--muted-foreground, #71717a);
  --tse-accent: var(--accent, #f4f4f5);
  --tse-accent-fg: var(--accent-foreground, #18181b);
  --tse-border: var(--border, #e4e4e7);
  --tse-ring: var(--ring, #a1a1aa);
  --tse-popover: var(--popover, #fff);
  --tse-popover-fg: var(--popover-foreground, #0a0a0a);
  --tse-primary: var(--primary, #18181b);
  --tse-primary-fg: var(--primary-foreground, #fafafa);
  --tse-destructive: var(--destructive, #dc2626);
  --tse-radius: var(--radius, 0.625rem);
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 14px;
  color: var(--tse-popover-fg);
}

/* Toolbars */
.tse-toolbar { display: flex; align-items: center; gap: 1px; user-select: none; -webkit-user-select: none; }
.tse-fixed {
  position: sticky;
  top: 0;
  z-index: 30;
  min-height: 40px;
  margin-bottom: 12px;
  padding: 0 6px;
  border-radius: 24px;
  background: var(--tse-bar);
  color: var(--tse-bar-fg);
}
/* One row at any width: groups that don't fit are in the ⋮ menu, so its height (and the pages under it) never
   moves as the selection changes what its buttons say. */
.tse-fixed-items { display: flex; flex: 1 1 auto; align-items: center; min-width: 0; padding: 4px 0; overflow: hidden; }
.tse-group { display: flex; flex: none; align-items: center; gap: 1px; }
.tse-fixed-end { display: flex; flex: none; align-items: center; gap: 1px; padding: 4px 0 4px 6px; }
.tse-field textarea[readonly] { background: var(--tse-muted); color: var(--tse-muted-fg); resize: none; }
/* The caret stays drawn (still) where an item will go while the insert menu's search has the keyboard. */
.tse-root[data-inserting] .typstream-editor .typstream-editor-caret { display: block; animation: none; }
.tse-floating, .tse-bar {
  position: fixed;
  z-index: 50;
  flex-wrap: wrap;
  padding: 3px;
  border: 1px solid var(--tse-border);
  border-radius: calc(var(--tse-radius) - 2px);
  background: var(--tse-popover);
  box-shadow: 0 6px 24px -6px rgb(0 0 0 / 0.18), 0 2px 6px -2px rgb(0 0 0 / 0.08);
  animation: tse-in 120ms ease-out;
}
@keyframes tse-in { from { opacity: 0; transform: translateY(2px) scale(0.98); } }
.tse-separator { flex: none; width: 1px; height: 20px; margin: 0 5px; border: 0; background: color-mix(in oklab, currentColor 25%, transparent); }
.tse-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  min-width: 28px;
  padding: 0 5px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 100ms, color 100ms;
}
.tse-button:hover:not(:disabled) { background: var(--tse-bar-hover); }
.tse-button:focus-visible { outline: 2px solid var(--tse-pressed-fg); outline-offset: -2px; }
.tse-button[aria-pressed="true"], .tse-button[data-active], .tse-button[aria-expanded="true"] { background: var(--tse-pressed); color: var(--tse-pressed-fg); }
.tse-button:disabled { opacity: 0.38; cursor: default; pointer-events: none; }
.tse-button svg { width: 18px; height: 18px; flex: none; stroke-width: 2; }
.tse-button .tse-chevron { width: 10px; height: 10px; margin-left: auto; opacity: 0.9; }
.tse-button[data-variant="primary"] { background: var(--tse-primary); color: var(--tse-primary-fg); }
.tse-button[data-variant="primary"]:hover { background: color-mix(in oklab, var(--tse-primary) 88%, transparent); color: var(--tse-primary-fg); }
.tse-button[data-variant="destructive"]:hover { background: color-mix(in oklab, var(--tse-destructive) 12%, transparent); color: var(--tse-destructive); }
/* Popovers and floating bars keep shadcn's quieter toggles. */
.tse-layer .tse-button[aria-pressed="true"], .tse-layer .tse-button[data-active], .tse-layer .tse-button[aria-expanded="true"] { background: var(--tse-accent); color: var(--tse-accent-fg); }
.tse-layer .tse-button:hover:not(:disabled) { background: var(--tse-accent); color: var(--tse-accent-fg); }
.tse-layer .tse-button:focus-visible { outline-color: var(--tse-ring); }
/* The overflow (⋮) row is the toolbar's own: its colours. */
.tse-layer .tse-overflow { padding: 4px 6px; border-radius: 8px; background: var(--tse-bar); color: var(--tse-bar-fg); max-height: none; }
.tse-layer .tse-overflow .tse-toolbar { flex-wrap: wrap; row-gap: 4px; }
.tse-layer .tse-overflow .tse-button[aria-pressed="true"], .tse-layer .tse-overflow .tse-button[data-active], .tse-layer .tse-overflow .tse-button[aria-expanded="true"] { background: var(--tse-pressed); color: var(--tse-pressed-fg); }
.tse-layer .tse-overflow .tse-button:hover:not(:disabled) { background: var(--tse-bar-hover); color: inherit; }
/* Boxes with a value and a caret: the zoom, the text style, the font. */
.tse-dropdown { justify-content: flex-start; padding: 0 6px 0 8px; gap: 6px; }
.tse-dropdown-text { overflow: hidden; text-overflow: ellipsis; text-align: left; }
.tse-zoom { width: 66px; }
.tse-dropdown-styles, .tse-dropdown-turn-into { width: 112px; }
.tse-dropdown-font { width: 118px; }
.tse-dropdown-styles .tse-dropdown-text, .tse-dropdown-turn-into .tse-dropdown-text { flex: 1; }
.tse-dropdown-font .tse-dropdown-text { flex: 1; }
/* The font size: − [11] + */
.tse-size { display: inline-flex; align-items: center; gap: 1px; }
.tse-size-field {
  width: 38px;
  height: 26px;
  padding: 0 2px;
  border: 1px solid color-mix(in oklab, currentColor 55%, transparent);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  text-align: center;
  outline: none;
}
.tse-size-field:focus { border: 2px solid var(--tse-pressed-fg); }
.tse-size-field:disabled { opacity: 0.38; }
.tse-size-list { min-width: 64px; }
.tse-size-list .tse-menu-item { justify-content: center; }
.tse-swatch-dot { width: 18px; height: 3px; border-radius: 1px; margin-top: -1px; }
.tse-icon-stack { display: inline-flex; flex-direction: column; align-items: center; gap: 0; }
.tse-icon-stack svg { width: 16px; height: 16px; }
.tse-root[data-painting] .typstream-editor .typstream-page { cursor: copy; }

/* Menus and popovers */
.tse-popover {
  position: fixed;
  z-index: 60;
  min-width: 180px;
  max-height: min(420px, 70vh);
  overflow: auto;
  padding: 4px;
  border: 1px solid var(--tse-border);
  border-radius: calc(var(--tse-radius) - 2px);
  background: var(--tse-popover);
  color: var(--tse-popover-fg);
  box-shadow: 0 10px 38px -10px rgb(0 0 0 / 0.25), 0 10px 20px -15px rgb(0 0 0 / 0.15);
  animation: tse-in 120ms ease-out;
}
.tse-menu-label { padding: 6px 8px 4px; font-size: 12px; color: var(--tse-muted-fg); }
.tse-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: calc(var(--tse-radius) - 4px);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.tse-menu-item:hover, .tse-menu-item:focus, .tse-menu-item[data-highlighted] { background: var(--tse-accent); color: var(--tse-accent-fg); outline: none; }
.tse-menu-item svg { width: 16px; height: 16px; flex: none; opacity: 0.85; }
.tse-menu-item[data-active]::after { content: "✓"; margin-left: auto; font-size: 12px; }
.tse-menu-item small { display: block; color: var(--tse-muted-fg); font-size: 12px; }
.tse-menu-item .tse-item-icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 1px solid var(--tse-border); border-radius: 6px; background: var(--tse-bg); }
.tse-kbd { margin-left: auto; color: var(--tse-muted-fg); font-size: 11px; letter-spacing: 0.02em; }
.tse-search { width: 100%; height: 32px; margin-bottom: 4px; padding: 0 8px; border: 1px solid var(--tse-border); border-radius: calc(var(--tse-radius) - 4px); background: transparent; color: inherit; font: inherit; font-size: 13px; outline: none; }
.tse-search:focus { border-color: var(--tse-ring); }
/* A search field over a list: the list scrolls under it. */
.tse-searchable { display: flex; flex-direction: column; overflow: hidden; }
.tse-searchable .tse-search { flex: none; }
.tse-scroll { min-height: 0; overflow: auto; }
.tse-fonts { width: 240px; }
.tse-font-name { max-width: 9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tse-swatches { display: grid; grid-template-columns: repeat(10, 20px); gap: 4px; padding: 4px 6px 6px; }
.tse-swatch { width: 20px; height: 20px; padding: 0; border: 1px solid rgb(0 0 0 / 0.12); border-radius: 999px; cursor: pointer; }
.tse-swatch[data-active] { outline: 2px solid var(--tse-pressed-fg); outline-offset: 1px; }
.tse-swatch:focus { outline: 2px solid var(--tse-fg); outline-offset: 1px; }
.tse-swatch-none { position: relative; display: inline-block; flex: none; background: var(--tse-bg); }
.tse-swatch-none::after { content: ""; position: absolute; inset: 45% -2px auto; height: 1.5px; background: #dc2626; transform: rotate(-45deg); }
.tse-swatch-reset { margin-bottom: 2px; }

/* Find and replace */
.tse-find {
  position: fixed;
  z-index: 55;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--tse-border);
  border-radius: 8px;
  background: var(--tse-popover);
  color: var(--tse-popover-fg);
  box-shadow: 0 10px 38px -10px rgb(0 0 0 / 0.25), 0 10px 20px -15px rgb(0 0 0 / 0.15);
  animation: tse-in 120ms ease-out;
}
.tse-find-row { display: flex; align-items: center; gap: 2px; }
.tse-find-field {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--tse-border);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  outline: none;
}
.tse-find-field:focus { border-color: var(--tse-pressed-fg); }
.tse-find-count { flex: none; min-width: 56px; padding: 0 4px; color: var(--tse-muted-fg); font-size: 12px; text-align: right; font-variant-numeric: tabular-nums; }
.tse-find .tse-button svg { width: 16px; height: 16px; }
.tse-text-button { padding: 0 10px; border: 1px solid var(--tse-border); font-size: 13px; }
.typstream-editor-decoration.tse-find-match { background: rgb(251 188 4 / 0.38); }
.typstream-editor-decoration.tse-find-current { background: rgb(251 140 0 / 0.6); }

/* Zoom: past the editor's width the pages scroll sideways, centred while they fit. */
.tse-root[data-zoom] .typstream-paged { align-items: safe center; }
.tse-root[data-zoom]:not([data-zoom="fit"]) .typstream-page { max-width: none; }
.tse-root[data-zoom]:not([data-zoom="fit"]) .tse-pages { overflow-x: auto; }
.tse-root[data-zoom="fit"] .typstream-page { width: 100% !important; }
.tse-empty { padding: 10px 8px; color: var(--tse-muted-fg); font-size: 13px; }

/* Component panels */
.tse-panel {
  position: fixed;
  z-index: 40;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 260px;
  padding: 10px;
  border: 1px solid var(--tse-border);
  border-radius: var(--tse-radius);
  background: var(--tse-popover);
  box-shadow: 0 10px 38px -10px rgb(0 0 0 / 0.25), 0 10px 20px -15px rgb(0 0 0 / 0.15);
  animation: tse-in 120ms ease-out;
}
.tse-panel-title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; }
.tse-panel-title svg { width: 15px; height: 15px; }
.tse-panel-title .tse-button { margin-left: auto; }
.tse-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--tse-muted-fg); }
.tse-field input[type="text"], .tse-field input[type="number"], .tse-field select, .tse-field textarea {
  width: 100%;
  min-height: 30px;
  padding: 4px 8px;
  border: 1px solid var(--tse-border);
  border-radius: calc(var(--tse-radius) - 4px);
  background: transparent;
  color: var(--tse-fg);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.tse-field textarea { min-height: 54px; resize: vertical; font-family: ui-monospace, monospace; }
.tse-field input:focus, .tse-field select:focus, .tse-field textarea:focus { border-color: var(--tse-ring); }
/* A component's choices, yes/no and numbers, on its bar */
.tse-bar-field { display: inline-flex; align-items: center; gap: 6px; padding: 0 4px; font-size: 12px; color: var(--tse-muted-fg); white-space: nowrap; }
.tse-bar-field input[type="text"], .tse-bar-field select {
  height: 28px;
  padding: 2px 6px;
  border: 1px solid var(--tse-border);
  border-radius: calc(var(--tse-radius) - 4px);
  background: transparent;
  color: var(--tse-fg);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.tse-bar-field input[type="text"] { width: 4.5em; }
.tse-bar-field input:focus, .tse-bar-field select:focus { border-color: var(--tse-ring); }
.tse-bar-field input[aria-invalid] { border-color: #dc2626; }
.tse-segmented { display: inline-flex; gap: 1px; }
.tse-segmented .tse-button { min-width: 28px; justify-content: center; }
.tse-field-row { display: flex; align-items: center; gap: 8px; color: var(--tse-fg); font-size: 13px; }
.tse-field small { color: var(--tse-muted-fg); }
.tse-invalid, .tse-field small.tse-invalid { color: #b91c1c; }
.tse-field input[aria-invalid], .tse-field textarea[aria-invalid],
.tse-field input[aria-invalid]:focus, .tse-field textarea[aria-invalid]:focus { border-color: #dc2626; }
.tse-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.tse-actions .tse-button { border: 1px solid var(--tse-border); height: 28px; font-size: 12px; }
.tse-math-keys { display: flex; flex-wrap: wrap; gap: 4px; }
.tse-math-keys .tse-button { border: 1px solid var(--tse-border); height: 26px; min-width: 32px; font-size: 12px; font-family: ui-serif, serif; }

/* Table controls: + buttons at the edges of the caret's row and column */
.tse-edge {
  position: fixed;
  z-index: 35;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--tse-border);
  border-radius: 999px;
  background: var(--tse-popover);
  color: var(--tse-fg);
  box-shadow: 0 2px 6px rgb(0 0 0 / 0.12);
  cursor: pointer;
  opacity: 0.85;
  transition: opacity 120ms, transform 120ms;
}
.tse-edge:hover { opacity: 1; transform: scale(1.1); background: var(--tse-primary); color: var(--tse-primary-fg); }
.tse-edge svg { width: 12px; height: 12px; }
.tse-pages { min-width: 0; }
.tse-status { margin-top: 6px; color: var(--tse-muted-fg); font-size: 12px; }

@media (prefers-color-scheme: dark) {
  .tse-root:where(:not(.light *, [data-theme="light"] *)), .tse-layer:where(:not(.light *, [data-theme="light"] *)) {
${DARK}  }
}
:where(.dark, [data-theme="dark"]) :is(.tse-root, .tse-layer), :is(.tse-root, .tse-layer):where(.dark, [data-theme="dark"]) {
${DARK}}
.tse-uploading {
  position: fixed; z-index: 2; display: flex; align-items: center; justify-content: center;
  background: rgb(255 255 255 / 0.55); outline: 2px solid var(--tse-pressed-fg); outline-offset: -2px;
  border-radius: 2px; pointer-events: none; animation: tse-fade 0.15s ease-out;
}
@keyframes tse-fade { from { opacity: 0; } }
.tse-uploading span {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
  background: var(--tse-popover); color: var(--tse-popover-fg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.18);
  font-size: 12px; white-space: nowrap;
}
.tse-uploading b { font-weight: 500; }
.tse-uploading[data-small] span { padding: 4px; }
.tse-uploading[data-small] b { display: none; }
.tse-spinner {
  display: block; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid var(--tse-pressed); border-top-color: var(--tse-pressed-fg);
  animation: tse-spin 0.8s linear infinite;
}
@keyframes tse-spin { to { transform: rotate(360deg); } }
.tse-toast {
  position: fixed; z-index: 4; transform: translateX(-50%); display: flex; align-items: center; gap: 12px;
  max-width: min(480px, calc(100vw - 32px)); padding: 8px 8px 8px 14px; border-radius: var(--tse-radius);
  background: var(--tse-fg); color: var(--tse-bg); box-shadow: 0 4px 12px rgb(0 0 0 / 0.2); font-size: 13px;
  animation: tse-in 0.12s ease-out;
}
.tse-toast button {
  flex: none; padding: 4px 8px; border: 0; border-radius: calc(var(--tse-radius) - 4px); background: transparent;
  color: inherit; font: inherit; font-weight: 500; cursor: pointer;
}
.tse-toast button:hover { background: rgb(127 127 127 / 0.25); }
.tse-toast button:focus-visible { outline: 2px solid var(--tse-ring); }
.tse-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .tse-floating, .tse-bar, .tse-popover, .tse-panel, .tse-find, .tse-uploading, .tse-toast { animation: none; }
  .tse-spinner { animation-duration: 2.4s; }
}
@media print { .tse-fixed, .tse-floating, .tse-bar, .tse-panel, .tse-edge, .tse-popover, .tse-find, .tse-uploading, .tse-toast { display: none !important; } }
`;

const SHEET = Symbol.for("typstream.editor-react.css");

/** Adds the editor's CSS to the document once. */
export const ensureEditorStyles = (doc: Document): void => {
  const holder = doc as Document & { [SHEET]?: true };
  if (holder[SHEET]) return;
  holder[SHEET] = true;
  if ("adoptedStyleSheets" in doc && typeof CSSStyleSheet === "function" && "replaceSync" in CSSStyleSheet.prototype) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(EDITOR_CSS);
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  } else {
    const style = doc.createElement("style");
    style.textContent = EDITOR_CSS;
    doc.head.append(style);
  }
};
