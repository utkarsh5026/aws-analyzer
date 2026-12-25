/**
 * Builds the site into ../agent_lab/site/, which is committed so running the lab needs no Node. `sources.sha256` beside
 * it is what the build was made from, so tests/test_site.py can tell when it's older than web/.
 */

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const WEB = fileURLToPath(new URL(".", import.meta.url));
const SITE = fileURLToPath(new URL("../agent_lab/site/", import.meta.url));
const SETTINGS = ["index.html", "package-lock.json", "vite.config.ts"];

/** The SHA-256 of every source file's path and bytes, in order; tests are left out. */
function sourceHash(): string {
  const names = readdirSync(`${WEB}src`, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.includes(".test."))
    .map((entry) => `${entry.parentPath}/${entry.name}`.slice(WEB.length).replaceAll("\\", "/"));
  const hash = createHash("sha256");
  for (const name of [...names, ...SETTINGS].sort()) hash.update(`${name}\n`).update(readFileSync(`${WEB}${name}`));
  return hash.digest("hex");
}

function writeSourceHash(): Plugin {
  return {
    name: "agent-lab-source-hash",
    apply: "build",
    closeBundle: () => writeFileSync(`${SITE}sources.sha256`, `${sourceHash()}\n`),
  };
}

export default defineConfig({
  root: WEB,
  base: "./",
  publicDir: false,
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  build: { outDir: SITE, emptyOutDir: true, modulePreload: false, target: "es2022" },
  plugins: [writeSourceHash()],
});
