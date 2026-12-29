/**
 * Builds the page into the Python package, `src/aws_analyzer/server/static/dist/`, which is committed so a user's
 * `pip install` needs no Node. The server reads `manifest.json` to find the hashed files, and `sources.sha256` lets
 * tests/test_server.py tell when the build is older than `web/`. `base` is relative because the page is served under
 * /static/dist/ (and on SageMaker under the notebook's /proxy/<port>/ too), so a file the stylesheet names, such as
 * a font, is found beside the stylesheet rather than at the site's root.
 */

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { sourceHash } from "./sources.ts";

const WEB = fileURLToPath(new URL(".", import.meta.url));
const DIST = fileURLToPath(new URL("../src/aws_analyzer/server/static/dist/", import.meta.url));

/** Recharts is written for React: its imports of react and react-dom go to Preact's compatibility layer. */
const REACT_AS_PREACT = {
  "react-dom/test-utils": "preact/test-utils",
  "react-dom": "preact/compat",
  "react/jsx-runtime": "preact/jsx-runtime",
  react: "preact/compat",
};

/** Monaco in a file of its own, so the committed build holds its megabytes once, not anew with each change to web/. */
const MONACO = { name: "monaco", test: /node_modules[\\/]monaco-editor/ };

function writeSourceHash(): Plugin {
  return {
    name: "aws-analyzer-source-hash",
    apply: "build",
    closeBundle() {
      writeFileSync(`${DIST}sources.sha256`, `${sourceHash(WEB)}\n`);
    },
  };
}

export default defineConfig({
  root: WEB,
  base: "./",
  publicDir: false,
  oxc: { jsx: { runtime: "automatic", importSource: "preact" } },
  resolve: { alias: REACT_AS_PREACT },
  build: {
    outDir: DIST,
    emptyOutDir: true,
    manifest: "manifest.json",
    modulePreload: false,
    target: "es2022",
    assetsInlineLimit: 4096,
    rollupOptions: { input: "src/main.tsx", output: { codeSplitting: { groups: [MONACO] } } },
  },
  plugins: [tailwindcss(), writeSourceHash()],
});
