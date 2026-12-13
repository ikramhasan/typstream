import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["__tests__/**/*.test.ts"] },
  resolve: {
    // The corpus's safe-HTML check from its source, as other packages' tests read the corpus.
    alias: [
      {
        find: /^@typstream\/corpus\/safe-html$/,
        replacement: new URL("../../corpus/src/safe-html.ts", import.meta.url).pathname,
      },
    ],
  },
});
