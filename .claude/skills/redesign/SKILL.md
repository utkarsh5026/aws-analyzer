---
name: redesign
description: Restyle a page of the web app (`aws-analyzer serve`, web/) so it reads like the Lambda function page's Overview - a one-sentence verdict with its next step, one strip of numbers that count up, one chart that tells the story, a numbered list of fixes, a side column at a glance - in the page's own colours, with motion that helps. Holds the process (screenshot the page on demo data, name what makes it look generated, prototype inside the real page, check light and dark and a video, then build), the design rules, and the pieces to reuse. Use for "/redesign kb overview", "/redesign s3 bucket page", or whenever a web page looks like a grid of equal cards.
argument-hint: "<page, e.g. 'bedrock_kb overview' or '#/s3/@bucket/acme-raw'>"
---

# Redesign a web page

Request: `$ARGUMENTS`. The model to copy is the Lambda function page's Overview
(`web/src/ui/lambda/OverviewTab.tsx`, `OverviewCharts.tsx`, `OverviewSide.tsx`; pure side `web/src/lib/overview.ts`,
`lib/overviewCharts.ts`; the verdict from `lambda_functions/analysis/headline.py`). Open it on demo data before you
start (`#/lambda_functions/@function/orders-etl`, and `feature-backfill` for a function with nothing to show) and read
those files: the rules below are what they do. The second page built this way is a Bedrock knowledge base's Overview
(`web/src/ui/kb/OverviewTab.tsx`, `OverviewCharts.tsx`, `OverviewSide.tsx`; pure side `lib/kbOverview.ts`; the page as
data from `server/kb_overview.py`, its verdict and checks from `bedrock_kb/analysis/overview.py`): open it on
`#/bedrock_kb/@kb/support-docs`, and `legacy-faq` for one with no files to draw.

Read `/web` first: its rules (desktop only, `tw:` utilities with an `aa-` name first, the page's colours only, Lucide
icons, no emoji, every class scoped) still hold, and its progress table gets a line for the page you change.

## The process

Do it in this order, and show the user pictures at steps 2, 4 and 6: they judge a look, not a description of one.

1. **Serve the page on demo data.** From the repo root, in the background:
   `python .claude/skills/redesign/serve.py` (port 8765, demo.py's S3 and Lambda in moto, the scene
   `tests/test_web_page.py` uses, and the Agent page, `#/agent`, on demo.py's scripted model, which answers at once:
   to shoot its live state, wrap the model's `_generate` in a short sleep). Another service's page needs its demo views added to the served ones the same way
   (`demo.py`'s `seed_<service>()`). Then
   `node .claude/skills/redesign/shoot.js <scratchpad>/now '#/<route>' .<a-selector-on-the-page>` writes
   `page-light.png` and `page-dark.png`. Shoot the page in each state it has: a resource with problems, a healthy
   one, an empty one.
2. **Say what makes it look generated**, item by item, on the screenshot. The usual tells:
   - a grid of cards of equal weight, so nothing is the answer;
   - a coloured stripe down the left of every card, or a pill on every label;
   - the same fact said in three places (a card, a finding and a table);
   - commands cut short inside pills (`aws lambda update-function-conf…`);
   - charts as rows of grey bars with no axis, no scale and no story;
   - no sentence that says what it all means;
   - empty space where data is missing, with no word for why.
3. **Write down what the reader decides on this page**, in one sentence ("is this function broken, and what do I do
   first?"). Everything above the fold answers it; the rest supports it.
4. **Prototype inside the real page.** Write one HTML file holding `<style id="proto-css">`, `<template
   id="proto-html" data-replace="<selector of the part to replace>">` and `<script id="proto-js">`, using only the
   page's variables (`var(--ink)`, `--muted`, `--accent`, `--paper`, `--surface`, `--line`, `--bad`, `--warn`, ...,
   from `web/src/styles/base.css`) and the real demo numbers. Then
   `node .claude/skills/redesign/shoot.js <scratchpad>/proto '#/<route>' .<selector> proto.html` puts it in the page,
   CSP bypassed, and writes `proto-light.png`, `proto-dark.png` and `proto.webm` (convert with `ffmpeg -i proto.webm
   proto.mp4` to send). A prototype on its own page always looks better than it will: judge it beside the real header,
   side bar and tabs. Offer two or three directions when the user hasn't picked one; combine them when they ask.
5. **Build it** in `web/` as components (below), with the analysis the page needs done in Python (a verdict, which
   checks passed) and sent by the server, never worked out from words in the page.
6. **Check it**: `make web`, reload, shoot every state again in light and dark, and hover the chart. Then
   `cd web && npm run check`, the page's tests in `tests/test_web_page.py` (their selectors change with the classes),
   and `/check`.

## The design rules

- **Answer first.** A verdict panel opens the page: one sentence in bold that says what's wrong or that it's fine
  ("Failing 7× more often since it was changed 3d ago"), the numbers behind it in one line under it, and one or two
  buttons for what to do next, the first filled (`aa-primary`). Nim beside it has the verdict's weather
  (`VerdictPanel`). It's large type on the page itself: no box, no wash, no stripe. The sentence comes from the
  server (`overview_verdict` is the pattern: priority-ordered, each case honest about what was read).
- **One strip of numbers, not a grid of cards.** One row between two ruled lines, split by hairlines, each cell a small label, a big
  number that counts up (`useCountUp`), a small unit or share beside it, and a sparkline or a meter under it. Red or
  amber only for a number a warning on the page is about. A number that wasn't read shows `—`; a resource with nothing
  to count shows fewer cells, not zeros everywhere.
- **One chart that tells the story.** Pick the one question the history answers (has the error rate jumped since the
  change?) and draw that: a line for the rate, bars for volume behind it, faint; the line split at the event that
  matters, the after part in red; a labelled level before and after; event flags on top (deploys); a round-number
  axis (`niceTop`, `axisTicks`); a crosshair and tooltip that say the day in words. When there's nothing to draw, say
  so in a sentence in the panel instead of drawing an empty frame.
- **Fixes as a numbered list.** Warnings under "Fix first", the first one open; notes under "When you have time".
  Each row: its number, the finding's headline, its cost or impact as a word on the right, a chevron. The body
  opens with a height transition and holds the points, the commands whole in a code block with Copy, and links to
  where on the page it's shown. Never cut a command in a pill.
- **A side column at a glance**, sticky: the second chart (small), how it's wired (boxes and short animated wires, a
  clashing one in red with a word on why), and where the money goes (one bar of its parts, a row each, and one
  sentence naming the part that's most of it).
- **Say what passed.** A row of quiet words with a check ("No throttles", "Not open to anyone"), so the reader knows
  what was checked and found fine. From the server (`passing_checks`), only for what was read.
- **Calm.** Few borders, hairlines rather than boxes inside boxes, one accent (`--accent`), red only for a real
  problem, muted text for everything secondary. Both themes: check the dark one, where a box filled with `--ink`
  turns into a white block (tint with `color-mix(in srgb, var(--accent) 12%, var(--surface))` instead).
- **Motion that helps, then stops.** Parts rise in one after another (`OV_ENTER` with `style={{"--aa-step": n}}`),
  numbers count up, lines draw (`pathLength={1}` with `stroke-dasharray:1` and `aa-draw`), bars grow from the
  baseline (`aa-grow-up`, `transform-box:fill-box`), a cost bar grows from the left (`aa-grow-right`), wires carry
  dots (`<Traffic>`, never endless dashes), something still running pings (`aa-ping`). Nothing loops on a page at rest; Nim makes a small gesture now and then. While something is read, the service's own scene plays (`<Waiting service=...>`, `ui/scenes/`). Everything is
  `motion-safe:`, and `useCountUp` shows the number at once under reduced motion.
- **Charts are hand-drawn SVG** for a page's first view (no chart library in the first load), sized by `useWidth`,
  with `aria-hidden` on the svg and a `role="img"` + `aria-label` on its box. Recharts stays for the heavy,
  interactive charts in tabs, imported with `import()`.

## The pieces to reuse

- `web/src/ui/look.ts`: `OV_PANEL` (a panel), `OV_PANEL_HEAD` (its title and quiet note), `OV_ENTER` (rise in by
  `--aa-step`).
- `web/src/ui/useWidth.ts` (a box's width, for SVG), `web/src/ui/useCountUp.ts` (a number counting up).
- `web/src/lib/overviewCharts.ts` (pure, tested): `niceTop`, `axisTicks`, `percentLabel`, `smoothPath`,
  `runsOfDays` (break a line over missing days), `changeIndex`, `shortDate`, `fixGroups`, `costLead`.
- `web/src/ui/lambda/OverviewCharts.tsx`: `Sparkline`, `RateChart` (the split-line chart with flags, levels and a
  tooltip), `RunTimeChart` (bars and a line under a limit); copy their structure for another service's chart.
- `web/src/ui/overview/Parts.tsx`, what every Overview shares: `VerdictPanel` (with `VerdictLink`s), `STRIP` and
  `Stat` with `Counted` and `METER`, `Fixes` (the numbered fixes, given where a call goes on the page, `pageFor`, and
  what its link says, `labelFor`), the boxes (`NODE`, `CENTER`) joined by `Wire`, and `COST_ROWS` / `COST_BAR` with
  `partColour`. Keep the `aa-ov-*` names: the page tests find parts by them.
- `web/src/ui/kb/OverviewCharts.tsx`: a whole drawn as one square per thing in its state's colour, a click opening it
  (`FilesPanel`; past a limit, the whole as one bar and only the things that need something as squares), and events
  as dots on a lane per source, sized by what each did (`SyncLanes`).
- `web/src/styles/base.css`: the keyframes `aa-rise`, `aa-draw`, `aa-grow-up`, `aa-grow-right`, `aa-march`,
  `aa-ping`.
- `web/src/blocks/Findings.tsx`: `Commands` (commands whole, with Copy) and `RunButtons` (calls the page offers).
- `web/src/blocks/Markdown.tsx`: `<Markdown look="document">` for prose that is the page (the agent's answers):
  headings at four sizes, lines kept to 72ch, tables as a ruled card, code under a bar with its language, in colour.

The Lambda function page's other tabs were done this way too (`PerformanceTab.tsx`, `ErrorsTab.tsx`, `CostTab.tsx`, `CodeTab.tsx`'s head, and `SettingsTab.tsx`, a page of settings read as sentences with a sticky list of its groups). What they taught:

- **Restart the served page after `make web`**: `serve.py` keeps the built files it read, so `pkill -f redesign/serve.py` and start it again before shooting.
- **Verdict links are page routes** (`functionPage(name, tab, ...)`), never `#id` anchors: the address's hash is the router's, so an anchor opens Home. Scroll in an `onClick` instead.
- **Links inside `OV` take `!` utilities** (`tw:[&_a]:text-muted!`): `OV`'s link colour otherwise wins.
- **One outlier mustn't flatten a chart**: Performance gives runs that hung to the timeout a lane of their own above the rest (`RunsChart.tsx`'s `runScale`), and the cost curve stops at three times the memory set (`memoryCurve`).
- **Write pixel styles as strings** (`left: \`${x}px\``): the page's numeric inline styles are dropped, so a map laid out with `style={{ top: 40 }}` collapses into one corner. SQS, SNS and EventBridge's page (`web/src/ui/messaging/FlowMap.tsx`, `#/messaging/overview`) lays boxes out absolutely over one SVG of wires this way, the third page built with this skill.
- **Reuse a chart across services by narrowing its props**: an API's page draws its server errors with Lambda's `RateChart`, which now takes only `Pick<FunctionPage, "change">` (pass `{ change: null }` when nothing changed) and `RateLegend`'s `failed=` and `source=` words (`web/src/ui/apigateway/ApiPage.tsx`).
- **Say one problem once**: the first API Gateway page listed one timeout three ways (the API near its limit, the route out of time, the route's 504s); `apigateway/analysis/overview.py`'s `_unique` keeps the route's finding only. Check the fixes list for the same fact in other words before shooting.
- **A side column of small panels** (`aa-pf-side`, the Errors tab's fates as boxes and wires) holds what supports the fixes beside them.
- **Let the reader change the answer**: S3's Analytics (`web/src/ui/s3/analytics/`, `#/s3/browse?uri=s3://acme-warehouse/&view=analytics`) puts a rule as a sentence with its numbers in boxes, a chart with a line to drag (`pieces.tsx`'s `Handle`, arrow keys too) and the saving in large type between them, all from one record in the address. The sums run in the page, checked against Python's by one file of cases.
- **Draw the headline**: RDS's first page said "full in about 6 days" over a chart that stopped at now. The chart
  (`web/src/ui/rds/LimitPanel.tsx`, `#/rds/@database/instance%2Forders-db`) now goes on to the day the disk is full,
  beside a drum (`Tank.tsx`) on the same scale. And when every row of a list was read for five numbers, show the five in
  columns (`DatabaseList.tsx`), not the worst one in words.
- **An average hides when**: RDS's Queries tab said "1.6 sessions on 2 vCPUs", which looks fine, for a database that queued
  12 hours a day. Read the numbers over time, draw them against the limit (`LoadChart.tsx`), and say what's left without the
  worst one.
- **Give each problem a lane on the chart's own clock**: CloudWatch Logs' Lines (`web/src/ui/logs/Story.tsx`, `#/cloudwatch_logs/lines`) draws the errors as bars and, in the same columns, a row of dots per error, so "when did this one start?" needs no click. A tag every row would carry (New, when all are) says nothing: the sentence above says it once (`tellsNewApart`).
- **Never draw a count that was cut short as if it were whole**: a busy log group's lines stop at a limit, which looked like a spike at the end. The errors are read whole on their own, and the rest is striped.
- **Two tabs that answer one question are one tab**: DynamoDB's Query writer and Query advisor both answered "how do I get these items?" with a layout each. They're now ways to ask in one box with one answer card (`web/src/ui/dynamodb/QueryTab.tsx`). And a form that needs names nobody remembers should offer them: the fields come from the table, with real values as examples.
- **Demo data must be big enough to judge a page by**: `tests/fake_s3_lake.py` puts terabytes in moto without storing them; a folder of kilobytes made every price "under $0.01" and every design look alike.

When a second page uses one of a service's pieces, move it into `ui/overview/` (or `ui/charts/`) rather than
importing across services, as `Parts.tsx` was when the knowledge base's Overview came. A page whose main chart has
nothing to draw (no files, no calls) puts the next most telling picture there instead, never an empty frame.

## What not to put back

The whole app was cleared of these in one go (December 2026): a stripe down the edge of a card, a note or a picked row; a
gradient behind a verdict; a pill round every status; labels in spaced capitals; a grid of cards for a few numbers or
links; a sparkle icon for anything clever; a glow round a search box. Before adding a class, look for the shared look
that does the job (`ui/look.ts`'s `PILL`, `LEVEL`, `B_NOTE`, `PLAN_CARDS`; `ui/listLook.ts`; `ui/overview/Parts.tsx`),
and check the page in White, in dark and in one coloured scheme.

## Done means

- Screenshots in light and dark of each state, in the pull request's `## Screenshots`, Before and After.
- `npm run check`, the page's tests and `/check` pass; `make web` committed (`dist/` and `sources.sha256`).
- A CHANGELOG bullet under Changed, a line in `/web`'s progress table, and this file updated if the page taught
  something new (a rule, a piece worth reusing).
