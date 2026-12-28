# Contributing to aws-analyzer

Thanks for helping. Bug reports, ideas for reports that would help you decide something, and pull requests are all
welcome. For a security problem, please follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Report a bug or ask for something

[Open an issue](https://github.com/utkarsh5026/aws-analyzer/issues/new/choose). For a bug, the most useful things
are the command you ran, what it showed (the text, or a screenshot of the report), what you expected, and your
versions: `import aws_analyzer, boto3, sys; print(aws_analyzer.__version__, boto3.__version__, sys.version)`.
Remove bucket names, account IDs and data you'd rather not share.

## Set up

```bash
git clone https://github.com/utkarsh5026/aws-analyzer.git
cd aws-analyzer
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt    # pinned versions of everything the tests use
python -m pytest                       # every test; moto stands in for AWS, so no account is needed
ruff check .                           # lint: real errors and the code style rules (see ruff.toml)
```

For the guide site: `pip install -r requirements-docs.txt`, then `mkdocs serve`.

The same commands, and a few more, are tasks in [`makefile.py`](makefile.py): `make <task>`, or
`python makefile.py <task>` without make (Windows). `make` by itself lists them. `make lab` starts
[Agent Lab](agent-lab/README.md), which tests the AI agent on your AWS account in a browser tab
(`make lab ARGS="--demo"` on a made-up one). Before a release, `make local` tries the
package as pip would install it, without publishing it: it builds the wheel, installs it in a fresh environment in
`.local-check/`, imports it, and runs every service's reports on demo data against that copy
(`make local ARGS="--live --profile dev"` also reads your own account, read-only; `make notebook` opens JupyterLab on
it). `make local-agent` does the same for the AI agent in one step: it finds a Python 3.11 or newer, installs the wheel
with every extra (Deno for the agent's sandbox, pandas, ...), downloads the sandbox's Pyodide files and
asks the agent a question on demo data.

On a machine that already has its Python environments, like a SageMaker notebook's conda ones, `make envs` lists
them (with their Python, Jupyter kernel, whether SageMaker keeps them when the notebook stops, and the aws-analyzer
version each has), and `make install-env` installs this checkout into the ones you pick: it asks which, with which
extras, and whether to add a Jupyter kernel for one that has none. `make install-env ARGS="--env pytorch_p310
--extras all --kernel --yes"` does the same without questions.

The browser page `aws-analyzer serve` opens is written in TypeScript and Preact, in [`web/`](web/). Changing it needs
Node.js 20.19 or newer: `make web` installs web/'s pinned packages, checks them (types, Biome, Vitest) and builds the
page into `src/aws_analyzer/server/static/dist/`. Commit `dist/` with your change, since users install it without
Node; the tests fail while it's older than `web/`. Nothing else needs Node. `tests/test_web_page.py` drives the page in
a real browser; it skips until you run `python -m playwright install chromium` once.

`make clean` removes what these tasks built in the checkout (`.local-check/`, `.agent-lab/`, `dist/`, `build/`, `site/`,
`web/node_modules/`, the test and lint caches and `__pycache__/` folders); `make clean ARGS="--all"` also removes the sandbox's Pyodide files from
`~/.cache/aws-analyzer`, and `ARGS="--dry-run"` says what it would remove, and how much, without removing it. It
never uninstalls from the environments `install-env` installed into, or deletes files saved beside your notebooks: it
prints how to do those yourself.

## How the code is laid out

[CLAUDE.md](CLAUDE.md) is the full guide to the code and its conventions. It's written for Claude Code, but it reads
just as well for people. The rules that matter most:

- **One module per service, sharing one kit.** Each service is one module in
  [`src/aws_analyzer/`](src/aws_analyzer/), and services never import each other. Code they all need lives once in
  [`src/aws_analyzer/_kit/`](src/aws_analyzer/_kit/) (`human_size`, `_require`, the render blocks and the
  renderer, ...): import it from there, never copy it (a check fails on a copy). A service's own block registers how
  it's drawn with `@_draws`. Each service's View and analyzer build on `_kit`'s base classes (`_BaseView`,
  `_BaseAnalyzer`), which bring `help()`, progress bars and the error notes. What the two Bedrock modules share
  (prices, models, passages, filters, the answer's markdown) lives once in
  [`src/aws_analyzer/_bedrock/`](src/aws_analyzer/_bedrock/), which only they import. The notebook windows (the
  explorers and the chat) build on what [`_kit/window.py`](src/aws_analyzer/_kit/window.py) gives them: the error
  guard for clicks, reading AWS in the background, the searchable picker and the full-width rows.
- **Only boto3 and the standard library at import time.** pandas, pyarrow, IPython and the file readers are
  imported inside the function that needs them, through `_require(...)`, so a missing package becomes a note that
  says what to install.
- **Read-only against AWS.** Nothing writes to a bucket, table or knowledge base, or stops or deletes anything.
  Reports show the command to run instead. A new AWS call needs its read-only IAM permission listed in README.md.
  On the notebook's disk, the only things deleted are what `clean_downloads()` removes from s3's downloads folder and
  what `aws_analyzer.clean_up()` removes: folders aws-analyzer made and marked, its cache, and charts when named.
- **Python 3.11 and up**, with pandas 2 and 3 both supported.
- **Reports help someone decide what to do.** The answer comes first, findings say what's wrong, what it costs and
  what to run next, and errors become a short note instead of a traceback. CLAUDE.md's "Product goal" section has
  the details, and the existing commands are the examples to follow.

## Make a change

1. Branch from `main`.
2. Add or update tests in [`tests/`](tests/): pure functions directly, AWS calls with moto (or botocore's
   `Stubber` or a fake client for Bedrock, SageMaker Studio, OpenSearch Serverless and the few Lambda reads moto
   doesn't cover; [`tests/fake_opensearch.py`](tests/fake_opensearch.py) stands in for OpenSearch's REST API).
3. Update the docs for anything a user would notice: the service's section in [README.md](README.md) and its guide
   in [`docs/`](docs/).
4. Add a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), in the group it belongs to (Added, Changed,
   Fixed, Removed). Keep it short: the service's emoji and a bold headline of a few words, then at most three
   one-line points (what you can do now, the call, how to turn it off). Leave out changes users never see (tests,
   CI, refactors).

   ```markdown
   - 🪣 **S3: previews Avro files** ([#12](https://github.com/utkarsh5026/aws-analyzer/pull/12))
     - `ui.preview("s3://bucket/events.avro")` shows the first rows as a table.
   ```

5. Check that each module still imports with only boto3 (in an environment where only boto3 is installed):

   ```bash
   cd src && for f in aws_analyzer/[!_]*.py; do python -c "import aws_analyzer.$(basename "$f" .py)" && echo "ok: $f"; done
   ```

   With Claude Code, `/check` runs this and everything else CI runs, plus the project's own rule checks.
6. Open a pull request, with screenshots. When it changes `src/aws_analyzer/`, its description's **Screenshots**
   section shows each report or window it touches as a user sees it (Before and After for a change; light mode
   only, no dark-mode pictures), drawn on demo data with `/demo` if you like. The Screenshots check fails without them;
   tick "No screenshots" when nothing a user sees changed. The release notes copy them.
7. CI runs lint and the tests on Python 3.11 to 3.14, imports each analyzer with only boto3,
   builds the package, checks and builds the web page (and that its committed build is current), drives the page in
   Chromium, and builds the
   guide site with `--strict` when `docs/` changes.

## Releases

Maintainers release from `main`. With Claude Code, `/release` does it: it writes the changelog entry, picks the
version, opens the release pull request, and after you confirm, merges it and publishes. By hand:

1. `python .claude/skills/release/release.py status` shows what's on `main` since the last release, and whether
   it's ready.
2. `python .claude/skills/release/release.py bump minor` (or `patch`, or a version) moves the Unreleased entries
   under the new version and sets `__version__` in `src/aws_analyzer/__init__.py`. Merge that through a pull
   request.
3. `gh release create v<version> --target <merge commit> --notes-file <(python .claude/skills/release/release.py notes)`.
   [The Release workflow](.github/workflows/release.yml) builds, checks and uploads it to PyPI.

Before 1.0, a minor version (0.2.0) adds commands or changes what one shows, and a patch (0.1.1) only fixes things.
A version can be uploaded to PyPI only once, even if it's deleted afterwards.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE), like the
rest of the project.
