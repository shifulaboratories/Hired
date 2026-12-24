#!/usr/bin/env node
/**
 * Bundles the app's own resume rules for the browser: src/lib/free-tools.ts and
 * what it imports, into site/checks/.
 *
 * The free tools on hired.tools used to post to the app. There is no hosted app
 * any more, and a stranger's resume has no business leaving their machine to be
 * linted, so the same functions the editor runs now run on the page itself.
 *
 * The output IS committed, unlike the pages build-site.mjs writes. The Pages
 * workflow installs nothing, and this needs pdfjs and esbuild. Run it after
 * changing free-tools, resume-parse, resume-lint, posting-terms or pdf-text:
 *
 *   node tools/build-free-tools.mjs
 *
 * esbuild comes through npx at a pinned version rather than package.json, so
 * the app's lockfile and image don't carry a tool only this file uses. pdfjs is
 * split into its own chunk and loads only when somebody chooses a PDF.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "site", "checks");

rmSync(OUT, { recursive: true, force: true });
execFileSync(
  "npx",
  [
    "--yes", "esbuild@0.25.12", "checks=src/lib/free-tools.ts",
    "--bundle", "--splitting", "--format=esm", "--platform=browser", "--target=es2022",
    "--minify", "--legal-comments=eof", `--outdir=${OUT}`, "--chunk-names=[name]-[hash]",
  ],
  { cwd: ROOT, stdio: "inherit" },
);
for (const file of readdirSync(OUT)) {
  console.log(`  site/checks/${file}  ${Math.round(statSync(join(OUT, file)).size / 1024)} KB`);
}
