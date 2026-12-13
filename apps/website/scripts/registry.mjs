// Builds the editor's shadcn registry (#176): `shadcn build` writes public/r/<item>.json from
// registry.json and components/typst-editor/. Items name each other by URL; registry.json names
// production's, and REGISTRY_URL (else SITE_URL's /r, else a Vercel preview's own) puts another base in the built
// files, so a PR preview or a local server (examples/nextjs-ai-sdk's `registry:sync`) installs its own pieces.
//
//   node scripts/registry.mjs [--out <dir>]

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const site = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCTION = "https://typstream.vercel.app/r";
const arg = process.argv.indexOf("--out");
const out = resolve(site, arg > 0 ? process.argv[arg + 1] : "public/r");
// The site's address: REGISTRY_URL, else SITE_URL's /r (production's), else the deployment's own (a Vercel preview's
// VERCEL_URL), else production's.
const origin = process.env.SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");
const base = (process.env.REGISTRY_URL || (origin ? `${origin.replace(/\/$/, "")}/r` : PRODUCTION)).replace(/\/$/, "");

// The CLI's file: its package exports no package.json, but its main entry is in dist/.
const cli = join(dirname(createRequire(join(site, "package.json")).resolve("shadcn")), "index.js");
// Afresh: an item gone from registry.json goes from the built files too.
rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [cli, "build", "registry.json", "--output", out], { cwd: site, stdio: "inherit" });

// Only where items name each other: their files keep production's address (a comment saying where to update from).
const rebase = (deps) =>
  deps?.map((d) => (d.startsWith(`${PRODUCTION}/`) ? `${base}/${d.slice(PRODUCTION.length + 1)}` : d));
if (base !== PRODUCTION)
  for (const file of readdirSync(out).filter((f) => f.endsWith(".json"))) {
    const path = join(out, file);
    const json = JSON.parse(readFileSync(path, "utf8"));
    for (const item of json.items ?? [json])
      if (item.registryDependencies) item.registryDependencies = rebase(item.registryDependencies);
    writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`);
  }
console.log(`registry: ${readdirSync(out).length} files in ${out}, items at ${base}`);
