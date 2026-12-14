import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// The editor this example installs from typstream's shadcn registry (components/typst-editor/, #176),
// tested as an app has it: with React Testing Library in Chromium, Firefox and WebKit (BROWSERS=chromium
// runs one), its Tailwind CSS (app/globals.css, through postcss.config.mjs), compiling in the real engine
// worker. `pnpm test:browser`; `pnpm test` is the production build's smoke test.

const pkg = (path: string) => new URL(`../../packages/${path}`, import.meta.url).pathname;

const alias = {
  "@/": new URL("./", import.meta.url).pathname,
  // Test against the source of the packages, not their builds.
  "@typstream/core": pkg("core/src/index.ts"),
  "@typstream/heal": pkg("heal/src/index.ts"),
  // Before the package's own: an alias is a prefix.
  "@typstream/engine/prefetch": pkg("engine/src/prefetch.ts"),
  "@typstream/engine": pkg("engine/src/index.ts"),
  "@typstream/docx/clipboard": pkg("docx/src/clipboard.ts"),
  "@typstream/docx": pkg("docx/src/index.ts"),
  "@typstream/dom": pkg("dom/src/index.ts"),
  "@typstream/react": pkg("react/src/index.ts"),
  "@typstream/syntax": pkg("syntax/src/index.ts"),
  "@typstream/editor-core": pkg("editor-core/src/index.ts"),
  "@typstream/editor-react": pkg("editor-react/src/index.ts"),
  "@typstream/edu": pkg("edu/src/index.ts"),
  "@typstream/mindmap": pkg("mindmap/src/index.ts"),
  "@typstream/html-compat": pkg("html-compat/src/index.ts"),
};

export default defineConfig({
  resolve: { alias },
  test: {
    include: ["__tests__/browser/**/*.test.tsx"],
    fileParallelism: false,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: (process.env.BROWSERS ?? "chromium,firefox,webkit")
        .split(",")
        .map((browser) => ({ browser: browser as "chromium" | "firefox" | "webkit" })),
      screenshotFailures: false,
      viewport: { width: 1200, height: 900 },
    },
  },
});
