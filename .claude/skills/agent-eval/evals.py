"""
Asks the agent many questions about demo.py's data and grades the answers, so you can see whether a model (or a change
to the prompt, a tool or the grounding check) works, not just whether it feels right. The questions are in bank/.

    evals.py check                                             is every case winnable? (no model, no key)
    evals.py list [--cases s3]                                 the cases
    evals.py run --model openai:gpt-4.1 --workers 8            every case once, eight at a time
    evals.py run --model openai:gpt-4.1,bedrock:sonnet --repeat 3 --max-cost 20
                                                               two models side by side, stopping at $20
    evals.py run --model bedrock:sonnet --cases s3,trap        an area's cases, and every trap
    evals.py run --wordings all --all-tools                    each question in every wording, every tool on offer
    evals.py run --ask "Which Lambda failed last night?"       your own question, its answer printed
    evals.py run --questions mine.txt                          a file of them: question | fact, fact
    evals.py run --out A.json --resume                         carry on an evaluation that stopped
    evals.py compare before.json after.json                    what a change did
    evals.py report A.json                                     the results as a page to click through

Results are saved after every answer, in agent-evals/ unless --out says where, with an HTML report beside them.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
for folder in (str(ROOT / "src"), str(HERE)):
    if folder not in sys.path:
        sys.path.insert(0, folder)

from bank import find_cases  # noqa: E402
from bank.case import EvalCase  # noqa: E402
from grading import (CaseResult, by_model, compare_lines, overall_change, render, scoreboard,  # noqa: E402
                     summarize, weakest)
from questions import own_questions  # noqa: E402
from report import write_report  # noqa: E402
from runner import Job, ModelSetup, ResultsFile, load_results, plan, run_jobs  # noqa: E402

RESULTS_FOLDER = ROOT / "agent-evals"
_ANSWER_SHOWN = 1500
_REASONS_SHOWN = 200
_NAME_WIDTH = 24
_ERRORS_IN_A_ROW = 8


def _commit() -> str:
    try:
        found = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True,
                               text=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        return ""
    return found.stdout.strip()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _result_line(result: CaseResult, done: int, total: int) -> str:
    mark = "✓" if result.passed else "✗"
    why = "" if result.passed else f"  {'; '.join(result.reasons())[:_REASONS_SHOWN]}"
    return (f"[{done}/{total}] {mark} {result.case} ({result.model}, run {result.run}) {result.tool_calls} calls "
            f"{result.seconds:.1f}s{why}")


def _show(result: CaseResult) -> None:
    """
    A run's question, reasons, tool calls and answer.
    """
    print(f"\n=== {result.case} ({result.model}, run {result.run})\n  question: {result.question}")
    for reason in result.reasons():
        print(f"  {reason}")
    print("  calls: " + ", ".join(result.calls))
    print("  answer: " + result.answer[:_ANSWER_SHOWN].replace("\n", "\n          "))


def _price(text: str) -> tuple[str, tuple[float, float]]:
    """
    'gpt-4.1=2,8' as ('gpt-4.1', (2.0, 8.0)): $ per 1M input and output tokens.
    """
    name, _, amounts = text.partition("=")
    try:
        sent, written = (float(amount) for amount in amounts.split(","))
    except ValueError as error:
        raise argparse.ArgumentTypeError(f"{text!r}: write it as model=input,output, like gpt-4.1=2,8") from error
    return name, (sent, written)


class _Limits:
    """
    When to stop asking: what the answers have cost so far against --max-cost, and a model that only gives errors (a
    wrong key, a spent quota), which would fail every question left.
    """

    def __init__(self, most: float | None):
        self.most = most
        self.spent = 0.0
        self.unknown = ""
        self.errors_in_a_row = 0

    def add(self, result: CaseResult) -> None:
        """
        Counts a result; one that answered at an unknown cost is remembered, since a limit can't be kept without it.
        """
        self.spent += result.cost or 0.0
        self.errors_in_a_row = self.errors_in_a_row + 1 if result.error else 0
        if result.cost is None and not result.error:
            self.unknown = result.model

    def is_over(self) -> bool:
        """
        Whether to stop asking.
        """
        if self.errors_in_a_row >= _ERRORS_IN_A_ROW:
            return True
        return self.most is not None and (bool(self.unknown) or self.spent >= self.most)

    def why(self) -> str:
        """
        Why it stopped, and how to go on.
        """
        if self.errors_in_a_row >= _ERRORS_IN_A_ROW:
            return (f"the last {self.errors_in_a_row} all ended in an error (see above): once it's fixed, add --resume "
                    "to carry on")
        if self.unknown:
            return (f"what {self.unknown} costs isn't known, so --max-cost can't be kept: give its price with "
                    "--price model=input,output ($ per 1M tokens), or leave --max-cost out")
        return f"it reached --max-cost (${self.spent:.2f} spent): raise it and add --resume to carry on"


def _asked_cases(args: argparse.Namespace) -> list[EvalCase]:
    """
    What to ask: your own questions when there are any, with the bank's cases only when --cases names some too.
    """
    own = own_questions(args.ask or [], args.questions)
    return own + (find_cases(args.cases) if args.cases or not own else [])


def _open_results(args: argparse.Namespace, models: dict[str, str]) -> ResultsFile:
    """
    The file the results go in, with what --resume found there already.
    """
    path = args.out or RESULTS_FOLDER / f"{datetime.now(timezone.utc):%Y-%m-%d-%H%M%S}.json"
    header = {"model": ", ".join(models.values()), "when": _now(), "commit": _commit(), "repeat": args.repeat,
              "all_tools": args.all_tools}
    results = ResultsFile(path, header)
    if args.resume and path.exists():
        print(f"{results.resume()} finished answers kept from {path}")
    elif path.exists():
        raise ValueError(f"{path} is there already: add --resume to carry it on, or name another file")
    return results


def _ask_all(jobs: list[Job], setup: ModelSetup, results: ResultsFile, args: argparse.Namespace) -> None:
    """
    Asks every job, a line each as it's answered, saving each one.
    """
    limits = _Limits(args.max_cost)
    done = 0
    for result in run_jobs(jobs, setup, workers=args.workers, should_stop=limits.is_over):
        done += 1
        results.add(result)
        limits.add(result)
        print(_result_line(result, done, len(jobs)), flush=True)
        if args.show and not result.passed or result.case.startswith("ask-"):
            _show(result)
    if done < len(jobs):
        print(f"\nStopped with {len(jobs) - done} questions not asked: {limits.why()}")


def _print_results(results: list[CaseResult]) -> None:
    models = by_model(results)
    if len(models) == 1:
        print("\n" + render(summarize(results)))
    print("\n" + scoreboard(results))
    failed = weakest(results)
    if failed:
        print("\nWhere it fails most:\n  " + "\n  ".join(failed))
    errors = sum(bool(result.error) for result in results)
    if errors:
        print(f"\n{errors} ended in an error, not an answer (a rate limit? lower --workers): --resume asks them again")


def run(args: argparse.Namespace) -> int:
    """
    The run command: every case asked with every model, a line each as it finishes, then the scores; the results as
    JSON for compare and --resume, and as an HTML page.
    """
    cases = _asked_cases(args)
    setup = ModelSetup(tuple(spec.strip() for spec in args.model.split(",")), args.profile, args.region,
                       dict(args.price or []))
    models = {spec: choice.label for spec, choice in setup.pick().items()}
    results = _open_results(args, models)
    planned = plan(cases, models, repeat=args.repeat, every_wording=args.wordings == "all", all_tools=args.all_tools)
    jobs = [job for job in planned if job.key not in results.finished()]
    print(f"{len(jobs)} questions to ask ({len(cases)} cases, {', '.join(models.values())}), {args.workers} at a time",
          flush=True)
    _ask_all(jobs, setup, results, args)

    if results.results:
        _print_results(results.results)
        page = results.path.with_suffix(".html")
        write_report(page, results.header, results.results)
        print(f"\nresults: {results.path}\nreport:  {page}")
    return 0


def check(args: argparse.Namespace) -> int:
    """
    The check command: every case played by a stand-in that makes the case's own calls and gives its own right answer;
    exits 1 when one doesn't pass, since then no model could.
    """
    import os

    from standin import can_be_checked, check_cases
    from world import FAKE_AWS

    os.environ.update(FAKE_AWS)
    os.environ.pop("AWS_PROFILE", None)
    cases = find_cases(args.cases)
    results = []
    for result in check_cases(cases, all_tools=args.all_tools):
        results.append(result)
        if not result.passed:
            _show(result)
    skipped = [case.name for case in cases if not can_be_checked(case)]
    passed = sum(result.passed for result in results)
    print(f"{passed}/{len(results)} cases can be passed" + (f" (not played: {', '.join(skipped)})" if skipped else ""))
    return 0 if passed == len(results) else 1


def _pairs(before: list[CaseResult], after: list[CaseResult]) -> list[tuple[str, list[CaseResult], list[CaseResult]]]:
    """
    What to compare: each model in both files with itself, or, when each file holds one model, those two.
    """
    old, new = by_model(before), by_model(after)
    shared = [model for model in new if model in old]
    if shared:
        return [(model, old[model], new[model]) for model in shared]
    if len(old) == len(new) == 1:
        [(was, old_runs)], [(now, new_runs)] = old.items(), new.items()
        return [(f"{was} → {now}", old_runs, new_runs)]
    raise ValueError("The two files have no model in common")


def compare(args: argparse.Namespace) -> int:
    """
    The compare command: two results files case by case, per model; exits 1 when a case passed fewer runs than before.
    """
    before_header, before = load_results(args.before)
    after_header, after = load_results(args.after)
    for name, header in (("before", before_header), ("after", after_header)):
        print(f"{name + ':':<8}{header.get('model')} at {header.get('commit') or '?'} ({header.get('when')})")
    any_worse = False
    for model, old, new in _pairs(before, after):
        lines, worse = compare_lines(summarize(old), summarize(new))
        any_worse = any_worse or worse
        print(f"\n{model}\n" + "\n".join(lines))
        print("\n" + overall_change(old, new))
        print(render(summarize(new)).splitlines()[-1])
    return 1 if any_worse else 0


def report(args: argparse.Namespace) -> int:
    """
    The report command: a results file as an HTML page, beside it unless --out says where.
    """
    header, results = load_results(args.results)
    page = args.out or args.results.with_suffix(".html")
    write_report(page, header, results)
    _print_results(results)
    print(f"\nreport: {page}")
    return 0


def list_cases(args: argparse.Namespace) -> int:
    """
    The list command: each case's name, area, kind and what it tests.
    """
    cases = find_cases(args.cases)
    for case in cases:
        print(f"{case.name:<{_NAME_WIDTH}} {case.area:<14} {case.kind:<5} {case.about}")
    print(f"\n{len(cases)} cases, {sum(len(case.wordings()) for case in cases)} wordings")
    return 0


def _positive(text: str) -> int:
    number = int(text)
    if number < 1:
        raise argparse.ArgumentTypeError("at least 1")
    return number


def _add_run_options(asking: argparse.ArgumentParser) -> None:
    asking.add_argument("--model", default="", help="'openai:gpt-4.1', 'bedrock:sonnet', 'demo', ..., or several, "
                                                    "comma-separated (default: the environment's)")
    asking.add_argument("--repeat", type=_positive, default=1, help="runs per case: models vary, so 3+ to compare")
    asking.add_argument("--wordings", choices=("one", "all"), default="one", help="ask each case in every wording")
    asking.add_argument("--workers", type=_positive, default=4, help="questions asked at a time (default 4)")
    asking.add_argument("--ask", action="append", metavar="QUESTION", help="your own question; can be given again")
    asking.add_argument("--questions", type=Path, help="a file of your own: question | fact, fact (a line each)")
    asking.add_argument("--max-cost", type=float, metavar="USD", help="ask nothing more once this much is spent")
    asking.add_argument("--price", type=_price, action="append", metavar="MODEL=IN,OUT",
                        help="$ per 1M tokens, for a model whose list price isn't known; can be given again")
    asking.add_argument("--out", type=Path, help="the results file (default: agent-evals/<time>.json)")
    asking.add_argument("--resume", action="store_true", help="keep --out's finished answers and ask the rest")
    asking.add_argument("--show", action="store_true", help="print each failed run's reasons, calls and answer")
    asking.add_argument("--profile", help="with a bedrock: model, the AWS profile to call it with")
    asking.add_argument("--region", help="with a bedrock: model, its region (default us-east-1)")


def _parser() -> argparse.ArgumentParser:
    intro, _, rest = (__doc__ or "").strip().partition("\n\n")
    parser = argparse.ArgumentParser(description=intro, epilog=rest,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)

    def add(name: str, handler: Callable[[argparse.Namespace], int], about: str) -> argparse.ArgumentParser:
        command = commands.add_parser(name, help=about)
        command.set_defaults(handler=handler)
        return command

    asking = add("run", run, "ask the cases and grade the answers")
    checking = add("check", check, "play every case with a stand-in model: is each one winnable?")
    listing = add("list", list_cases, "the cases")
    for command in (asking, checking, listing):
        command.add_argument("--cases", default="", help="case names, areas (s3, lambda, mixed, ...) or kinds (fact, "
                                                         "trap), comma-separated (default: all)")
    for command in (asking, checking):
        command.add_argument("--all-tools", action="store_true",
                             help="every service's tools and data for each case, as AgentView() has")
    _add_run_options(asking)
    comparing = add("compare", compare, "two results files, case by case")
    comparing.add_argument("before", type=Path)
    comparing.add_argument("after", type=Path)
    reporting = add("report", report, "a results file as an HTML page")
    reporting.add_argument("results", type=Path)
    reporting.add_argument("--out", type=Path, help="where to write it (default: beside the results)")
    return parser


def main(argv: list[str] | None = None) -> int:
    """
    Runs one command; what's wrong with its arguments is said in a line, not a traceback.
    """
    args = _parser().parse_args(argv)
    started = time.monotonic()
    try:
        code = args.handler(args)
    except (ValueError, FileNotFoundError) as error:
        print(error, file=sys.stderr)
        return 2
    if args.command in ("run", "check"):
        print(f"({time.monotonic() - started:.0f}s)")
    return code


if __name__ == "__main__":
    sys.exit(main())
