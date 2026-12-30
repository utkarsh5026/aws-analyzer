---
name: web
description: The roadmap for aws-analyzer in a browser tab (`aws-analyzer serve`, src/aws_analyzer/server/) - from the served reports that exist today to a JavaScript-first app organised around the things in an account (search one service at a time, tabs, resource pages, per-service attention, dark mode), with live data, interactive tables and charts and the agent streaming its answers. Holds the vision, the rules the web layer keeps, the phases with what "done" means for each, the open decisions, the list of JavaScript ideas and the progress table. Use for "/web status", "/web phase 3", or before changing anything in src/aws_analyzer/server/.
argument-hint: "<status | phase N | ideas>"
---

# The web app: aws-analyzer in a browser tab

Request: `$ARGUMENTS`. `status` means: read the progress table, check it against the tree (`ls
src/aws_analyzer/server/ src/aws_analyzer/server/static/`) and the open pull requests, and say what's done and what's
next. `phase N` means: do that phase, following its section below (one pull request per bullet group unless it says
otherwise). `ideas` means: pick from "Things JavaScript can do here" with the user.

Read CLAUDE.md first, its "The web page (`server/`)" section above all. Everything there still holds; this plan relaxes
none of it except where it says so.

What to build after these phases, and why (watching several things at once, a Home that says what happened since you
left, fixes you can apply), is proposed in `ROADMAP.md` at the repo root.

## Why

In a notebook everything has to fit in a cell. A report is HTML with no JavaScript (Jupyter strips scripts from a saved
notebook), so sorting, filters and zoom are CSS tricks. A window is ipywidgets: every row is about six widgets, every
click goes through the kernel, and the window is boxed inside a cell. A browser tab served by our own process has none
of these limits. It gets a whole screen, runs any JavaScript we ship, and talks to the server directly.

**The direction the user set: JavaScript-first. Use JavaScript as much as it helps.** Anything the browser can do
better than the kernel goes to the browser: drawing, sorting, filtering, searching, laying out graphs, animating,
reading files, keeping history. Python keeps what only it can do: AWS calls through the analyzers, and the pure
analysis that turns AWS data into findings with actions. When a change could go either way, pick the one that puts
more in the browser.

**The web app replaces the notebook UI (the user's direction, November 2026).** The goal is to move entirely to the
browser: the reports in cells, the ipywidgets explorer windows and the chat windows will go, once the web app does
what they do. The core stays as a library (helpers, models, analysis, analyzers, `ReportData`), usable from any
Python as it is today, and so do the agent's toolkits. Until the web app covers a service, its notebook front end
keeps working, but it's frozen: new features go to the web, the notebook gets fixes only, and nothing new may be
designed around a notebook's limits (no-JavaScript HTML, CSS-only interactivity, calls in prose for a user to copy into
a cell). When something in the notebook layer stops the web app from showing data the way JavaScript can, remove that
obstacle in the shared code rather than work around it (see "What blocks a JavaScript-first page" below).

```
            ┌──────── core (per service): helpers · models · analysis · analyzer ────────┐
            └──────▲─────────────────────▲─────────────────────▲───────────────▲─────────┘
                   │                     │                     │               │
          View → HTML in a cell   explorer (ipywidgets)   agent toolkit   server/ → JSON + events
                                                                                 │
                                                                     browser: TypeScript app
```

## The design: things first, not commands (decided with the user, November 2026)

The first page was a notebook in a tab: pick a command, fill a form, read the cell's report. The user set a different
direction, worked out on a design canvas (the "aws-analyzer web: prototype UI ideas" artifact): the content stays the
same, but the site is organised around the things in an account (a function, a bucket, a queue), not around the
commands that read them. What was decided, in order of how much it shapes the code:

- **Search is the home page, one service at a time.** A big search box with a service picker inside it ("Lambda ▾"),
  and a "Search in" row of services under it. Only the service picked is read: its names come from
  `GET /api/resources/<service>` (the cheap listing calls the analyzers already make: ListFunctions, ListBuckets,
  ListTables, ...), kept by the server for `NAMES_KEPT` and by the page for the session. Services already read carry a
  green dot and search instantly; matches in them show under the results as "from memory · no new reads". Services
  not read yet are buttons, so reading one is a deliberate click. Pasting an `s3://` path, an ARN or a console link
  picks the service by itself. **Nothing reads every service at once**: no global feed, no global search (the user's
  rule, for speed and cost).
- **Tabs.** What you open stays open as a tab across the top, kept as a code editor keeps them (Home pinned on the
  left, ✕ on the rest), in the browser (localStorage) so they come back on reload. Navigating inside a tab replaces
  it; opening from Home, "↗ New tab", a command in the side list or a report's next step adds one, beside its
  service's other tabs behind a chip (a click folds the group), or switches to the tab already showing it. A tab
  shows its command running (spinner and bar), and a dot when it finished or failed while you were elsewhere, with a
  notice and "N ready" in the bar (`tabActivity.ts`, pure side `lib/tabStatus.ts`). A right-click closes it, the
  others, those to its right, its service's or the finished ones; "N tabs" lists them all by service. Past
  `MOST_TABS` (20) a tab you've looked at makes room, never one running or waiting.
- **Picking a result: a quick look, then a tab.** A click (or ↑ ↓) shows a preview beside the results from what the
  search already read; Enter or Open opens it in a tab.
- **No page in between.** A service whose list says it all opens on that list, with no menu beside it (`isWholeService`
  in `ui/pages.ts`: Lambda, knowledge bases, OpenSearch, API Gateway, VPC, S3, ...): click Lambda, see the functions, click one, explore it.
- **Needs attention is per service.** Each other service's page opens with "Needs attention in <service>", checked when the
  service is opened ("only Lambda was read", ↻ Check again). Home shows only "Checked so far": the services already
  opened and their counts, and says the others haven't been read.
- **Resource pages.** A thing's page leads with the verdict and a few cards, then the notebook commands as tabs
  (Overview, Errors, Logs, Performance, Code, Settings, Cost for a function; Last run, Runs, Failures, Definition for a
  workflow). Details (a run, an execution, an API call) open in a side panel beside the list, ‹ › stepping through
  them, with "Open as page". Every name that's another resource links to it ("Wired to": the API, queue, table and
  dead-letter queue around a function). A failure across services reads as one story: the workflow's failed step
  shows the Lambda run behind it in place.
- **Ctrl K** jumps to anything already read (no AWS calls), to actions ("Follow orders-etl live") and to the notebook
  commands. Tab moves it to another service.
- **The map** (the account as boxes and moving arrows, red where it breaks) is a later, separate view, once most
  services have pages.
- **The look:** white paper and near-black ink (`styles/base.css`), and colour only where it says something: a
  problem, health, a service's icon. A page is words and ruled lines first, boxes second, one box deep. No coloured
  stripe down an edge (a picked row is filled with `--accent-soft`), no tinted wash behind a verdict, no pill round a
  status (its word is in its colour), no capitals or letter-spacing on a label, no resting shadow, no grid of equal
  cards for a few numbers (a ruled row, or `blocks/Shared.tsx`'s `Cards`, a list of facts). Corners are round and come from the
  theme (`--radius-*` in `styles/index.css`), rounder the bigger the box. **Things line up**: controls that share a row
  are one height (36px beside a time picker, set once in `styles/index.css`) on one centre line, and a page's panels,
  rules and tables share their left and right edges; measure it, a 2px slip doesn't show in a small picture. Tabular numbers, numbers
  right-aligned in tables; every identifier, code and
  command in Cascadia Code (`--mono`, ligatures off), code to copy always in colour, never a bare `<pre>`: a
  snippet of its own is `ui/CodeCard.tsx` (AWS's mark over an AWS CLI command), one inside another box
  `ui/Coloured.tsx`'s `<CodeText>`, a shell command coloured by the pure `lib/shell.ts`; a visible focus ring; short hover transitions, none under reduced motion. **Dark mode**: a green-black page
  (`#111816`), never pure black, with light ink as its accent; a Light / Dark / Auto switch in the
  top bar's Appearance menu (`ui/Appearance.tsx`, a palette button), Auto (the system's) by default, kept in
  localStorage. **Colour schemes**: a tile per scheme in the same menu, a tiny app window in its colours (`lib/scheme.ts`, `styles/schemes.css`, `<html data-scheme>`, kept as `aa-scheme`) swaps the page's colour variables
  for Graphite, Deep teal, Indigo night, Mono, Moss or Nordic steel, each with its dark half; White is the default, which the guide
  site shares, and Terracotta is cream paper. So a sentence on the page never names the accent by a colour ("orange running"): it shows
  a mark of it.
  The reports' own colours stay the notebook's.
- **The notebook stays one click away:** every page has "Copy as cell", and the command pages (the form and the
  cell's report) stay reachable from each service's page and Ctrl K.

## What blocks a JavaScript-first page

Found by reading the code against the direction above. Each is a place where the data a page needs exists only in a
notebook shape. Fix them in the shared code, keeping the notebook working until its service is moved.

| # | Blocker | Status |
|---|---|---|
| 1 | **Report content trapped in HTML.** Of 66 block kinds, only 15 (the shared ones and `_kit`'s charts) had a JSON drawing; the 51 services' own (`_Causes`, `_Fates`, `_Wiring`, `_LogRuns`, `_FlowGraph`, `_HopMap`, `_Waterfall`, `_Graph`, ...) reached the page only as HTML. | Fixed at the seam: every block without a JSON drawing now also sends `data`, its fields as plain JSON (`blockjson._block_fields`: dataclasses by field, bytes as base64, sets sorted). Checked on all 468 reports `snapshot.py run` draws. A page component per block can now be written without touching Python. Bedrock (both services) sends no HTML at all now (#322): JSON drawings for `_Answer` (its markdown as `_markdown_tree`'s nodes, citations placed by the same parser), `_Passage`, `_Link`, `_Steps`, `_Chunks`, `_Json`, `_Code` (coloured tokens, `_python_tokens` / `_json_tokens` / `_shell_tokens`), `_Turn` and `_Results` (one `exchange` shape), and table cells with a `"cell-json"` drawing (`{text, link}`); drawn by `web/src/blocks/Bedrock.tsx` and `Markdown.tsx`; `tests/test_bedrock_blocks_json.py` fails on any Bedrock report that sends HTML. |
| 2 | **Actions are Python in prose.** A finding's next step, a note's hint and `_Next` were strings of Python for the user to copy into a cell; the page re-parsed them with a regex. | Fixed: findings and notes carry `actions`, `_Next` items an `action`: `{call, command, args, kwargs}` (read with `ast.literal_eval`, nothing run; `ui.` dropped) or `{call, cli: true}` for an AWS CLI command. |
| 3 | **Tables hold formatted text.** Cells are `'2.1 GB'`, `'3d ago'`; sorting only worked through the notebook's CSS. | Fixed for sorting: tables carry `sort_values` (bytes, dollars, seconds, dates) and `sort_kinds`. Still open: raw values per column come only from `ReportData`, which 5 of 12 services have (lambda, s3, dynamodb, stepfunctions, apigateway). The others need a `<service>/analysis/datasets.py`. |
| 4 | **The explorers' reads are private.** What makes a window fast (Lambda's list in three steps, `_log_runs`, `_run_around`, `overview_numbers`, Live's `activity()` per function; each explorer's `focus`) lives in analyzer methods with a leading underscore or in ipywidgets mixins. The server can only run public View commands. | Started with Lambda: the Logs tab reads `GET /api/lambda_functions/runs` (`server/runs.py`) over the public `log_runs()`, and a function's page, its errors and source lines are served as data (`server/lambda_pages.py`) from `describe()`, `errors()` and `code(file=)` with pure analysis (`cause_cases`, `chart_columns`, ...), dataclasses as JSON. The three-step function list is public too (`overview_extras()`, was `_all_extras`) and served by `server/lambda_list.py`. Still open: Live's `activity()` per function, and later services' lists. Done for S3's browser too: `S3Navigator.page()` / `starting_with()` / `resolve()`, served by `server/s3_browse.py`; and for the knowledge base explorer's Files tab: `server/kb_pages.py` over the public `file_inventory()`, `document_chunks()`, `metadata_file()`, `document_status()` and `probe_file()`. |
| 5 | **The server runs Views, not the core.** `ReportRunner` swaps a View's `_show` to catch reports; a resource page wants the analyzer's data. | Started: `server/runs.py` and `server/lambda_pages.py` call the analyzer directly (`ReportRunner.core`). The report tabs of a thing's page still run View commands, which is fine while their reports are blocks; Lambda's tabs move to the page endpoints as their components come. S3's browser does too: `S3Browser` and `S3Files` on `ReportRunner.core('s3')`. |
| 6 | **Notebook words in reports.** `next(1)`, `ui.data()`, `help()`, the "🐼 As data" fold, "⚙ Ran with", `_window_text`'s rewrites. | Mostly fixed: the page draws reports from blocks, its calls as actions (a click runs or copies), and leaves out `NOTEBOOK_ONLY` (the data fold, Ran with) and `_Next`'s hint. Still open: `help()` and `ui.` in a few services' own HTML blocks, which go as those blocks get components. |
| 7 | **The chats are ipywidgets.** The agent's and `bedrock_chat`'s windows, with no token streaming. | Mostly fixed: `bedrock_chat`'s conversation and settings are a page, its answers streamed (`server/kb_chat.py`), and the agent's chat is a page (`server/agent_chat.py`, `ui/agent/`), its steps streamed. Open: `bedrock_chat`'s Test and Runs tabs, the agent's answers token by token, and its MCP, memory and chats panels. |
| 8 | **CSS-only interactivity** (`report.rules`, `--a<j>` sort variables, `:has()` filters, radio-button zoom). | Goes away by itself as components replace HTML blocks; nothing new may rely on it. |

When the web app covers a service (its resource pages and what its explorer window does), its explorer window, the
notebook-only View blocks and their tests can be removed, in a pull request of their own, with the user's go-ahead.

## Rules the web layer keeps

These come on top of CLAUDE.md's product goal and hard constraints, which still apply to every page.

- **Read-only, like the notebook.** No endpoint runs a View's `_CHANGES` command, and no endpoint calls a write
  operation, with three exceptions the user asked for: running a Lambda function with the user's events, once per
  call asked for (`invoke_calls.py`), starting a
  Step Functions execution (`sfn_start.py`), and, only
  under `serve --allow-uploads`, uploading files to S3 and copying them there (`s3_uploads.py`, `s3_copies.py`). Another
  write needs the user's say-so first, a page that shows exactly what will happen, a check that you, and the role
  that does the work, have every permission before it starts (`_kit/preflight.py`, `ui/JobCheck.tsx`), and a POST of its own.
- **AWS data is untrusted.** A name, tag, log line or knowledge-base passage can hold HTML or script. Insert it with
  `textContent` or the framework's escaping, never `innerHTML`. The one exception is the server-rendered HTML of the
  blocks with no component yet (and charts), which the Views escape, inserted only by `web/src/blocks/Html.tsx`. It
  goes away block by block in Phase 5. A block's `data` (blocker 1) is AWS
  data too: draw it with components, never as HTML.
- **The page talks only to its own server.** The CSP stays `script-src 'self'` and `connect-src 'self'`: no CDN, no
  `eval`, no inline scripts. Every library is vendored into the package (pinned, with its license in
  `server/static/THIRD_PARTY.md`). Add `'wasm-unsafe-eval'` only in the phase that ships WebAssembly, and say so in the
  pull request.
- **Every API call carries the token** (`X-AWS-Analyzer-Token`). There's no CORS, and the cookie stays HttpOnly and
  SameSite=Strict. A new transport (Server-Sent Events, WebSocket) checks the token too: a query parameter for an
  EventSource, the first message for a WebSocket.
- **Python's import rules don't move.** Analyzers stay boto3 + stdlib at import time. Only `server/` imports fastapi,
  starlette, uvicorn and pydantic (`SERVER_TOP_LEVEL` in `rules.py`), and `server/__init__.py` imports none of them.
  Nothing the browser needs leaks into the core: the core returns dataclasses, and the server turns them into JSON.
- **Users never need Node.** The built JavaScript ships inside the wheel. Node is only for contributors and CI (see
  Phase 2).
- **A size budget.** The first page load stays under about 300 KB gzipped. Heavy libraries (charts, graph layout,
  DuckDB-WASM, PDF.js, an editor) load with a dynamic `import()` when the page that needs them opens.
- **Line icons, not emojis.** Buttons, tabs, links and group titles carry Lucide icons (`lucide-preact`, through
  `ui/Icon.tsx`), or react-icons for one Lucide hasn't got (the code editor's frame is all codicons, `react-icons/vsc`); never an emoji or a symbol character standing in for an
  icon. AWS services keep their architecture icons.
- **It works for everyone.** Keyboard first (every action reachable without a mouse), visible focus, ARIA roles on
  custom widgets, `prefers-reduced-motion` honoured, light and dark from `prefers-color-scheme`.
- **Desktop only, for now (the user's call, December 2026).** The page is used on a laptop or desktop screen beside
  a notebook, so mobile and phone layouts are not a priority: don't design for narrow screens, add phone breakpoints,
  touch-only gestures or "folded on a phone" behaviour, or test at phone widths. What's already there can stay; just
  don't spend work on it, and don't let it hold back a desktop layout.
- **Tested like the rest.** API endpoints with Starlette's `TestClient` on moto. Pure TypeScript with Vitest. Pages
  with Playwright on demo.py's data, in CI. A test checks the committed build is fresh.
- **Documented like the rest.** The pages in `docs/app/` grow with each phase. A rebuilt window gets a section on its
  service's page or a page of its own, with screenshots from a `web_shots.py` (light and dark, from demo data, like `shots.py`). README and CHANGELOG
  follow the usual rules.

### TypeScript style

The Python code style in CLAUDE.md translates directly:
- full-word names, functions as verbs, booleans as questions;
- small functions, early returns, no nesting past three levels;
- no magic numbers (named constants);
- no explanatory comments: a doc comment on each exported function, and names for the rest;
- `strict` TypeScript with no `any`; a type for data with named parts, not a loose object.

One module per concern: `api/` (the client and the event streams), `blocks/` (a renderer per report block),
`windows/<service>/`, `ui/` (shared widgets). Formatting and linting with Biome, checked in CI.

### Styling: Tailwind (decided with the user, December 2026)

The page is styled with Tailwind v4's utilities, written in the components; there is no hand-written stylesheet of
parts any more. Only the page in `web/` uses Tailwind: the notebook's reports and windows are CSS that Python writes,
with no build, and the guide site is MkDocs Material's.

How it's set up (`web/src/styles/index.css`, through `@tailwindcss/vite`):
- **Prefixed `tw:`** (`tw:flex`, `tw:hover:border-accent`). The reports the server draws share the page and use short
  class names (`.chip`, `.hd`, `.tb`, `.fi`), and Tailwind makes a rule for any word in `web/src` that looks like a
  class, so unprefixed utilities would land on them.
- **No Preflight.** Its reset would restyle the reports, which rely on the browser's margins, lists and headings. A
  control styled with utilities says `tw:[font:inherit]` itself where it wants its surroundings' font.
- **Layers, weakest first:** `theme, base, components, utilities`. `base.css` (layer base) is what the whole page
  shares: the colour variables, light and dark, the body's type, the animations utilities name (`aa-notice-in`, ...),
  CodeMirror's `.tok-*` colours (spans the editor makes, which no component can put a class on) and the brand mark's
  and fold markers' values (`--brand-mark`, `--char-*`: Tailwind's scanner skips a `url()` with a path and non-ASCII
  characters in a class). `schemes.css` (layer base) swaps the variables per scheme. `<kbd>` is in the utilities layer,
  after the utilities, as it came after the rules it beat. `reports.css` stays unlayered: it's the page's few rules
  for the server's report HTML (the chat answer's `.kbc`), whose own stylesheet is unlayered too.
- **Only the page's colours.** `@theme inline` drops Tailwind's palette and maps `--color-*` to the page's variables
  (`tw:text-muted`, `tw:bg-paper-2`, `tw:border-line-2`, `tw:text-accent-deep`, `tw:bg-bad-soft`, ...), so schemes
  and the dark theme swap them and nothing reaches for a colour outside the guides' look; `font-sans` and
  `font-mono` are `--sans` / `--mono`. A colour a component needs that isn't there goes in `base.css`'s `:root` (and
  `schemes.css`) first, then in `@theme`.
- **`dark:`** is `<html data-theme="dark">` (`@custom-variant`), which `state.ts` sets from the switch or the system.
  Most components need none: the colours are variables already.

Where the classes live:
- **A part's `aa-` name stays first in its class list**, as the hook the Playwright tests (`tests/test_web_page.py`),
  scripts (`querySelector`, `closest`) and other parts' variants (`tw:[.aa-tp_&]:...`) find it by; state names
  (`aa-on`, `aa-open`, `aa-bad`, `aa-tone-warn`) stay plain names that variants read (`tw:[&.aa-on]:bg-ink`).
- **A part drawn in three or more files** is a constant in `ui/look.ts` (`GHOST`, `CHIP`, `QUIET`, `STATUS`, ...):
  `class={GHOST}`, `` class={`${GHOST} aa-fl-again`} ``. A long class list used in one file is a constant at the top
  of that file, named after its part (`const NOTICE = [...].join(" ")`); a short one used once is written inline.
- **Write every class name out in full**, in the source as it will be in the page. Tailwind finds classes by reading
  the files, so `` `${prefix}:flex` `` makes no rule, and a class that runs straight into `${` (`tw:text-ok${x}`)
  isn't found either: leave a space. Whole names may be joined (`` `${TAG} tw:bg-paper-2` ``).

Writing utilities that win where they should:
- **Tailwind sorts utilities, it doesn't keep their order in the attribute.** Two utilities for one property in the
  same state on one element (`tw:text-[.7rem] tw:text-[.72rem]`) don't override each other by order: pick one. Named
  shorthands sort before named longhands (`tw:border tw:border-l-3`, `tw:p-2 tw:pt-1` work as written), but an arbitrary
  property sorts after every named one (`tw:[font:inherit] tw:text-[.8rem]` keeps `inherit`): split it into longhands
  (`tw:font-mono tw:text-[.8rem] tw:leading-[normal] tw:font-normal`). `leading-normal` is 1.5, not CSS's `normal`.
  To check an order, ask Tailwind: `__unstable__loadDesignSystem(...).getClassOrder([...])` (`@tailwindcss/node`).
- **Variants are drawn after plain utilities**, whatever their specificity is. When a rule on a parent
  (`tw:[&>*+*]:mt-3.5`) and an element's own utility (`tw:mt-[18px]`) are equally specific, the parent's wins; make the
  one that should win more specific, by the smallest step: `tw:[&:is(html_*)]:mt-[18px]` adds (0,0,1).
  `[&]:` moves a plain utility after the plain ones without changing its specificity. A rule meant to lose to anything
  is `tw:[:where(&)]:...`.
- **Context and state as variants:** a rule that depends on a parent is `tw:in-[.aa-field-region]:flex` or
  `tw:[.aa-tp_&]:...`; ARIA state is `tw:aria-expanded:border-accent`, or `tw:in-aria-expanded:rotate-180` on a child;
  children the component doesn't draw are `tw:[&_code]:font-mono`; a side's border style is
  `tw:[border-left-style:dashed]` (`tw:border-dashed` sets all four sides, and an unset side then shows a 3px border).

How the port was checked (December 2026): every route the page tests open and about forty states opened by a click
(pickers, menus, the finder, a run's log, a cause, picks, previews, the editor), light and dark, had each element's
computed styles compared with the hand-written stylesheet's, element by element, until only differences no one can see
were left (`rounded-full` is `calc(infinity * 1px)` instead of 999px, a zero-width border's style), plus timing noise.
Do the same for a large restyle: dump `getComputedStyle` per element on the old and new build and diff them.

## Phases

Each phase lists what to build and what "done" means. One pull request per bullet group. Update the progress table in
the same pull request.

### Phase 0: proven on real SageMaker (needs the user)

Nobody had opened the page on real SageMaker before Phase 1 shipped, since this container can't reach it. What's
known:
- **The link:** opens on the user's notebook instance (after #298). Studio's (`links.STUDIO_APP_PATHS`) is untried.
- **The check is built:** `server/ping.py`, with `static/ping.js` and `ping.css`. `GET /ping` is a page that opens
  three connections and copies its results as text, holding no token. Each connection sends a line a second for ten
  seconds:
  - `/api/ping-stream` as an EventSource;
  - the same stream as a `fetch`;
  - `/api/ping-socket` as a WebSocket, which also answers the page's messages, to check the way back.

  The stream takes the token as a query parameter or the header. The socket takes it as its first message. On
  SageMaker the terminal prints the page's link.
- **Found locally, with jupyter-server-proxy 4.6.1:** it streams a response only when the request's `Accept` header is
  exactly `text/event-stream` (its `handlers.py`). Anything else, a plain `fetch` included, arrives all at once when
  the response ends. An EventSource sends that header by itself, so Phase 3's fetch-based streams must send it too.
  WebSockets pass both ways, but the proxy drops the close code (the page sees 1005), so a job's end must be a message,
  not a close code. Chrome's `connect-src 'self'` lets the same-origin WebSocket through.
- **uvicorn needs a WebSocket library:** `websockets` comes only through langgraph-sdk and langsmith. Phase 3 should
  depend on it directly. The page names the library the server has, so a missing one isn't blamed on the proxy.

- **Found on a real notebook instance (ap-south-1, 2026-12-03, Edge 158, uvicorn 0.55.0, websockets 17.4):**
  Server-Sent Events are **held back**: the EventSource and the streamed fetch (`Accept: text/event-stream`) both got
  all ten lines at once at 9.1 s, when the stream ended. The **WebSocket streamed**: a line a second (1.4 s to
  10.4 s), pongs in about 62 ms, close code 1005 as found locally. So on a notebook instance nothing streams over SSE:
  jobs (a report's progress, Bedrock chat's text) and the live streams go over a WebSocket (`/api/jobs/<id>/socket`,
  `/api/live/<service>/<feed>/socket`; `followSocket` in `api/events.ts`), jobs falling back to Server-Sent Events and
  live streams to a JSON long poll (`.../poll?after=`) when a socket can't open.

Still to do: the user opens `/ping` in a Studio JupyterLab space and sends the results.

Done when: both machine kinds report results, and the push transport for Phase 3 is chosen from what worked
(WebSocket if both work, since it carries cancel messages back too). Then remove `ping.py`, its static files, its tests
and the terminal's line.

### Phase 1: served reports (done, #296)

`aws-analyzer serve`, the FastAPI app, the token and CSP, the SageMaker link, and a plain ES-module page:
- services and commands from the Views;
- a form per command, plus a call box;
- the server-rendered report HTML;
- ▶ Run on next steps;
- Ctrl K to find a command;
- hash routes, so back, forward, reload and bookmarks work.

### Phase 2: the frontend foundation

- **Toolchain:** TypeScript + Vite + Preact, with `@preact/signals` for state. Preact is React's model in about 4 KB,
  so the bundle budget stays easy. Sources in `web/` at the repo root. `vite build` writes
  `src/aws_analyzer/server/static/dist/` (hashed files plus a manifest), which **is committed**, so the wheel ships it
  and users need no Node. `make web` builds it. `tests/test_server.py` fails when `dist/` doesn't match a fresh build
  (compare the manifest's content hashes), the way `test_tours.py` checks `tours.js`. CI's Node job runs
  `npm ci && npm run build && npm test && npx biome check`.
- **Port the Phase 1 page** to that app with no visible change: router, sidebar, forms, call box, finder, report view.
  Delete `static/app.js` and `app.css` when it's done.
- **Playwright in CI:** a pytest fixture starting the server on demo data (the scratch `serve_demo.py` pattern: seed in
  moto, pass `views=`, run uvicorn on a free port), and page tests for what Phase 1 does.

Done when: the page looks and works as before, built from TypeScript, with page tests in CI.

How the first two are built (one pull request, since a toolchain alone builds nothing to test):
- `web/`: `src/main.tsx` mounts `ui/App` on `#app`. `api/` holds the client and the server's shapes, `lib/` the pure
  logic Vitest tests (`route`, `call`, `find`), `ui/` the components, and `state.ts` the signals (`catalog`, `hash`,
  `finderOpen`) and the reports already run. The stylesheet moved unchanged to `src/styles/app.css`.
- No Babel: Vite's own JSX transform (`oxc.jsx.importSource: "preact"`), so no `@preact/preset-vite`. `web/.npmrc`
  sets `legacy-peer-deps`, since npm 10 crashes on Vitest's optional peers.
- The server reads `dist/manifest.json` (`server/assets.py`'s `page_assets`) and writes the tags into `index.html`'s
  `__ASSETS__`; with no build, the page says to run `make web`.
- Freshness without Node: `web/sources.ts` writes `dist/sources.sha256`, a hash of `web/src` (tests left out) and the
  build's settings, and `tests/test_server.py` hashes the same files the same way. CI's "Web page" job runs
  `npm ci`, `npm run check` (tsc, Biome, Vitest), `npm run build`, then fails when `dist/` differs from the commit.
  The build is byte-identical after a fresh `npm ci`.
- Playwright in CI: `tests/test_web_page.py`, 16 tests on demo.py's S3 and Lambda data (the `served` fixture: moto,
  `views=`, uvicorn in a thread on a free port; the `page` fixture fails a test on a script error or a CSP refusal).
  They skip without Playwright's Chromium and fail without it under `AWS_ANALYZER_PAGE_TESTS=required` (CI's Page
  tests job). Putting the Ctrl K race back makes `test_typing_straight_after_ctrl_k_keeps_every_letter` fail.
- Checked by hand against the Phase 1 page on demo data: 12 of 18 views (light and dark) pixel-identical, the rest
  differing only where the demo's Lambda report says "49m ago" against "51m ago"; the same scripted clicks give the
  same transcript. Two things moved: Ctrl K then typing at once kept every letter (the reset and focus had to be a
  layout effect), and a literal typed in a box keeps its commas in the call box (`['a', 'b']`, which Phase 1 showed
  as `['a' 'b']`).

### Phase 3: data, jobs and live updates (done)

- **Reports as data:**
  - `GET /api/data/<service>/<command>?...` returns the report's `ReportData` as JSON for the services with
    `_DataCommands` (Lambda, API Gateway, Step Functions, S3, ...). Each column carries its meaning, kind (`ms`,
    `share`, `time`, ...), `bar=` and `tones=`.
  - Add `ReportData.to_json()` in `_kit/datasets.py`, pure.
  - Services without it keep the HTML path until they get one.
- **Blocks as JSON:**
  - Add a third drawing to the block registry: `@_draws(_Table, "json")` beside `"html"` and `"text"`.
  - `POST /api/run` returns `blocks: [...]`, each block's JSON, and keeps `html` for any block without a JSON drawing,
    so a page always shows everything.
  - This is the seam Phase 5's pages render through.
- **Jobs instead of one long request:**
  - `POST /api/jobs` starts a command on a worker and returns its ID.
  - The transport Phase 0 picked streams `progress` (from the View's `_progress` ticks: count, total, rate), `report`
    (each `_show`), `note` and `done`.
  - `DELETE /api/jobs/<id>` cancels it (a `threading.Event` the analyzers' long scans check).
  - The page shows a progress bar with the time left, keeps working while jobs run, and lists running jobs.
  - The per-service lock becomes per-View: a second View for a second concurrent job.
- **Live endpoints:** an event stream per live thing the core already reads in a loop:
  - Lambda `activity()` and new log lines (`_filter()` from where it stopped);
  - SQS queue depth (`read_queue`);
  - the SageMaker machine (CPU, memory, GPU from `/proc` and `nvidia-smi`).
  Each read runs on the server's own schedule, at most one per stream however many tabs listen, and stops when no
  one listens.

Done when: a long S3 summary shows a real progress bar and can be cancelled, and a page can subscribe to Lambda
activity and get pushed updates.

How reports as data are built (the first bullet group):
- `ReportData.to_json()` and each part's own (`DataTable`, `DataColumn`, `DataChart`), pure in `_kit/datasets.py`:
  cards as `{label, value, tone}`, findings as `{level, message}`, a column's `tones` as a dict, its kind in words as
  `unit`; `json_value` makes each cell plain JSON (times ISO UTC with `Z`, a naive time read as UTC, NaN null).
- `ReportRunner.data(key, command, boxes)` and `data_call(key, call)` take the same input as `run` / `run_call`,
  call the View's `_read_quietly` under the service's lock, and give a `DataReport` (call, form texts, `data`,
  seconds). `NoData` carries the words of the note a report was instead (its `_Hint`), or says the service's View has
  no `_DataCommands` (`gives_data`, also the catalog's `data` per service).
- `GET /api/data/<service>/<command>?<name>=<text>` and `GET /api/data/<service>?call=...`, with the token: 400 for
  `CantRun`, 422 for `NoData`. The page doesn't use it yet; Phase 5's grid will.

How the rest was built (blocks, jobs and live, one pull request):
- **Blocks as JSON:** `_kit/blockjson.py` registers `@_draws(kind, "json")` for the shared blocks (title, cards, note,
  text, findings, verdict, next, table, tabs) and the charts (meter, split, bars, treemap, dots, as their fields); a
  block without one is `{"kind": "html", "block": ..., "html": ...}`, its HTML without the stylesheet.
  `_report_json` gives `box_class` (root and theme), `badge`, `rules` (what its HTML blocks added) and `blocks`.
  `Report.reports` (in `POST /api/run`'s answer and a job's `report` events) is one per report the command showed;
  `GET /api/style/<service>` is the CSS (`_look_css`: the stylesheet and the theme's rules, without `<style>`).
- **Jobs:** `server/jobs.py`'s `JobBoard` runs each `Job` on a worker thread; its events are numbered from 1 and kept
  (`progress`, `report`, `note`, `done`), so a stream opened late or again (`Last-Event-ID`, `?after=`) gets what it
  missed. While a job runs, its View's `_show` sends each report as it's shown and `_progress` is `job_progress`,
  whose tick sends the count (at most every `PROGRESS_EVERY`) and raises `JobStopped` (a BaseException, like
  KeyboardInterrupt, so `@_friendly_errors` lets it through and S3's threaded scans cancel) once Stop was pressed.
  `ReportRunner` keeps a service's Views as lanes (`_Lane`): a command takes the first free one, a new one beside
  the main one on the same analyzer (`_view_beside`) when all are busy, up to `VIEWS_PER_SERVICE`.
- **Transport:** Server-Sent Events (`server/streams.py`), chosen before Phase 0's results from what it found
  locally: jupyter-server-proxy streams `text/event-stream` (which an EventSource sends), an EventSource reconnects by
  itself with `Last-Event-ID`, WebSockets lose their close codes through the proxy, and Stop is a plain DELETE, so
  nothing has to travel back on the stream. Every stream ends with a message (`done`), and takes `?token=`.
- **Live:** `server/feeds.py`'s `FEEDS` (Lambda `activity` and `lines`, messaging `queue`, sagemaker_env `machine`)
  each make a reader on the runner's analyzer (`ReportRunner.core`); `server/live.py`'s `LiveHub` reads a stream
  once however many pages follow it (a task on the server's loop, each read in `asyncio.to_thread`), gives a newcomer
  the newest sample at once, stops after its last follower, and a page's stream ends after `LIVE_MINUTES`.
- **The page:** `web/src/jobs.ts` follows every job it started or found running (`followServerJobs`, before the
  catalog is drawn, so a reloaded command page picks its job up rather than run it again; matched by `isSameRoute`);
  `useRuns` runs commands as jobs and draws the reports as they come, `Result.tsx` the progress line
  (`lib/progress.ts`) and ■ Stop, `Bar.tsx` the *N running* list; `api/events.ts` follows a stream; Lambda's
  function list has `LiveActivity` (`lib/live.ts`). The page still inserts the reports' HTML: drawing `reports` with
  components is Phase 5's.
- Tests: `tests/test_server_jobs.py` (blocks, jobs with a held command, Stop, a second View, the hub, the feeds on
  demo.py's Lambda) and three page tests in `test_web_page.py` (`held_summary`).

### Phase 4: the frame and search (the design above)

- **The frame, tabs, theme and search home** (one pull request): `GET /api/resources/<service>` (`server/resources.py`:
  a lister per service on its View's analyzer, each `Resource` naming the command and arguments that open it, cached
  for `NAMES_KEPT`), the catalog's `searchable` per service; on the page the tab bar (`lib/tabs.ts`), the theme switch
  (`lib/theme.ts`), the search home with its service picker, from-memory matches and not-read services
  (`lib/search.ts`), and Ctrl K over names already read. Until resource pages exist, a result opens its service's
  main report for it (`function_info`, `bucket_info`, `table_info`, ...) as a command page in a tab.
- **The quick look** (done): a preview beside the results (`ui/QuickLook.tsx`) from the index entry's `facts` (what the
  listing call already returned: a function's runtime, handler, memory, last change; a bucket's region) and what the
  service's check found about it (`lib/attention.ts`'s `concernsAbout`), with Open, ↗ New tab and Copy as cell. It reads
  nothing: a service not checked yet says so and links to its page.
- **Per-service attention** (done): `GET /api/attention/<service>` (`server/attention.py`: `CHECKS`, the overview each
  service is checked with; `concerns_of` reads the report's own blocks, `_Findings`, a "Warnings" `_Table`, Lambda's
  `_Todo`, S3's `_Fixes`, into `Concern`s worst first, each naming its `Target`s and the command that opens each; kept
  for `ATTENTION_KEPT`, with the report it came from, so "See the whole report" doesn't run it again) and
  `GET /api/attention` (the checks kept, nothing read). Each service page leads with "Needs attention in <service>"
  (`ui/Attention.tsx`), checked when it opens, ↻ Check again; Home's "Checked so far" lists the services checked and
  says the rest haven't been.

Done when: the home page is search, everything opens in tabs that survive a reload, and no page reads a service the
user didn't pick.

### Phase 5: resource pages, service by service

One service per pull request, each page built from Phase 3's blocks as JSON and data, drawn by Preact components
(the components list below), in light and dark. S3's browser came first, at the user's ask (folders, then previews
in the browser); then Lambda (the list with attention, a function's page with its
tabs, the run side panel, "Wired to"), then Step Functions (the path a run took, where the time went, the Lambda run
behind a failed step), Messaging, API Gateway, DynamoDB, Athena, OpenSearch,
Bedrock and SageMaker. Each keeps what its notebook explorer window does (its tabs, its findings, its `focus`) and
adds what a page can: virtualised logs, brushing a chart to set the time range, live updates once the transport is
chosen.

The components, built as the pages need them:
1. `_Title`, `_Cards`, `_Note`, `_Findings`, `_Verdict`, `_Next` (done): findings and next steps become actions (open, copy
   as cell). Also `_Text`, `_Tabs` and a first `_Table` (sort by `sort_values`, tones, keys, prose cells, "Show all").
2. `_Table` as a data grid: virtualised rows, sort, filter and group by any column, sticky header, copy as CSV or
   Markdown, a cell that names a resource links to its page.
3. Charts (`_Bars`, `_Split`, `_Meter`, `_Dots`, `_Treemap`, Lambda's run charts, the error chart) in **Recharts**
   (the user's decision, November 2026, after a spike; see "Charts" below), lazy-loaded; tooltips, brushing a range,
   PNG / SVG export. The agent's Vega-Lite charts already arrive as SVG drawn by its sandbox, so the page needs no Vega.
4. `_JsonTree`, code (vendored highlighting), `_Graph` / `_FlowGraph` / `_HopMap` laid out with **ELK.js**, pan and
   zoom.
5. The rest (`_Passage`, `_Answer`, `_Chunks`, `_Pages`, `_Flow`, `_Media`, ...).

Done when: every service has its pages, and `POST /api/run` can drop `html` (the command pages draw blocks too).

**Lambda's function page (decided with the user, November 2026).** Worked out on a design canvas ("aws-analyzer web:
Lambda function page prototypes": Overview, Errors, Performance, Where the events went), and approved. The page is an
instrument, not a document: the server sends facts and judgements (findings, verdicts, cause states, fates, advice,
all from Python, which the agent and the notebook share), and the browser does the looking (filter, group, zoom, link,
compare) without asking again. What it holds:
- **The frame:** the name, pills for runtime, memory, timeout, architecture and the version deployed; the verdict in
  one sentence; five cards with a sparkline each; one time range for the whole page, in the hash; the tabs (Overview,
  Errors, Logs, Performance, Code, Settings, Cost); details open in a side panel beside the list, ‹ › stepping
  through them.
- **Overview:** findings as cards with buttons (open the cause, copy the command); **Wired to** as boxes (what calls
  it, the function, where results and failures go), the link that breaks in red with why (`connection_limits`), each
  box a link to its page; calls a day with the deploys marked.
- **Errors:** one chart of calls and failed calls an hour, a lane per cause with a dot per line logged
  (`ErrorGroup.times`) and the deploys as rules (published versions, `last_modified`); dragging across it narrows
  the cause list and its counts in the browser. The causes as a triage list (state pill, count, versions), the one
  picked in the side panel: what it means and what to do (`cause_advice`), the failing line in its file
  (`failing_frame` and the source lines around it), the runs that hit it as tabs, each run's lines, and Copy / Open in
  Logs / ✦ Ask.
- **Where the failed events went:** each source's failed events as one bar of what happened to them (`event_fates`:
  done on a retry, lost, at risk in a dead-letter queue, with the caller), what it means and the fix beside it; and
  **What changed**, causes since a deploy against before (new, more, gone) and the function's own changes between
  versions.
- **Performance:** every run as a dot by start and run time under the timeout and the API's limit, coloured by cold
  start or version, brushable, a histogram and the memory meter beside it; a **memory what-if** slider that works out
  in the browser, from the runs read and `LAMBDA_PRICES`, the biggest run, the typical run and the cost a month
  (labelled an estimate), with the `update-function-configuration` command to copy.

The endpoints it reads (`server/lambda_pages.py`, routes in `app.py`; imported on first use, so the server still
loads no analyzer alone), beside #314's `GET /api/lambda_functions/runs` for the Logs tab and a run's lines:
`GET /api/lambda_functions/functions/<name>` (`FunctionPage`: settings without `Function.raw` or the package link,
runtime status, wiring, limits, CloudWatch's numbers, the monthly cost by part, findings worst first, each as
`_finding_json`'s parts; `?days=`), `.../errors` (`ErrorsPage`: `cause_cases`, pure in `analysis/causes.py` and
shared with the notebook's cards, each cause with its times, versions, runs, state, advice as parts, frame and log
search; `chart_columns` with the lanes in the causes' order; the verdict; the newest lines; fates and the findings that
aren't a cause's own; published versions; `?since=&until=`) and `.../source?file=&line=&around=` (`SourcePage`: lines
of the package around one, from `code(file=)`, which keeps the package). Each takes `?region=`; 404 for a function or
file that isn't there (or a secrets file), 400 for what can't be read as asked, 502 for any other AWS refusal, in
words (`_page_answer`).

#314 built the page's frame (`@function`, report tabs through `useRuns`, Logs with runs and a run panel). #315 drew
the **Errors tab** from `.../errors` (`ui/ErrorsTab.tsx`, pure side `lib/errors.ts`, reads through `ui/useRead.ts`,
kept by address for the session): the verdict, `charts/ErrorsChart.tsx` (Recharts: calls and failed calls on their own
axes, the deploys from `deployMarks` as `ReferenceLine`s, the dragged range as a `ReferenceArea`), a lane per cause
under it in HTML, the causes as a triage list (counts in the dragged range, `causeRows`), the picked one in a panel
(advice as `Prose`, the failing line from `.../source`, its runs through the Logs tab's read and `RunsTab`'s
`RunLines`), the fates and the other findings (`Findings`). The window (`since=`, `ERROR_WINDOWS`) is in the address;
an old `errors` address opens this tab (`lib/pages.ts`'s `lambdaPlaceOfCommand`). The list page came next (`ui/lambda/FunctionList.tsx`, `lib/functionList.ts`), then the Overview
(`ui/lambda/OverviewTab.tsx`, `lib/overview.ts`: the wiring and the cards' tones now pure in `analysis/wiring.py` and
`analysis/health.py`, shared with function_info()). Then Performance and Cost (`ui/lambda/PerformanceTab.tsx`, `CostTab.tsx`, `charts/RunsChart.tsx`, `lib/performance.ts`; the what-if starts from CloudWatch's Compute line so both tabs agree). Then Code (`server/lambda_code.py`: the package's files with their kinds from the shared `analysis/source.py`'s `file_kinds`, one file's text, `.../code/search` and `.../code/symbol` over `search_code()` / `find_symbol()`; `ui/lambda/CodeTab.tsx`, pure side `lib/codeTree.ts`; since then each file in a read-only CodeMirror 6, `code/editor.ts`, lazy-loaded with each language's support, the lines `.../code/marks` names marked (each AWS call, and the findings' lines from the shared `analysis/codemap/marks.py`), and a full-window editor, `ui/lambda/CodeEditor.tsx`: tabs, a file beside, an outline from `code/outline.ts`, Go to with Ctrl P, pure side `lib/codeEditor.ts`). Next: comparing windows, a diff between versions (`diff()`), or another service's pages. Still the user's:
whether comparing windows and live errors are Lambda's Phase 5 or Phase 7's.

**Charts (decided with the user after a spike, November 2026): Recharts.** Measured lazily loaded, gzipped: Recharts
123 KB (with the Redux Toolkit, react-redux, immer and d3 pieces it bundles), Vega-Lite with its interpreter 283 KB,
uPlot 23 KB; the first load grew 4.7 KB with the Errors tab. Recharts evaluates nothing, so the CSP stays as it is
(Vega compiles expressions with `new Function`). How a chart is built here, from what the spike and the Errors tab
found:
- The page is Preact: `vite.config.ts` aliases `react` / `react-dom` / `react/jsx-runtime` to `preact/compat`
  (`REACT_AS_PREACT`), and `tsconfig.json`'s `paths` do the same for the types. `preact/compat` types React's
  `ReactNode` as one Preact child, so a chart with several children wraps them in one fragment (Biome calls it useless;
  it isn't).
- A chart lives in `web/src/charts/`, imported with `import()` from the tab that draws it (`useChart` in
  `ErrorsTab.tsx`), never statically, so Recharts stays out of the first load.
- Colours come from CSS classes on the SVG (`.aa-chart-calls path { fill: var(--line-2) }`), never `fill=` props, so
  light and dark follow the theme switch; a class goes on the shape (`rect`, `path`) the rule styles.
- HTML that lines up with a chart's columns (the cause lanes) uses `charts/layout.ts`: the chart's margins and axis
  widths are fixed, and the HTML pads by `plotInset()` and splits the rest into equal columns, as a category axis does.
- Recharts keeps the event handlers it was given before a drag began, so a drag's ends live in refs and its state
  only draws the shaded range (`useDrag` in `ErrorsChart.tsx`).
- The chart box is `user-select: none`, or a drag selects the axis text.
- Licences: every package the chart chunk bundles is in `server/static/THIRD_PARTY.md` (list them from a sourcemap
  build, not just `package.json`'s dependencies).

How the first components are built (the pull request before Lambda's pages):
- `web/src/blocks/`: `Report.tsx` draws a `ReportBlocks` (a component per kind, `NOTEBOOK_ONLY` left out, everything
  else through `Html.tsx`'s `HtmlBlock`, in a box with the report's `box_class` so the service's stylesheet,
  `useServiceStyle`, reaches it); `Shared.tsx` the shared blocks; `Table.tsx` with its pure side in `table.ts`
  (`nextSort`, `sortedRows`, `splitPath`, tested with Vitest); `actions.tsx` (`ActionsContext`: the commands offered
  and what running one does; `Prose`, `CallChip`, `CopyButton`). `ui/Result.tsx` draws `report.reports` with them.
- The server sends what the page would otherwise re-parse: `_prose_parts` in `_kit/blockjson.py` (text, money and
  calls with their `action`), a note's `lead` / `body`, a finding's `headline` / `points` (`render._finding_parts`, the
  same split the notebook's panel makes), `sub_parts`, `headline_parts`, `detail_parts`, `why_parts`, `title_parts`, a
  table's `prose` cells, and a chart's `html` until the page draws charts.
- Long reports in parts (the user's direction: a long report shouldn't need a long scroll; the page is wide, so use
  the width): `sections.ts`'s pure `reportLayout` keeps the answer (title, verdict, cards, early notes) on top and
  makes a part of each block that names itself (a table's or text's title, `label`, the findings), and `Parts.tsx`
  shows one part at a time with the list of them on the right (the page's own sidebar is on the left; the user's
  call) (warnings counted, ↑ ↓, *Next part*, the next steps under the
  part, *Show as one page* kept in localStorage). A report under `FEWEST_SECTIONS` parts is drawn as it is. The
  command form folds into its call under a report. Resource pages (Lambda's next) should lay out the same way.
- Lambda's function page (#314): `#/lambda_functions/@function/<name>?tab=...` (`lib/route.ts`'s
  `pageRoute`; `@` marks a thing's page, since no command starts with it), `ui/FunctionPage.tsx` with
  `lib/pages.ts`'s tabs. A report tab runs its command through `useRuns(service, command, target)`, the command's own
  address as the key, so the tab and the command's page share one report. Logs is the page's own: `ui/RunsTab.tsx`
  on `GET /api/lambda_functions/runs` (`server/runs.py`), with chips, a search kept in the address and the open run's
  lines beside the list. Report actions now reach the page as `Action`s, and `pageForAction` sends a call about this
  function to its tab (`logs(name, request_id=)` opens that run). Search results, the quick look, attention's targets
  and Lambda's live list open the page (`openRoute`). Home now keeps an Enter pressed before the names arrive.
- Found on the way: a job's stream could say `done` before the report the job added as it ended (`_job_events` read
  whether it had ended after its events), so a command page now and then showed no report. Fixed, with a test.

### Phase 6: the agent and the chats in the browser

- The agent's chat as a page:
  - **Answers streamed token by token.** LangChain's `astream_events` over a WebSocket. On Bedrock that means
    `ConverseStream`, a generation call like `Converse`, so it carries the `# read-only:` marker for `rules.py`.
  - Each tool step drawn live as it runs, the plan's checklist ticking, citations that scroll to the tool result they
    cite, and charts drawn from their Vega-Lite specs (as SVG from the sandbox, or in Recharts).
- **✦ Ask** in every window page: the same drawer, fed the page's `focus`, with buttons that navigate the page.
  Done: the Ask drawer (`ui/agent/AskDrawer.tsx`) beside every service's things, runs and lists, its focus read from the address (`lib/askFocus.ts`, sent as a question's `focus`,
  checked by `agent_chat.py`'s `page_focus`; `/api/agent/focus` gives the questions worth asking), links about the
  page's thing opening its tab in place (`ui/agent/opening.ts`'s `OpenLink`). It opens with what the page says
  (`useSays`), a row can be pointed at (`askable`, `ui/agent/AskPointer.tsx`), and a citation lights the row it's
  about. Next: rows to point at inside more tabs (a cause, a chunk), and toolkits for the services the agent can't read.
- The 🔌 MCP, 🧠 memory and 🗂 chats panels as pages. The model is done: a menu in the question box
  (`ui/agent/ModelMenu.tsx`), where a click switches.
- `bedrock_chat` as a page: the conversation streaming, the settings form from `request_schema()`, the Test tab's
  runs filling a grid live, and sweeps as a heatmap.

Done when: everything `AgentView().chat()` and `chat()` do works in the tab, with streaming.

How `bedrock_chat`'s conversation is built (the first pull request, #317):
- `server/kb_chat.py`'s `KbChats` keeps each conversation (`Conversation`) on a BedrockChatView of its own beside the
  main one (`ReportRunner.view_beside`: the same analyzer, so its caches are shared), its answers and Bedrock session on
  that View as in a notebook; one question at a time per conversation (409 otherwise), forgotten after `CHAT_HOURS`.
- A question is a job on the runner's board, so the page follows it with the jobs' stream and stops it with their
  DELETE: `_TextSender` is the analyzer's `on_text` (RetrieveAndGenerateStream), sending the answer so far as `text`
  events at most every `TEXT_EVERY` and raising `JobStopped` once Stop was pressed; then `turn` (`turn_json`: the
  numbers under the answer and `turn_blocks` as a report: the answer, findings and `bedrock_chat`'s `_Sources`, the
  passages as a `sources` block that `Bedrock.tsx`'s `SourcesView` draws as a line each, opening to the whole passage,
  never a table: #327).
- Settings are `{key: text}` from the page, converted and checked by `normalize_settings` (`settings_of`) before the
  job starts, so a bad one is a 400 that says every problem at once; the page keeps them in localStorage
  (`aa-kb-chat-settings`), the conversation's ID, knowledge base and model as `aa-kb-chat`, and the chats to pick up
  again as `aa-kb-chats`.
- The page was redesigned as a chat: the answer as prose whose citations and source cards open the whole passages in a
  panel beside it (`SidePanel.tsx`), laid out while it streams (a `text` event carries
  `_markdown_tree` blocks), a question box that grows and can be typed in meanwhile, Try again on a question that
  failed, and a start screen with first questions.
- Then the page's side panels went: the settings, what comes back and both pickers are in the question box (`Popup.tsx`),
  and the outline, downloads and earlier chats are History's (`History.tsx`), so only the sources open beside the chat.
- The question box also picks the files a question looks in (`FilePicker.tsx`, `GET /api/bedrock_chat/files`, a question's
  `files`), kept with the conversation's place, as the notebook window's Files field does. Its Data source field has no
  counterpart yet.
- A passage opens its S3 file in the same panel (`SourceDocument.tsx`): the S3 browser's `PagePreview`, a PDF at the
  passage's page in the browser's own viewer, the kinds the page draws itself with the passage marked
  (`lib/locate.ts`, `markPassage.ts`). Next: the passage marked on the PDF's page too, which needs pdf.js in place of
  the browser's viewer.

### Phase 7: a workspace, not just pages

Tabs come in Phase 4; this phase adds the rest:
- **Split panes:** two pages side by side (yesterday's errors next to today's), "Open beside".
- **Pins and dashboards:** pin a report or chart; the dashboard re-runs them on open or on a timer, kept in
  IndexedDB, never on the server.
- **History:** every report kept in IndexedDB, searchable, with a diff between two runs of the same call.
- **Notifications** (asked for once): a Live watch that sees a new error cause or a filling queue while the tab is in
  the background.
- **Export:** a single-file HTML snapshot of a page, CSV and XLSX from a grid, the notebook cell that reproduces it.
- **The map** of the account (the design above), and a region switcher in the top bar.
- **Keyboard everywhere:** `j` / `k` through rows, `/` to search, `?` for the list.

### Phase 8: from a notebook cell too

`aws_analyzer.serve()`: the same app on a thread with its own event loop inside the kernel (a kernel already runs
one, so `uvicorn.run` can't be called there). It shares the notebook's Views, caches and agent conversation, prints
the link and shows it as an `IFrame` in the cell. Stopping the kernel stops it. Same token, same rules.

## Things JavaScript can do here

A list to pick from when planning a phase, or when the user asks for ideas. Each item names the library it would
vendor. Prefer small, dependency-free libraries, and check each against the size budget and the CSP.

- **Grids:** virtualised tables with sort, filter, group and pivot over a whole `ReportData` table in the browser
  (TanStack Table + TanStack Virtual, or a small grid of our own).
- **SQL in the tab:** DuckDB-WASM over a report's tables and S3 previews ("group the runs by cold start and memory").
  Needs `'wasm-unsafe-eval'`.
- **Charts:** Recharts (decided; see Phase 5's "Charts"), uPlot if a high-rate live series (Live tabs, the machine
  dashboard) ever needs more than SVG can draw.
- **Graphs:** ELK.js layout for Step Functions, messaging and how-it-works graphs, with pan and zoom (d3-zoom), a
  minimap and animated execution replay.
- **Code and text:** Lezer highlighting (S3's code samples, chosen over Shiki for size: CodeMirror's own parsers, a language loaded only when shown, and pieces drawn as JSX, no HTML), CodeMirror 6 (the Lambda Code tab's read-only editor, decided with the user from three prototypes, December 2026: 95 KB gzipped, lazy-loaded), Monaco (the full-window code editor only, asked for by the user, December 2026: 0.9 MB gzipped with none of its languages, imported when the editor opens; Lezer still colours the files) and for the call box and Athena SQL (autocomplete from the catalog
  and the command's parameters), and a diff viewer for `diff()` between Lambda versions.
- **Files:** PDF.js, hyparquet / apache-arrow for Parquet and Arrow, and papaparse for CSV
  previews.
- **Live:** streams with auto-reconnect, a pause button, and a "new lines since you looked" marker. Animations on
  the messaging map and the Live tabs, off under reduced motion.
- **Command palette:** fuzzy search over commands, recent reports, resources seen in any report (functions, buckets,
  tables) and actions ("open orders-etl's logs").
- **Local memory:** IndexedDB for report history, pins and layouts; `localStorage` for small preferences (theme,
  pane widths).
- **Sharing:** a copyable link to any view (the hash already does this), single-file HTML snapshots, and copy as a
  notebook cell.
- **Workers:** Web Workers for heavy client work (sorting 100k rows, parsing a large log page, DuckDB) so the page
  never stutters.

## Open decisions (ask the user)

| Decision | Recommendation | Why it's the user's |
|---|---|---|
| Framework | Preact + signals + TypeScript + Vite | It shapes every later phase |
| Ship the build | Commit `server/static/dist/`, with a freshness test | The alternative, a hatch build hook running Node at release, keeps the repo smaller but makes releases need Node |
| Push transport | Server-Sent Events, built in Phase 3 (see its notes); a notebook instance's proxy holds SSE back and passes WebSockets, so jobs, chat and the live streams go over a WebSocket (`/api/jobs/<id>/socket`, `/api/live/<service>/<feed>/socket`), jobs falling back to SSE and live streams to a JSON long poll (`.../poll?after=`) | Depends on real SageMaker |
| `invoke()` on the web | Leave it in the notebook | The only write; a deliberate product choice |
| S3 uploads and copies | Decided and built, December 2026: opt-in with `--allow-uploads`, no move, no delete, a taken name never replaced unless picked. Since then every permission is checked before one starts, as it is for Invoke, Start, Sync now and a signed test call. Open: files on the notebook's own disk as a source | It writes to the account |
| Bundle budget | 300 KB gzipped first load | Trades start-up speed against features on the first page |
| Chart library | Decided: Recharts, lazy-loaded (123 KB gz; Vega-Lite measured 283 KB) | Settled with the user after a spike, November 2026 |
| CSS | Decided and done: Tailwind v4, prefixed `tw:`, no Preflight, the whole page ported | The user's call, December 2026 |

## Progress

Update this table in every pull request that moves the web app on. Status is one of: done, in review, in progress,
not started, needs the user.

| Phase | Status | PR | Notes |
|---|---|---|---|
| 0: proven on real SageMaker | needs the user | | notebook instance: SSE held back until the stream ends, WebSocket streams (live streams poll meanwhile); waiting for Studio's results |
| 1: served reports | done | #296, #298 | `aws-analyzer serve`, FastAPI, token + CSP, plain ES-module page |
| 2: frontend foundation | done | #301 | `web/` (Preact, TypeScript), committed `dist/`, CI's Web page job, and Playwright page tests in CI's Page tests job |
| 3: data, jobs, live | done | #306, #310 | reports as data (`/api/data`), blocks as JSON (`/api/run`'s `reports`, `/api/style`), jobs with progress and Stop (`/api/jobs`, Server-Sent Events), live streams (`/api/live`: Lambda activity and lines, an SQS queue, the SageMaker machine); the page runs commands as jobs and shows Lambda's Running now |
| 4: the frame and search | done | #307, #309 | Home redesigned (the service picker inside the search box, a tile per service with its read state, the typed words highlighted, Checked so far and every command under the results); tabs (each with a hover card, `ui/TabTip.tsx`), theme, search one service at a time (`/api/resources`), the quick look (`facts`), per-service attention (`/api/attention`) and Home's "Checked so far" |
| blockers 1-3 | done | | every block's fields as `data`, calls as `actions`, tables' `sort_values` / `sort_kinds` (see "What blocks a JavaScript-first page") |
| 5: resource pages | in progress | #312, #313, #314, #315, #320, #321, #323, #324, #325 | the command pages draw reports from blocks (shared blocks, tables, tabs; calls run or copy), long ones in parts under tabs; a command is one bar (a switcher to the service's other commands, the main parameters, Run, the call behind `</>`, options folded under a report) and the side a rail of service icons beside the commands by plain title (`server/titles.py`); Lambda's function page (`@function`: report tabs, Logs with runs and a run panel, calls opening tabs; Logs' Live follows `/api/live/lambda_functions/lines`, whose samples now carry the runs their lines belong to, `run_json`, merged by key in the page, `lib/runs.ts`'s `mergeRuns`, only while the window runs up to now; a run's log in `ui/lambda/RunLog.tsx`, pure side `lib/logLines.ts`: each line's `level`, `body`, `fields`, REPORT `numbers` and `failing` frame from `server/runs.py`, the lines around a failed run's error first, opened in place under its run's row); S3 done, all of it on one page with no menu beside it: Analytics, the browser's second view (`server/s3_space.py`, `ui/s3/analytics/`, `lib/s3Analytics.ts`), holds what the menu had; at the user's ask, first in one pull request (#313): the browser (`#/s3/browse`, `ui/pages.ts`, `ui/s3/`) with folders a page at a time over `/api/s3/folder`, search, sort, type chips and Lucide icons in the page, a virtualised list; previews drawn in the page from `/api/s3/object` (ranges; CSV, JSON Lines, gzip, Parquet by hyparquet, JSON, text, pictures, video, PDFs), previews with Copy and Full screen, a JSON file on one line read as JSON, and Details as data (#330, #331: `server/s3_details.py` and `s3_advice.py`, `ui/s3/FileDetails.tsx`: tiles, what's worth doing with its command, code to use it, facts in words; the notebook's *As in a notebook* tab gone); the folder panel (treemap, changes since the last visit in localStorage); picks downloaded, one file or a streamed .zip (`/api/s3/zip`); Lambda's page and errors as data (`lambda_pages.py`) and the Errors tab drawn from them with Recharts (#315); a Bedrock knowledge base's page (#320: `#/bedrock_kb/@kb/<name>`, `ui/kb/`, `lib/kbPages.ts`; Syncs as a report tab (Overview as a report until the redesign), Files as data from `server/kb_pages.py`: every file next to Bedrock's record, state chips and search, a file beside the list with its index steps, chunks in order with a bar of sizes and the overlap marked, its metadata, and a question asked of it; knowledge bases in Home's search); its Syncs and Search tabs are data too, `server/kb_syncs.py` and `server/kb_search.py`, each opening with a verdict, so no tab of it draws a report; Lambda's list page (#321: `#/lambda_functions/list`, `server/lambda_list.py`: the three steps, each the whole list as far as read, facts from the shared `analysis/listing.py`; chips, search, sorting and a findings panel in the page; its region reads and CloudWatch batches run side by side, the last list kept in localStorage shows at once on the next visit, a tracker of the three steps and skeleton rows while it loads); Lambda's Overview (`ui/lambda/OverviewTab.tsx` on `.../functions/<name>`, redesigned with `/redesign`: a verdict from `analysis/headline.py`'s `overview_verdict`, a strip of numbers counting up, the failed share split at the last change with deploys flagged (`OverviewCharts.tsx`, hand-drawn SVG), fixes as a numbered list, a side column of run time, Wired to (the shared `analysis/wiring.py`) and cost, and `passing_checks`; the model for restyling other pages); a knowledge base's Overview redesigned the same way (`ui/kb/OverviewTab.tsx` on `server/kb_overview.py`'s `.../overview`, its verdict and passing checks from `bedrock_kb/analysis/overview.py`: every file as a square in its state's colour opening it in Files, or with no files its syncs as dots on a lane per data source; the syncs, how it's built and the cost beside the fixes; the parts both Overviews share in `ui/overview/Parts.tsx`); Performance and Cost (`server/lambda_performance.py`; `ui/lambda/PerformanceTab.tsx` with `charts/RunsChart.tsx`, every run as a dot, a drag narrowing the numbers; `ui/lambda/CostTab.tsx`, each part's sum and the memory what-if in the browser, `lib/performance.ts`); Code (`server/lambda_code.py`, `ui/lambda/CodeTab.tsx`: the files as a tree, each in a read-only CodeMirror editor, lazy-loaded, with AWS calls and findings marked on their lines (`.../code/marks`); a search like grep; a Python name's definition and uses; a full-window editor with tabs, a file beside, an outline and Ctrl P); one region picker for the whole page (`ui/RegionPicker.tsx` on `lib/regions.ts`: flag, place and code per line, country-flag-icons' SVGs; searched by city, country or code, a pasted ARN's region, near codes for a typo, recent regions in localStorage; the `region` option of every command form, the function list with its counts, `RegionTag` in the bar, Home and the list); one time picker (`ui/TimePicker.tsx` on `lib/timeWindow.ts`: quick picks, a calendar of whole UTC days, separate days, typed text; Errors, Logs and Performance, `until=` on Performance and Logs, `days=` on Logs); S3's bucket page (`#/s3/@bucket/<name>`, `ui/s3/BucketPage.tsx`: Health, Deleted files and Unfinished uploads as report tabs, Archive restore and Empty plan as data from `server/s3_plans.py`), Why 403? (`#/s3/why403`, six read-only checks) and a file's Share link tab (how long a link really works); Lambda's list made simpler (#358: a status pill per line, All / Worth a look / Healthy, a function at a glance from the list alone and Analyze reading its page only when asked; `describe()` and `errors()` read side by side; the built files compressed and cached, `BUILT_FILES`; the side folded at first on a phone); S3's largest, newest and oldest drawn by the page (`server/s3_ranked.py` over `S3Analyzer.rank_files()` and the pure `s3/analysis/ranking.py`; `ui/s3/RankedFiles.tsx`, pure side `lib/ranked.ts`: verdict, cards, storage classes as one bar, the files with icons and size bars, the newest by day and the oldest by age, findings and next calls; the command page shows it in place of the report), the first of S3's commands redesigned for the browser; no S3 report sends HTML any more (#367: `s3/blocks.py`'s JSON drawings, `_JsonTree` and the treemap as data; `blocks/S3.tsx`: the overview's fixes as cards and its checks as a grid, the space by folder as a bar and a ranked list, previews' tables, JSON trees, pictures, sound and video, a PDF's pages as thumbnails with a full-size viewer across the report, a Word file as a sheet of paper; `tests/test_s3_blocks_json.py`); lists run on opening (`server/opening.py`'s `RUNS_ON_OPEN`: each service's lists that need nothing typed, the catalog's `runs_on_open` and `filter`), with a filter box in place of their `match=` (`ui/ListFilter.tsx`, pure side `lib/rowFilter.ts`, the tables narrowed through `blocks/Table.tsx`'s `RowFilterContext`; `q=` in the address, never sent to the command, `lib/route.ts`'s `commandArgs`); the function page's other tabs redesigned with `/redesign` (Performance: verdict, strip, `RunsChart`'s `runScale` with a lane for hung runs and the typical level; Errors: verdict linking to the failing line, strip, fixes beside the fates and deploys; Cost: `analysis/headline.py`'s `cost_verdict`, a strip of its parts, `ui/lambda/CostCharts.tsx`'s cost-against-memory curve; Code: `analysis/package_layout.py`'s `package_layout`, a verdict and the package as one bar) and a Settings tab (`analysis/settings.py`'s `function_settings`, sent as the function page's `settings`; `ui/lambda/SettingsTab.tsx`: every setting in words, grouped, a sticky list of the groups, the command for each one worth changing); Lambda's menus give way to its pages (`lib/pages.ts`'s `DONE_BY_PAGES`, `listedCommands`: the side, the service page, the switcher and Ctrl K list no Lambda command; the catalog keeps them, so calls still open their tab) and the Logs tab does `runs()` (`server/runs.py`: a search that compares fields is a query, `search_box_query`, shared with the notebook explorer; `sort=`, `group_by=`, the runs' `fields`, each run's `values`; `ui/lambda/RunsQuery.tsx`: Fields, Sort, Group by and the grouped table); an Invoke tab on a function's page (`server/lambda_invoke.py`, routes in `invoke_routes.py`: the call a job, `sent`, then `lines` every `LINES_EVERY` from the lines feed started at the moment it was sent (`since=`), then `invoked`, its pure side `lambda_functions/analysis/invoke_story.py`; `ui/lambda/InvokeTab.tsx`, pure side `lib/invoke.ts`: starting events, the editor, a dry run, the run's lines live, then verdict, strip, where the time went, its lines, fixes and what it returned); old runtimes on Lambda's list (`analysis/listing.py`'s `runtime_notice`, sent as the list's `runtimes`: a banner with how many, when updates stop and the busiest to move first, and an Old runtime view offered only when it keeps a function); a network check for a function in a VPC (`server/lambda_pages.py`'s `network_page` at `.../network`, over `LambdaAnalyzer.network()` (`network_reads.py`, five EC2 reads) and the pure `lambda_functions/analysis/network.py`: each subnet's way out, its security groups' HTTPS, the fixes as commands; `ui/lambda/NetworkCheck.tsx` under the Settings tab's Network group, read only for a function in a VPC, `group=network` scrolling to it, and linked from the Errors tab's verdict when it times out); AWS's suggested savings (`lambda_functions/suggestion_reads.py`'s `memory_suggestions`, Compute Optimizer's GetLambdaFunctionRecommendations, read in the list's extras step and at `.../suggestion`, worded by the pure `analysis/suggestions.py`: the saving under each cost and a Can save view on the list, and `ui/lambda/CostSuggestion.tsx` on the Cost tab, its button setting the what-if's `memory=`); SQS, SNS and EventBridge's page redesigned with `/redesign` (`#/messaging/overview` and a page per tab, `ui/messaging/`, pure side `lib/messagingPage.ts`, on `server/messaging_pages.py`'s `/api/messaging/overview`, its verdict, passing checks and map from the pure `messaging/analysis/region.py`: a verdict, a strip, the region as a map of where messages go (senders, what they land in, who reads it; a refused wire red with a cross), the commands that let kept-out senders in, fixes beside the dead letters, what waits and the cost; Queues, Topics, Rules and Dead letters as report tabs; every messaging command left out of the menus, `DONE_BY_PAGES`); a VPC's page, the VPC service's first (`#/vpc/@vpc/<name>`, `ui/vpc/`, pure side `lib/vpcPage.ts`, on `server/vpc_pages.py`'s `/api/vpc/vpcs/<vpc>`, its verdict and passing checks from the pure `vpc/analysis/overview.py`: a verdict, a strip, a map of where each private subnet's internet traffic goes (subnets by zone with what runs there, the NAT and internet gateways and endpoints, a stranded subnet's wire red with a cross), fixes beside the NAT traffic a day, what runs inside and the cost; Subnets, Routes, Security groups, Endpoints and Inside as report tabs; VPCs in the search and the attention check); the VPC list (`#/vpc/vpcs`, in place of the `vpcs()` report, `server/vpc_list.py`, `ui/vpc/VpcList.tsx` loaded on first open, pure side `lib/vpcList.ts`: every VPC from one Describe call per kind of part, then the NAT gateways' traffic, the statuses from the pure `vpc/analysis/listing.py`); the knowledge base list (`#/bedrock_kb/kbs`, in place of the `kbs()` report, `server/kb_list.py`, `ui/kb/KbList.tsx` loaded on first open, pure side `lib/kbList.ts`: the names, then each one described, the statuses from the pure `bedrock_kb/analysis/listing.py`, a panel with Analyze as in Lambda's list; it's the whole service, with no command menu: a knowledge base's page has a Search tab, `ui/kb/SearchTab.tsx`, for `search()`, `compare()` and `evaluate()`, and a button to the Chat page); an API Gateway API's page, redesigned with `/redesign` (#422: `#/apigateway/@api/<name>`, `ui/apigateway/`, pure side `lib/apiPage.ts`, on `server/api_pages.py`'s `/api/apigateway/apis/<api>?stage=&days=`, its verdict, routes, backends, causes and passing checks from the pure `apigateway/analysis/overview.py`: a verdict, a strip, server errors as a share of calls a day (Lambda's `RateChart`), a map of each route to the backend it calls (a failing route's wire red, a backend that outlasts API Gateway's wait saying so, a Lambda function opening its page), fixes beside why calls failed, where the time goes and the cost; Errors, Performance, Calls, Routes and Stages as data on the stage picked, `server/api_tabs.py`'s `/api/apigateway/api-tabs/<tab>/<api>?stage=&since=&until=` over `api_reads.py`'s `ApiReads` (the report and the access log read once and kept for `READ_KEPT`), worked out by the pure `apigateway/analysis/failures.py`, `timing.py`, `routing.py` and `stages.py`: Errors a lane of dots per cause beside the causes and the Lambda run behind each, Performance every call on a log scale under the limit and each route's spread, Calls a searchable list with chips, bars a slice and the picked call's time split and curl, Routes a tree of paths with who may call and what they reach, Stages the stages side by side with the commands that set the rest up; `ui/apigateway/*Tab.tsx` on `TabParts.tsx`, pure side `lib/apiTabs.ts`, the window picked with the TimePicker; `api_info` links open it); a Step Functions state machine's page (`#/stepfunctions/@machine/<name>`, `ui/stepfunctions/`, loaded with import() on first open, pure side `lib/machinePage.ts`, on `server/sfn_pages.py`'s `/api/stepfunctions/machines/<machine>?days=`, its verdict, passing checks and states from the pure `stepfunctions/analysis/machine_overview.py`: a verdict, a strip, executions a day (Lambda's `RateChart`), the flow as a graph drawn in SVG from Python's `flow_layout` with pan, zoom and fit (`FlowGraph.tsx`, no ELK.js), coloured by where executions stop, where the time goes or one execution's path and steps (`.../marks`), a state's panel with what it calls, retries, catches, limits and its ASL, fixes beside its newest executions, callees and cost; Failures as data (`server/sfn_failures.py`'s `/api/stepfunctions/failures/<machine>?days=`, over the pure `stepfunctions/analysis/failure_cases.py`: a verdict, a lane of dots per cause with the deploys, each cause with its steps, Retry rule and redrive commands; `ui/stepfunctions/FailuresTab.tsx`, pure side `lib/failures.ts`), Definition as coloured JSON beside its states (`ui/stepfunctions/DefinitionTab.tsx`, pure side `lib/definition.ts`, over `stepfunctions/analysis/source_lines.py`'s line spans); `state_machine` links open it; its Executions tab as data, `server/sfn_executions.py`'s `/api/stepfunctions/executions/<machine>?days=` and `/api/stepfunctions/execution?machine=&ref=&started=`, over the pure `stepfunctions/analysis/inspection.py`: a verdict, a strip, every execution as a dot by start and time taken (log scale), a list with status chips and search beside an inspector of the one picked (its verdict, a waterfall of its steps with each try, input and output as JSON trees, its path on the graph, the Lambda run behind a failed step, commands to copy), `ui/stepfunctions/ExecutionsTab.tsx` and `ExecutionInspector.tsx`, pure side `lib/executions.ts`); Step Functions' state machine list (`#/stepfunctions/machines`, `server/sfn_list.py`, `ui/stepfunctions/MachineList.tsx` loaded on first open, pure side `lib/machineList.ts`: two steps, the state machines with their definitions then CloudWatch's numbers, each the whole list as far as read; status pills, views, search, sorting and a panel with Analyze, the look shared with Lambda's list in `ui/listLook.ts`); API Gateway's API list (`#/apigateway/apis`, in place of the `apis()` report, `server/apigw_list.py`, `ui/apigateway/ApiList.tsx` loaded on first open, pure side `lib/apiList.ts`: the APIs then CloudWatch's numbers, each the whole list as far as read, the statuses from the pure `apigateway/analysis/listing.py`; the worst API's warning as a banner, views, search, sorting, each API's slowest calls as a bar against its time limit; a line opens its page); SageMaker's This machine (`#/sagemaker_env/machine`, `ui/sagemaker/`, pure side `lib/thisMachine.ts`, on `server/machine_pages.py`'s `/api/sagemaker_env/machine` and `server/machine_watch.py`'s `MachineWatch`, which reads the machine every 5 seconds once `serve` starts on SageMaker, keeping 10 minutes of points, each process's CPU from its /proc ticks and each kernel's notebook from the Jupyter server's sessions; the `sagemaker_env/machine` feed sends each reading: a verdict from the pure `sagemaker_env/analysis/overview.py`, a live strip, the last 10 minutes as SVG with the busiest burst named, the processes by memory, fixes beside what fills the disk, what's safe to clear, the cost ticking up and the Python; Pause stops following); S3's browser listed and searched in parallel (`server/s3_listing.py` over `s3/analyzer/fan_out.py`'s `FanOutLister` and the pure `s3/analysis/key_ranges.py`: the rest of a folder and a search below it as hidden jobs, their entries streamed; the search scoped This folder / And subfolders / Whole bucket, `lib/folder.ts`'s `scopeChoices`, ranked with the match marked); S3's search language (`s3/analysis/name_query.py` on the server, `lib/nameQuery.ts` in the page: words, phrases, patterns, `/regex/`, types, sizes, dates, storage classes, `is:`, `in:`, `-` to leave out; `ui/s3/SearchBar.tsx`: one box, each term a chip in words, a Filters panel that writes terms into the box); one Step Functions execution on a wide page of its own (`#/stepfunctions/@execution/<name>?machine=`, `ui/stepfunctions/ExecutionPage.tsx`, opened by the Executions tab's Own tab); a DynamoDB table's page (`#/dynamodb/@table/<name>`, `server/ddb_pages.py` and `ddb_items.py`, `ui/dynamodb/` loaded on first open, pure side `lib/tablePage.ts`: Overview with the ways to ask for items, Items by key or from the start with filters and one item whole, Schema (`ddb_schema.py` over `dynamodb/shapes.py`) as a grid of attributes by kind of item; tables()'s names link to it through `_kit`'s `_NamedCell` cell), and DynamoDB's table list (`#/dynamodb/tables`, `server/ddb_list.py`, `ui/dynamodb/TableList.tsx`, pure side `lib/tableList.ts`), with the table's page doing every other command: a PartiQL tab (`ddb_sql.py`, SELECT only) and the reads of many items as jobs (`ddb_reads.py`: count, values, largest); no menu of reports (#492); OpenSearch's list and a domain's or Serverless collection's page (`#/opensearch/stores`, `#/opensearch/@store/<name>`, `server/os_*.py`, `ui/opensearch/` loaded on first open, pure side `lib/storeList.ts` and `lib/storePage.ts`: Overview, Indexes, Documents with how each vector looks, Search by question or like a document; no menu of reports, an old command address moves to its page); Athena and Glue's page (`#/athena/overview` and a page per tab, `#/athena/@glue_table/<database.table>`, `server/athena_*.py`, `ui/athena/` loaded on first open, pure side `lib/athenaPage.ts` and `lib/sql.ts`: one read for every tab, the window from the time picker, Queries, Costs by kind of query, Failures by cause, Tables, Crawlers and Price a query, which never runs it; no menu of reports); CloudWatch Logs (`#/cloudwatch_logs/lines` and `groups`, `server/logs_pages.py`, `ui/logs/` loaded on first open, pure side `lib/logsPage.ts`; the first service with no notebook View, `pages_only` in the catalog): the busiest log groups' newest lines in one list, searched together, each error on a timeline and whether it's new (`Story.tsx`), kinds of line, JSON fields to filter by, one request followed through every service (`#/cloudwatch_logs/request`, `server/logs_trace.py`), Live, and what each group costs; a knowledge base's page has the Chat page as its Chat tab (`ChatPage`'s `pinnedKb`), which follows an answer still being written when it's come back to; a knowledge base synced from its page (`server/kb_sync_start.py`, `ui/kb/SyncPanel.tsx`: how many files are synced, *Sync now*, its files counted while it runs); SageMaker's page (`#/sagemaker_env/machine` and a page per tab, `#/sagemaker_env/@training_job/<name>`, `server/sagemaker_pages.py`, `ui/sagemaker/` loaded on first open, pure side `lib/sagemakerPage.ts`: Disk, Environments, Running now, Training jobs, Endpoints, Pipelines, Who got in; no menu of reports); next: S3's other commands as pages of their own, the time picker on Step Functions and API Gateway, grid, ELK.js; a Step Functions execution's Logs tab (`ui/stepfunctions/live/`, `server/sfn_live.py`): every step's lines on one clock, live, a lane per branch or item, or one stream, with its flow, a track to go back on and the step picked (#476); Step Functions whole on its pages, with no menu of reports: Compare (`server/sfn_compare.py`, `CompareView.tsx`), the timings table under the graph, the list's totals, and a place for every old command (`lib/machineCommands.ts`); what a Bedrock knowledge base is connected to (`server/kb_connections.py`, `ui/kb/ConnectionsTab.tsx`, `ui/connections/`): its Connections tab, a file followed into the index, and the region's map, `#/bedrock_kb/connections`; S3's Analytics drawn in the page, tab by tab (`server/s3_looks.py`, `ui/s3/analytics/`): a two-level map, files by size and age, copies ticked into a script, versions through time, a lifecycle rule to drag, two folders side by side, a square per file looked into, and a map of every bucket; SQS, SNS and EventBridge whole on their pages (`ui/messaging/Lists.tsx`, `DeadLetters.tsx`, `ThingPage.tsx`, `server/messaging_things.py`): Queues, Topics, Rules and Dead letters drawn in the page, and a page per queue, topic and rule; an API's Why it failed, Test, Check-up and What changed tabs (`server/api_checks.py`, routes in `api_check_routes.py`; `ui/apigateway/WhyTab.tsx`, `TestTab.tsx`, `CheckupTab.tsx`, `ChangesTab.tsx` on `Gates.tsx` and `NimNote.tsx`, pure side `lib/apiChecks.ts`); a DynamoDB table's Query advisor tab (`server/ddb_advice.py`, `ui/dynamodb/AdvisorTab.tsx`) and its reads as code (`dynamodb/snippets.py`, `CodeTabs.tsx`); a DynamoDB table's Query writer (`server/ddb_writer.py`): a query from plain words by an agent, tried on the table, and what's wrong with one of yours (#534) |
| 6: agent and chats | in progress | #317, #322 | Nim (a suit, a mood per state, small gestures at rest, answers to what's asked next: Lambda's, and Step Functions', API Gateway's, messaging's, Glue's, ECS's, DynamoDB's and knowledge bases' own, #539, then every other service's, #546) in every verdict, error and empty place, and as the agent's mark; `bedrock_chat`'s Chat page (`#/bedrock_kb/chat`, `ui/chat/`, `server/kb_chat.py`): pick a knowledge base and model, the answer streamed as `text` events of a job then drawn as a `turn` (its answer, findings and sources as components), follow-ups on a View of its own per conversation, Search only, Stop, kept across a reload; the Settings panel from `request_schema()` (`/api/bedrock_chat/settings`, checked by `settings_of` before a question starts); the answer, sources, code, JSON and test results drawn by components (#322: Bedrock's blocks as JSON; the sources a line each, #327; the knowledge base and model pickers searched by name or ID, `ui/chat/ChoicePicker.tsx` on `lib/choices.ts`, #332); the page redesigned as a chat (prose answers, passages in a panel beside them, a growing question box, Try again, earlier chats to pick up); its History (`ui/chat/History.tsx`, pure side `lib/chatExport.ts`: the questions as an outline, downloads as Markdown and JSON), and the Chat and Settings commands out of the menus (`DONE_BY_PAGES`); the models drawn by the page (`ui/chat/ModelList.tsx` on `server/bedrock_models.py`'s `/api/bedrock_chat/models`, pure side `bedrock_chat/analysis/model_routes.py` and `lib/models.ts`): models by company with react-icons logos, every way to call each (on demand, each inference profile, yours) with its price, search and a chip per company; Bedrock one service on the page (`lib/bedrock.ts`: Knowledge bases, Chat, Test and Models as tabs over both catalog services, the old addresses sent on), the chat's knowledge base, model, mode and settings inside its question box and only the sources beside it; next: the Request / Response / Code views, the Test tab's runs as a grid, sweeps as a heatmap. The agent's chat as a page (`#/agent`, `ui/agent/`, `server/agent_chat.py`, an "Ask the agent" button in the bar): a plain start before the first question (the model and what it reads, questions as rows, the shared checks), a question as a job whose steps stream as `step` events then a `turn`, drawn as the notebook's chat window draws it (`ui/agent/Work.tsx`'s `Trail`: the question in a bubble on the right; beside the agent's mark its plan, its thoughts and each tool call as code, `lib/agent.ts`'s `callParts`, with the badges of the services it reads, `parts.tsx`'s `ServiceBadge`, a comment saying what it did, a tick, its time and what it found, filling in as it works and folded into one line once it has answered, the thoughts kept per answer by `useConversation`'s `watched`; then the answer's markdown with each [n] opening the call it cites in that trail, What to do as a numbered list with the page's command for each, Look closer, one line of numbers), its own mark (Nim, `AgentMark`), a big read's Go / Smaller / Skip, New conversation, the model switched from the page, a page reopened mid-question following it; the agent's ready-made commands (`agent/commands.py`, `/api/agent/commands`, `lib/agentCommands.ts`): `/` in the box lists them, and each service's side has an Ask the agent list that runs one on the page's thing (`service` / `target` on `/api/agent/ask`); the Ask drawer beside a function's, bucket's and knowledge base's page and the S3 browser (each question sent with the page's focus: the function and tab, the file open, the run picked; the questions worth asking about it and the ready-made checks on it, the tab's first; the same conversation as the agent's tab; its left edge drags it wider, the width kept); *Investigate* on a function's page (`ui/investigate/`: `Investigations` round the page gives every finding, Errors cause and verdict its button, `CasePanel` draws the case live under the verdict: `CaseMap` on the connection maps' `Canvas`, what to do, what it ruled out); next: Investigate on the other services' pages, answers streamed token by token, the drawer on more pages, the 🔌 MCP, 🧠 memory and 🗂 chats panels |
| 7: workspace | not started | | split panes, pins, history with diffs, notifications, export, the map |
| 8: from a cell | not started | | `aws_analyzer.serve()` on a kernel thread |
| Small fixes (ROADMAP.md, step 1) | done | #480 | The page asks for a region when there's none (`server/region.py`, `ui/RegionGate.tsx`); one wording for what the server may do (`lib/access.ts`); no card after an upgrade, a dot; an empty service says it's empty; equal findings grouped, each AWS command with Copy. |
| One Lambda run's page | in progress | #482 | First part, all read-only: `@run` with the verdict, the trip, the code beside the log, the comparison with the day's other runs and what to do (`server/lambda_run.py`, `ui/lambda/run/`). Not yet: replaying a run's event, saving it as a test case. |
| What changed in a function | in review | #553 | The Changes tab (`server/lambda_changes.py`, `ui/lambda/ChangesTab.tsx`, `DiffView.tsx`): two versions line by line, the settings, libraries and AWS calls that differ. `diff()`'s report now draws only for a function in another region; `how_it_works()` has no page yet. |
| Amazon ECS | in progress | #503 | Pages only, like CloudWatch Logs: the list of services (`server/ecs_list.py`, `ui/ecs/EcsList.tsx`) and a service's page (`@service`, `server/ecs_pages.py`, `ui/ecs/EcsPage.tsx`: Overview, Tasks with last log lines, Events, Settings). Not yet: auto scaling limits, load balancer target health, a Watch kind, a toolkit for the agent, live refresh during a deployment. |
| Glue jobs | in progress | #515 | Pages only, like ECS: the list of jobs (`server/glue_list.py`, `ui/glue/GlueList.tsx`), a job's page (`@job`, `server/glue_pages.py`, `ui/glue/JobPage.tsx`: Overview, Runs, Settings) and a run's (`@job_run`, `ui/glue/RunPage.tsx`: why it failed, its log, memory and CPU). Not yet: an attention check on Home, a Watch kind, a toolkit for the agent, workflows, showing the script itself, live refresh of a run that's going. |
| First run (ROADMAP.md, step 4) | in progress | #538 | The page checks the AWS sign-in first (`server/sign_in.py`, `ui/SignInGate.tsx`): the command to run, *Try again*, the machine's profiles to pick from; `uvx aws-analyzer serve` documented and run in CI (`check_uvx.py`). Not yet: changing the profile or region once signed in (0.5). |
| Redshift | in progress | #533 | Pages only, like Glue: the list of clusters and Serverless workgroups (`server/redshift_list.py`, `ui/redshift/WarehouseList.tsx`) and a warehouse's page (`@warehouse`, `server/redshift_pages.py`, `ui/redshift/WarehousePage.tsx`: Overview, Queries, Events, Settings). Not yet: an attention check on Home, a Watch kind, a toolkit for the agent, running queries (needs a database login; the SQL is only shown), live refresh. |
| RDS and Aurora | in progress | #541 | Pages only, like Redshift: the list of databases, what runs out next as drums (`ui/rds/RunningOut.tsx`) over every limit in columns (`server/rds_list.py`, `ui/rds/DatabaseList.tsx`) and a database's page (`@database`, `server/rds_pages.py`, `ui/rds/DatabasePage.tsx`: Overview, whose `LimitPanel.tsx` draws a filling disk on to the day it's full, Queries from Performance Insights, the load over a day against the vCPUs (`LoadChart.tsx`) and the statement picked with what helps it (`rds/analysis/statements.py`), Events, Settings). Not yet: an attention check on Home, a Watch kind, a toolkit for the agent, the database's own log files (`DownloadDBLogFilePortion`), a longer window for the queries, live refresh. |
| IAM roles | in progress | #532 | Pages only, like ECS: the roles on a map of who can get in against how much they can do, then as a list (`server/iam_list.py`, `ui/iam/RoleList.tsx`, `RiskMap.tsx`), and a role's page (`@role`, `server/iam_pages.py`, `ui/iam/RolePage.tsx`: Overview, What it can do, Who can use it, Can it do this?, Policies). Roles named on Lambda's, ECS's, Glue's and Bedrock's pages open it. Not yet: an attention check on Home, a toolkit for the agent, users and groups, which resource policies name a role. |
| DynamoDB payloads | done | #602 | The Items tab says what each item holds and an open item takes most of the page: JSON, YAML, XML, CSV, tracebacks, tokens and pictures read from the value itself, through base64 and gzip (`lib/payload/`, `ui/payload/`), wide tables cut to their telling columns with a remembered picker, the Python for any value, search inside payloads, compare. Next: the same reader for messages in SQS dead letters, Step Functions inputs and log lines. |
| DynamoDB items to read | in review | #PRNUM | An open item leads with what it says: an Attributes tab in even columns, a long key in named parts, what every item shares folded (`ui/dynamodb/ItemAttributes.tsx`), and a table of log lines as a timeline (`ItemTimeline.tsx`, `lib/itemLog.ts`). |
| One Query tab for DynamoDB | in review | #604 | The Query writer and Query advisor tabs are one (`ui/dynamodb/QueryTab.tsx`): in words, by picking fields (a sentence with the table's own fields and values, no model) or checking a query, with one answer card (`QueryCard.tsx`). |
| Watch (ROADMAP.md, step 3) | in progress | #471 | First part: the Watch tab, the Watch button, notices, and tiles for Lambda functions, SQS queues and Step Functions state machines (`server/watch/`, `ui/watch/`). Then the wall on one clock: a lane per thing over the same hour, what went first (`watch/story.py`), every number unfolded, and their log lines merged (`ui/watch/WatchedLines.tsx`). Then "Tell me when…" (`watch/waits.py`, `ui/watch/TellMe.tsx`): a queue is empty, executions finish, the next calls work, told once and as a desktop notice. Then saved sets (`watch/sets.py`, `ui/watch/SetsMenu.tsx`) and "Watch it and what it calls" on a state machine (`ui/watch/WatchAll.tsx`). Then DynamoDB tables and API Gateway APIs (`table_kind.py`, `api_kind.py`). Then watching that goes on after a restart, news kept in the file, and one reader for several servers (`watch/sharing.py`); a watcher in a process of its own waits for alerts with no page open. Not yet: ECS services, SNS topics, SageMaker endpoints, knowledge bases. |
| Notification centre | done | #536 | The bell on every page (`server/notifications/`, `ui/notifications/`), told by Watch, by what someone started (invoke, execution, agent, chat, S3 copy and upload: an `Errand` on its `Job`) and by commands on other tabs, summed up by Nim (`lib/briefing.ts`) and told in the corner (`ui/Notices.tsx`), where Nim takes each piece of news as it deserves (`lib/cornerNews.ts`) and then stands still. A new long-running operation is an errand. |
| Told when what you open is done | in review | | Anything running in AWS that's opened is followed to its end by itself (`notifications/follower.py`, `endings.py`, `KeepMePosted.tsx`): executions, syncs, Glue runs, training jobs, pipeline runs, ECS deployments; a note as you leave, a switch behind the bell. Not yet: Glue crawlers, Athena queries, CloudFormation. |
| Live logs | in progress | #507 | First part: no line lost (streams go on from their last read, `lib/following.ts`; `feeds.py`'s `_LogReads`), and Pause (`ui/Pause.tsx`). Next: one live view for Lambda, CloudWatch Logs and Watch (search while live, verdict and problems kept current, repeats folded), then reading faster while lines come. |
| A calmer frame | in review | #504 | The bar's search on one line and the region alone; one Ask button, in the bar, opening the drawer; tabs that narrow, then wait in the list; the rail's icons grey but for the open one; the S3 list at full width with *Info* for the folder's panel (`folderInfoShown`), *Filters* inside the box, the rest in ⋯. |
| An S3 file's own page | in review | #510 | Right-click a line of the S3 list for its menu (`ui/s3/rowMenu.ts`); a file opens at `#/s3/@file/<bucket>/<key>` (`ui/s3/FilePage.tsx`) with the panel's looks (`ui/s3/FileLooks.tsx`) over the whole page. |
| Many calls side by side on Invoke | in review | #589 | The Invoke tab keeps several named events in tabs, sends them without waiting for each other (10 at once, `server/invoke_calls.py`) and shows every call on one clock with its log, or all logs as one stream (`ui/lambda/invoke/`). Calls are in memory: a restart forgets them. |
| S3's search in plain English | in review | #573 | *Describe it* in the S3 search box (`server/s3_describe.py`, `agent/search_writer.py`, `ui/s3/DescribeSearch.tsx`): a sentence becomes the browser's own search, with how it was read; folders by what they hold too (`has:newer:4h`, `only:`, `files:`), the box keeping the sentence, and *Ask the agent instead* handing it to the Ask drawer (`state.ts`'s `askAgent`; the agent's `find_folders`). Not yet: one kind of term or another (`.csv` or over 1 GB), looking inside files ("the CSVs with a channel column"), and the same box on the log and function lists. |
| A queue live on its page | in review | #522 | *Right now* on a queue's page (`server/queue_live.py`, `messaging/analysis/live.py`, `ui/messaging/LiveQueue.tsx`): draining, growing, idle or just failed, with links to its reader's log and errors. Not yet: live counts for topics and rules, or the reader's own log lines beside the chart. |
| Artifacts: a page from an answer | in review | | *Make an artifact* and `/artifact` (`agent/page_kit/`, `ui/agent/ArtifactPanel.tsx`): pages drawn from the data the model sends, beside the conversation. *Change this* on a part, or *Change* for the page, makes a new version (`agent/page_changes.py`, `ui/agent/ChangeBox.tsx`, `VersionMenu.tsx`). A code piece shows lines the agent read, with notes and suggested changes (`agent/page_sources.py`); map and compare pieces draw what is connected and ways to go. A calculator piece tries changes to a Lambda bill. *Design* redraws a page in five styles and any accent (`agent/page_styles.py`, `ui/agent/DesignMenu.tsx`). Not yet: each number's source, and comparing two versions. Not measured: `/agent-eval` needs a real model's run, since the prompt and `function_errors`' result changed. |
| Log lines in colour | in review | #519 | One badge per level and IDs in violet wherever a log line shows (`ui/LogLook.tsx`, `lib/logText.ts`); *OK* only from a SUCCESS level or a 2xx (`_kit/loglevels.py`). ECS tasks and Glue runs read each level with `server/log_lines.py`. |
| One time picker everywhere | in review | | `ui/DaysPicker.tsx` over `lib/dayWindow.ts` on every list (`ui/ListFrame.tsx`: a line opens its page on the list's days; `server/list_windows.py` keeps what each window read) and every page that counts by the day (VPC, messaging, API Gateway, Step Functions, ECS, Redshift, RDS, SageMaker, Lambda's Overview and Cost, a table's Overview, a knowledge base's syncs), each server read taking `until=` (`_kit/days.py`). The knowledge base list and OpenSearch's have no days to pick. |
| The agent makes files | in review | #570 | `save_file` (`agent/made_files/`, `agent/toolkits/file_tools.py`) copies values from a check, an S3 file or pasted data, never from the model, and compares the file with them. `ui/agent/FileCard.tsx` shows where they came from, with a preview and Download (`GET /api/agent/files/<id>`). Not yet: Excel files, or sums and joins without the Python sandbox. |
| Logs asked for in words | in review | | *Ask in words* on a Lambda function's Logs tab (`agent/log_search.py`, `server/log_ask.py`, `ui/lambda/AskLogs.tsx`, `lib/logAsk.ts`): one model call writes `search`, `where`, the time and the sort, and no log line is sent. `server/run_limits.py` says when a read fell short, and the page asks before it reads more. Not yet: the same on CloudWatch Logs' pages. |
| The white look | in review | | The page's default colours are White (`lib/scheme.ts`, `styles/base.css`), Terracotta one of the picks (`styles/schemes.css`), and what read as generated is gone from every page: stripes, washes, pills round words, capitals, card grids, shadows. The shared looks are `ui/look.ts`, `ui/listLook.ts`, `ui/overview/Parts.tsx`, `blocks/Shared.tsx` and `blocks/Findings.tsx`. The guide site has the same look, and `.claude/skills/demo/browser_shots.py` retakes its pictures of the page. |
| The agent in the code editor | in review | #579 | Select lines in a function's editor and ask (`ui/lambda/ask/`, `code/assist.ts`, `lib/codeAsk.ts`): the answer in a card under the lines or in a panel, lines it names as links, a suggested change drawn in the file and never applied (`agent/code_changes.py`), failing lines marked. Also a minimap, a path, headers kept in view and hover details. Not yet: Step Functions' definition, a run's code. |
| The editor's chat in three places | in review | #588 | Beside the code, as an editor tab or in the code, one conversation (`lib/codeChat.ts`, `ui/lambda/ask/ChatTools.tsx`), its answers shown whole, the parts (`lib/answerShape.ts`) told apart by size and weight, after the side panel's long text proved hard to read. Prototyped with the user first. |
| One code editor for functions, definitions and S3 files, and its themes | in review | #592 | The code editor has a tab pinned beside Watch (`#/editor`, `CodeEditorPage.tsx`, `state.ts`'s `openInCodeEditor`), where functions, state machines' definitions and S3 files open together (`lib/editorThings.ts`, `ui/editor/`, `server/sfn_definition.py`, `lib/codeWorkspace.ts`, `CodeSide.tsx`, `CodePalette.tsx`), 13 editor themes (`lib/editorTheme.ts`), a command list, a side panel that folds and resizes, and Ctrl F as a box over the code (`code/find.tsx`). Prototyped with the user first. Not yet: asking the agent about a definition or an S3 file; more than two files side by side; picking functions of another region |
| The code editor like VS Code | in review | #600 | VS Code's frame (`ui/editor/`: title bar, activity bar, Explorer, tabs with their actions, breadcrumbs, status bar) in codicons, its Light and Dark Modern colours by default, and a language icon per file (`lib/codeFiles.ts`). |
| Monaco in the code editor | done | #599 | The full-window editor is Monaco (`code/monaco/`), behind the `Viewer` the Code tab's CodeMirror also is; the Code and Definition tabs, JSON boxes and snippets stay on CodeMirror. JSON laid out by *Format* (`lib/formatJson.ts`), and the map of the file off by default. Not yet: formatting other languages. |
| DynamoDB's menus drawn by the page | done | #606 | `ui/OptionMenu.tsx` in place of `<select>`, `ui/dynamodb/FieldPicker.tsx` in place of `<datalist>`, on the Query and Items tabs; the Query tab's comparisons grouped by what they read (`lib/comparisons.ts`). |
| Every menu drawn by the page | in review | #607 | `ui/OptionMenu.tsx` in place of every `<select>`, each with options made for what it holds (`lib/menu.ts`), `ui/dynamodb/FieldPicker.tsx` in place of `<datalist>`; both float in the top layer (`ui/useFloating.ts`). None is left: `tests/test_style.py` fails on a new one. |

### Motion (December 2026)

Each service has a scene of what it does (`web/src/ui/scenes/drawings.tsx`, moved by `styles/scenes.css`): `<Scene>` on
Home and the service's page, a few rounds then rest, and `<Waiting service=...>` in place of a "Reading..." line. A new
service adds its drawing there, with where Nim starts and what it does (`aa-lead-<service>` in `scenes.css`, on the
same `--aa-loop` as its pieces), and its icon's move as an `--aa-gesture` in `styles/motion.css`. The agent has a scene too (`service="agent"`). `ui/motion.ts` has the hooks that move things between places (`useGlide` for a tab bar's
marker, `useFlip` for keyed items that change order, `usePageEntrance`, `revealFrom` for the theme), `styles/motion.css`
the small answers (menus, buttons, icons, a report arriving) and `blocks/arriving.tsx` a report's first showing. The
rules: animate only `translate`, `rotate`, `scale` and `opacity`, which the compositor plays; a scene's moving pieces
are HTML boxes, since Chrome doesn't composite SVG children; no endless loop on a page at rest; read layout at most once
per change; no animation library; everything off under reduced motion (`ui/stillness.ts`).

Three things move over real data (`styles/living.css`). **Replays**: `lib/playback.ts` turns real moments into playing
time (long stretches shortened, time standing still while something travels), `lib/replay.ts` a Step Functions execution
into tokens, colours and a caption at any moment, `lib/callTrip.ts` an API call; `ui/replay/usePlayhead.ts` is the
playhead as a signal, so a frame redraws only what reads it, and `ui/replay/Player.tsx` the bar. **Traffic**: `<Traffic
flows>` (`ui/Traffic.tsx`, pure side `lib/traffic.ts`) lays dots over a map's wires, at most `MOST_DOTS`, for a few
rounds and again while the map is pointed at; a map says its flows and never marches its dashes. **Moods**: `<Scene
mood>` and `<Puzzled>` for a search that finds nothing (see Nim, below). Measured on a CPU slowed six times: an open map took 310 to 470
ms of each second with endless dashes, and takes none at rest now.

**Nim**, a small cloud with a magnifying glass, is the page's mascot, and the only character in its animations: a new
one stars Nim, never another face. `ui/nim/Nim.tsx` draws it in layers (body, lens, eyes, mouth, weather), each an
`<svg>` box on one 120-unit grid, moved by `styles/nim.css`; its colours are its own in every scheme. What it plays in:

- **A service's scene** (`drawings.tsx`): it does the service's job. S3: it dives into a bucket for files. Lambda: it
  wakes functions. Step Functions: it hops the states. VPC: it bumps into the wall, then finds the route out.
- **A mood**, its weather, which says how things went before the words do (`lib/nim.ts`, pure and tested): '' calm,
  `working` at a desk, typing on its laptop, sweating, `thinking` thought bubbles, `waiting` an hourglass (a read past 12 seconds), `asking` a "?" sign, for a question to
  answer, `napping` the moon (nothing needs doing), `cheering` sun and confetti, `relieved` a bug in a jar (an investigation that found its cause: worn out, it spots the bug, catches it and breathes out, told once by `styles/relief.css` on one clock, `--aa-tale`; `LiveNim`'s `isTold` stands it there as it ends, for a case opened again), `worried` holding up a warning sign (warnings: something to look at, never panic), `flopped`
  a storm (problems, any other error), `puzzled` a map it keeps turning (no match, not found), `empty` an empty box and a moth, `locked` a padlock (no
  permission), `offline` a pulled plug (the server is gone). `moodOfError(words)` picks one for an error and
  `moodOfCheck(check)` for a service.
- **Where nothing can be shown** (`ui/nim/Said.tsx`): `<Trouble>` for an error in place of a page or a tab, `<Nothing>`
  for a place with nothing in it. An error in a part of a page is `<SmallTrouble class=...>`, a line of text. Both show
  `ui/AccessNeeded.tsx` instead when the error names a missing permission (`lib/denied.ts`).
- **A verdict** (`VerdictPanel`, through `ui/nim/LiveNim.tsx`): `moodOfTone(tone)`'s weather in place of a dot. Its eyes
  follow the pointer and a click pets it; its weather stays. At rest it makes a gesture with its whole body (a wave, a stretch, a dance) every 4 to 9 seconds (`ui/nim/idle.ts`:
  a timer, not a CSS loop, none in a tab at the back or under reduced motion); errors and empty places use it too.
- **Its suit**: jacket, tie, trousers and shoes at full size, one hand on the glass and the other posed by mood; a small one is a portrait, head and
  shoulders (`Bust`). Never draw the cloud without it: a bare orange cloud reads as something else.
- **Its arms and legs** (`ui/nim/Limbs.tsx`): two bones and two joints each. Where they rest in a mood is `lib/nimLimbs.ts`'s
  `stanceOf` (pure: an arm is posed by where its hand goes, `bendTo`), how they move from there `styles/limbs.css`: a joint
  rests at `--aa-at` and `aa-nim-bend` takes it `--aa-by` further. In Nim's CSS say `animation-name` and
  `animation-duration`, never the `animation` shorthand, which puts the rounds back to one.
- **A prop per mood** (`ui/nim/Props.tsx`, moved by `styles/props.css`): what its free hand holds is a line in `HELD` (sign, coffee, trophy, white flag, map, key; a settled calm Nim waters a flower, `idle.ts`'s `water`), drawn upright round the hand; one main prop a mood, never over its face for long or over the cap's mark.
- **Cute in every mood**: big round eyes, small mouths, no bared teeth; a hand near the lips or crossed legs reads as flirting.
- **Its hat** (`Headwear`): the navy AWS cap (`BaseballCap`) in every mood but a small `working` (the hard hat) and `napping`
  (the nightcap, at full size). A small Nim's cap has only the smile, since letters don't read there. Weather that sits
  beside the head starts right of the cap, about 100 on the grid.
- **Its colours**: warm while things are fine, cool (blue, purple, mint) or red when they aren't, never a duller orange,
  which is brown.
- **Small** (`isSmall`: no weather): the agent's mark (its Ask buttons and tab too), a replay's tokens and a call's trip (`Token.tsx`), which take the
  colour of how it went.

- **Answers** (`ui/nim/Talk.tsx`, pure side `lib/nimAnswers.ts`): the question chips under a verdict or an error, one open
  at a time, its answer in a bubble whose words appear one by one while Nim talks (`aa-talking`, `aa-word` in `nim.css`),
  in the mood of the answer's tone. Nothing is made up and no model is asked: *What do I do first?* is the first warning
  of the `findings` a page gives `VerdictPanel` (`firstStep`), so findings come most urgent first and are drawn on the
  page too; an error's answers come from its words (`errorAsks`); a service's own are its server's
  `answers` (`page_parts.py`'s `page_answers` over `_kit/answers.py`'s `QuickAnswer`), passed as `asks={asksOf(page.answers)}`. One that needs
  a slower read gives an `address`, read when it's asked (Lambda's `.../why`). A question the facts can't answer isn't
  offered (None), and a healthy thing has none. Lambda is the model (`lambda_functions/analysis/answers.py`: why it
  fails from its causes, whether that's serious from what calls it), and Step Functions, API Gateway, messaging, Glue,
  ECS, knowledge bases, S3, IAM, RDS, Redshift, VPC, OpenSearch, Athena, SageMaker and CloudWatch Logs (each its
  `analysis/answers.py`; API Gateway's failures are `failure_answers.py`) and DynamoDB (`dynamodb/answers.py`) have
  theirs, so a new service's page brings its own. Athena's come per tab (`page.answers.failures`). A state machine's why
  is read when it's asked too (`failingAsks` in `lib/machinePage.ts`).
- **Going home and coming back** (`ui/nim/home/`, `styles/home.css`): what the switch plays, once, over the page.
  `showMascot(isShown, isPlayed)` keeps the choice at once (`mascotWanted`, what the switch says) and sets `homeShow`;
  `HomeShow.tsx` holds the two shows as beats in milliseconds (`GOING`, `COMING`) and flips `mascotShown` when the
  page's own Nims should go or come; `stage.ts` is the moves (Web Animations, stopped as one), `House.tsx` the house in
  layers so the door shuts over Nim, `onPage.ts` which Nim it sets off from and lands on, and `lib/homeShow.ts` the
  places and arcs, pure. Its actor is `Cloudy`, which draws Nim even with the mascot off. It takes no clicks, a second
  flip cuts it short, and it never plays on load or under reduced motion.
- **Off** (`state.ts`'s `mascotShown`, kept as `aa-mascot`, the Appearance menu's switch): `Nim` and `LiveNim` draw `ui/nim/MoodIcon.tsx`
  instead, a Lucide icon per mood, `Scene` draws nothing and a token is a dot. So draw Nim only through these; a new
  mood needs its icon there, and a new scene must leave the page whole without it.

It never stands in for words, is `aria-hidden`, appears once per part of a page, and isn't an icon: buttons keep theirs, but for the agent's, which is Nim.

### Tailwind port

Done (December 2026): every part of the old `app.css` is utilities in its components, `ui/look.ts` holds the shared
parts, and `base.css` what the whole page shares (see "Styling: Tailwind"). One visible change came with it: the command
form's yes / no fields were also matched by the region flag's `.aa-flag` rule and drawn 18px wide; the flag picture is
`aa-flag-pic` now, and those fields have their full width.

Known issues to fix on the way:
- In dark mode, the notebook's "🐼 This report as data" fold falls back to a light background
  (`var(--card, #faf7f2)` in `_kit/dataview.py`). The page no longer shows the fold.
- `tests/test_web_page.py` has two flaky tests, both older than the block components: the tabs-and-Enter test (seen
  on main too, about 1 run in 12) and the attention test, which fails when an earlier test left S3's check on the
  shared server.
