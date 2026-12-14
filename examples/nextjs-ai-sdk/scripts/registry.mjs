// The example installs the editor from typstream's shadcn registry (#176), as an app does: the
// website's registry (apps/website/registry.json) built into a temporary directory and served on a
// local port, then `shadcn add` of its typst-editor item. What it installs is committed
// (components/typst-editor/), so `--check` (CI) builds the registry and fails where the installed
// files aren't what it serves.
//
//   node scripts/registry.mjs           install (again) from the local registry; needs the network for
//                                       shadcn's own components the example doesn't have yet
//   node scripts/registry.mjs --check   compare components/typst-editor/ with the registry's items

import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const site = resolve(app, "../../apps/website");
const check = process.argv.includes("--check");
const out = mkdtempSync(join(tmpdir(), "typstream-registry-"));

const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname).replace(/^\/r\//, "");
  try {
    if (name.includes("/") || name.includes("..")) throw new Error("not an item");
    const body = readFileSync(join(out, name));
    res.writeHead(200, { "content-type": "application/json" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
const base = `http://127.0.0.1:${port}/r`;

let failed = false;
try {
  execFileSync(process.execPath, [join(site, "scripts/registry.mjs"), "--out", out], {
    env: { ...process.env, REGISTRY_URL: base },
    stdio: check ? "pipe" : "inherit",
  });
  // typstream's packages are this workspace's (`workspace:*`): the version the items name may not be on npm yet.
  for (const file of readdirSync(out).filter((f) => f.endsWith(".json"))) {
    const path = join(out, file);
    const json = JSON.parse(readFileSync(path, "utf8"));
    for (const item of json.items ?? [json])
      if (item.dependencies)
        item.dependencies = item.dependencies.map((d) => d.replace(/^(@typstream\/[^@]+)@.*$/, "$1"));
    writeFileSync(path, JSON.stringify(json));
  }
  if (check) {
    // What `shadcn add` writes: each item's files, under the example's components/ (its aliases are the
    // website's, so the imports come out as they are in the registry).
    for (const file of readdirSync(out).filter((f) => f.endsWith(".json") && f !== "registry.json")) {
      const item = JSON.parse(readFileSync(join(out, file), "utf8"));
      for (const f of item.files ?? []) {
        const path = join(app, f.path);
        let installed = "";
        try {
          installed = readFileSync(path, "utf8");
        } catch {}
        if (installed !== f.content) {
          failed = true;
          console.error(`${f.path}: not what the registry's ${item.name} serves (run \`pnpm registry:sync\`)`);
        }
      }
    }
    // And nothing more: a file the registry no longer serves is left over.
    const served = new Set(
      readdirSync(out)
        .filter((f) => f.endsWith(".json") && f !== "registry.json")
        .flatMap((f) => (JSON.parse(readFileSync(join(out, f), "utf8")).files ?? []).map((x) => x.path)),
    );
    for (const f of readdirSync(join(app, "components/typst-editor")))
      if (!served.has(`components/typst-editor/${f}`)) {
        failed = true;
        console.error(`components/typst-editor/${f}: not one of the registry's files (run \`pnpm registry:sync\`)`);
      }
    if (!failed) console.log("components/typst-editor/ is what the registry serves");
  } else {
    // Ours written afresh; shadcn's own components the example already has are left as they are (the
    // CLI would write them again as shadcn serves them today).
    rmSync(join(app, "components/typst-editor"), { recursive: true, force: true });
    const ui = join(app, "components/ui");
    const kept = new Map(readdirSync(ui).map((f) => [f, readFileSync(join(ui, f))]));
    const cli = join(dirname(createRequire(join(app, "package.json")).resolve("shadcn")), "index.js");
    // Not synchronously: the registry's server is this process.
    const code = await new Promise((done) =>
      spawn(process.execPath, [cli, "add", "--yes", "--overwrite", `${base}/typst-editor.json`], {
        cwd: app,
        stdio: "inherit",
      }).on("exit", done),
    );
    failed = code !== 0;
    for (const [f, content] of kept) writeFileSync(join(ui, f), content);
    // The repository's format (Biome) on what is new.
    execFileSync("pnpm", ["exec", "biome", "format", "--write", "components/ui"], { cwd: app, stdio: "inherit" });
  }
} finally {
  server.close();
  rmSync(out, { recursive: true, force: true });
}
process.exitCode = failed ? 1 : 0;
