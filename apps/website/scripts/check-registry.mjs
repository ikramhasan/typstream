// Checks the editor's shadcn registry (#176) without building it (the `test` script):
//   - every item in registry.json has its files, and a docs page (content/docs/editor/components/) that installs it;
//   - every registry item another names by URL exists;
//   - every item names the minor of @typstream/editor-react whose hooks it imports (`@^0.2.0`): the package's, or the
//     next one where a changeset releases it (the registry goes live with the merge, npm with the release after);
//   - every icon the editor's own plugins and edu's and mindmap's components name is one icons.tsx draws (a name it
//     doesn't know draws a square).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { basicPlugins, fromTypstreamPlugin } from "@typstream/editor-core";
import { edu } from "@typstream/edu";
import { mindmap } from "@typstream/mindmap";

const site = fileURLToPath(new URL("..", import.meta.url));
const PRODUCTION = "https://typstream.vercel.app/r";
const errors = [];

const registry = JSON.parse(readFileSync(join(site, "registry.json"), "utf8"));
const names = new Set(registry.items.map((i) => i.name));
const pagesDir = join(site, "content/docs/editor/components");
const pages = readdirSync(pagesDir)
  .filter((f) => f.endsWith(".mdx"))
  .map((f) => readFileSync(join(pagesDir, f), "utf8"));

// The minor the items need: in 0.x a minor breaks, so `^0.<minor>.0` keeps an app on the hooks they were written for.
const [major, minor] = JSON.parse(readFileSync(join(site, "../../packages/editor-react/package.json"), "utf8"))
  .version.split(".")
  .map(Number);
const changesets = join(site, "../../.changeset");
const releasing = readdirSync(changesets).some(
  (f) => f.endsWith(".md") && /^"@typstream\/editor-react": minor$/m.test(readFileSync(join(changesets, f), "utf8")),
);
const wanted = `@typstream/editor-react@^${major}.${releasing ? minor + 1 : minor}.0`;

for (const item of registry.items) {
  for (const dep of item.dependencies ?? [])
    if (dep.startsWith("@typstream/editor-react") && dep !== wanted)
      errors.push(`${item.name}: depends on ${dep}, not ${wanted} (the minor its hooks are in)`);
  for (const f of item.files) if (!existsSync(join(site, f.path))) errors.push(`${item.name}: no ${f.path}`);
  if (!pages.some((p) => p.includes(`add ${PRODUCTION}/${item.name}.json`)))
    errors.push(`${item.name}: no page in content/docs/editor/components/ installs it`);
  for (const dep of item.registryDependencies ?? []) {
    if (!dep.startsWith("http")) continue;
    const name = dep.startsWith(`${PRODUCTION}/`) ? dep.slice(PRODUCTION.length + 1).replace(/\.json$/, "") : null;
    if (!name || !names.has(name)) errors.push(`${item.name}: depends on ${dep}, not one of this registry's items`);
  }
}

// The icons' names, as icons.tsx maps them.
const iconsFile = readFileSync(join(site, "components/typst-editor/icons.tsx"), "utf8");
const map = iconsFile.slice(iconsFile.indexOf("const ICONS"));
const drawn = new Set([...map.matchAll(/^\s+"?([a-z0-9-]+)"?:/gm)].map((m) => m[1]));
const icons = (items) => items.flatMap((i) => [...(i.icon ? [i.icon] : []), ...icons(i.items ?? [])]);
const plugins = [...basicPlugins, fromTypstreamPlugin(edu), fromTypstreamPlugin(mindmap)].filter((p) => p !== null);
const named = plugins.flatMap((p) => [
  ...icons(p.toolbar ?? []),
  ...icons(p.floating ?? []),
  ...(p.insert ?? []).flatMap((i) => (i.icon ? [i.icon] : [])),
  ...(p.components ?? []).flatMap((c) => (c.icon ? [c.icon] : [])),
  ...(p.switches ?? []).flatMap((s) => (s.icon ? [s.icon] : [])),
]);
// The pieces' own (`icon="…"`, `name="…"` on EditorIcon).
for (const f of readdirSync(join(site, "components/typst-editor")))
  for (const m of readFileSync(join(site, "components/typst-editor", f), "utf8").matchAll(
    /\bicon(?:=|: )"([a-z0-9-]+)"/g,
  ))
    named.push(m[1]);
if (named.length < 30) errors.push(`only ${named.length} icon names found: the check isn't reading the plugins`);
for (const n of new Set(named))
  if (!drawn.has(n)) errors.push(`icon "${n}" isn't in components/typst-editor/icons.tsx`);

if (errors.length) {
  for (const e of errors) console.error(e);
  console.error(`check-registry: ${errors.length} problem(s)`);
  process.exit(1);
}
console.log(`check-registry: ${registry.items.length} items, their pages and ${new Set(named).size} icons OK`);
