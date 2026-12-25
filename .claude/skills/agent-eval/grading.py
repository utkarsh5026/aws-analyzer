"""
How an answer is graded (score, into a CaseResult), and how many runs add up: a line per case (summarize, render),
models side by side (scoreboard) and two evaluations compared (compare_lines). Pure: no AWS, no model.
"""

from __future__ import annotations

import math
import re
import statistics
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
for folder in (str(HERE.parents[2] / "src"), str(HERE)):
    if folder not in sys.path:
        sys.path.insert(0, folder)

from bank.case import EvalCase  # noqa: E402

_WIDTH = 22
_AREA_WIDTH = 15
_MODEL_WIDTH = 26
_SURE = 1.96
_REASON_SHOWN = 110


@dataclass
class CaseResult:
    """
    One run of one case, graded.

        facts / facts_total  how many of the case's facts the answer states
        missed               the facts it didn't state (their regexes)
        said_wrong           what it said that a wrong answer says (the text that matched)
        tools_missing        the tools it should have called and didn't (their regexes)
        ungrounded           what check_grounding() flagged in the answer it gave: names, numbers, 'region ...',
                             'none: <sentence>', 'citation [9]'
        cited                the share of its sentences stating a fact that cite a tool call ('[2]'), None when
                             none states one
        rechecked            whether its first draft was sent back to be corrected (verify=True)
        not_summarized       a case that needs its conversation summarized, in which it never was: it tested nothing
        area                 what the case is counted under: its service, or 'mixed'
        model                the model asked, as the report names it
        wording              which of the case's wordings was asked (0: its own), and `question` its text
    """

    case: str
    kind: str
    run: int
    facts: int
    facts_total: int
    missed: list[str] = field(default_factory=list)
    said_wrong: list[str] = field(default_factory=list)
    tools_missing: list[str] = field(default_factory=list)
    tool_calls: int = 0
    max_calls: int = 0
    ungrounded: list[str] = field(default_factory=list)
    rechecked: bool = False
    cited: float | None = None
    error: str = ""
    stopped: str = ""
    seconds: float = 0.0
    cost: float | None = None
    tokens: int = 0
    input_tokens: int = 0
    cache_read_tokens: int = 0
    answer: str = ""
    calls: list[str] = field(default_factory=list)
    not_summarized: bool = False
    area: str = ""
    model: str = ""
    wording: int = 0
    question: str = ""

    def reasons(self) -> list[str]:
        """
        Why the run failed, a line each; empty when it passed.
        """
        found = [f"error: {self.error}"] if self.error else []
        if self.not_summarized:
            found.append("the conversation was never summarized: ask more before the question, or lower its window")
        found += [f"missed: {pattern}" for pattern in self.missed]
        found += [f"said: {text!r}" for text in self.said_wrong]
        found += [f"didn't call: {pattern}" for pattern in self.tools_missing]
        if self.tool_calls > self.max_calls:
            found.append(f"took {self.tool_calls} tool calls (at most {self.max_calls})")
        found += [f"not from the tools: {claim}" for claim in self.ungrounded]
        return found

    @property
    def passed(self) -> bool:
        return not self.reasons()


def _said(answer: Any) -> str:
    """
    Everything the answer states: its text and its findings' messages.
    """
    return "\n".join([answer.text, *(finding.message for finding in answer.findings)])


def _ungrounded(grounding: Any) -> list[str]:
    return [*grounding.unknown_names, *grounding.unknown_numbers,
            *(f"region {region}" for region in grounding.unchecked_regions),
            *(f"none: {none.sentence}" for none in grounding.unbacked_nones),
            *(f"citation {ref}" for ref in grounding.unknown_refs)]


def _wrong_things_said(case: EvalCase, said: str) -> list[str]:
    wrong = []
    for pattern in case.must_not:
        found = re.search(pattern, said, re.I)
        if found:
            wrong.append(found.group(0))
    return wrong


def _whole_cost(answers: list[Any]) -> float | None:
    """
    What a conversation's answers cost together; None when one's cost isn't known.
    """
    costs = [answer.cost for answer in answers]
    return None if None in costs else sum(costs)


def _first_error(answers: list[Any]) -> str:
    return next((answer.error for answer in answers if answer.error), "")


def score(case: EvalCase, answer: Any, *, run: int = 1, earlier: list[Any] | None = None,
          summarized: bool = False) -> CaseResult:
    """
    How an AgentAnswer did on a case: the facts it states, what it said wrong, the tools it missed, its calls and what
    no tool returned. `earlier` are the conversation's answers before it, whose cost, tokens and seconds are added and
    whose errors fail the run; `summarized` is whether the conversation was. Pure: it reads the answers only.
    """
    from aws_analyzer.agent import check_grounding

    said = _said(answer)
    earlier = earlier or []
    answers = [*earlier, answer]
    grounding = check_grounding(answer, earlier)
    missed = [pattern for pattern in case.must if not re.search(pattern, said, re.I)]
    called = [call.name for call in answer.calls if call.refused is None]
    tools_missing = [pattern for pattern in case.tools if not any(re.fullmatch(pattern, name) for name in called)]
    return CaseResult(
        case.name, case.kind, run, facts=len(case.must) - len(missed), facts_total=len(case.must), missed=missed,
        said_wrong=_wrong_things_said(case, said), tools_missing=tools_missing, tool_calls=len(called),
        max_calls=case.max_calls, ungrounded=_ungrounded(grounding), rechecked=answer.recheck is not None,
        cited=grounding.cited,
        error=_first_error(answers), stopped=answer.stopped or "", seconds=round(sum(a.seconds for a in answers), 1),
        cost=_whole_cost(answers), tokens=sum(a.input_tokens + a.output_tokens for a in answers),
        input_tokens=sum(a.input_tokens for a in answers),
        cache_read_tokens=sum(a.cache_read_tokens for a in answers), answer=answer.text,
        calls=[call.call for call in answer.calls], not_summarized=case.window is not None and not summarized,
        area=case.area, question=case.question)


@dataclass
class CaseSummary:
    """
    A case over its runs: how many passed, the share of its facts stated, the runs that said something wrong, and
    the averages of what no tool returned, the share of facts cited (over the runs that stated one), tool calls,
    seconds and cost, and the input tokens its runs sent and how many of them the prompt cache served.
    """

    case: str
    kind: str
    runs: int
    passed: int
    facts: float
    wrong: int
    ungrounded: float
    calls: float
    seconds: float
    cost: float | None
    cited: float | None = None
    input_tokens: int = 0
    cache_read_tokens: int = 0


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _fact_share(result: CaseResult) -> float:
    return result.facts / result.facts_total if result.facts_total else 1.0


def summarize(results: list[CaseResult]) -> list[CaseSummary]:
    """
    Each case's runs, summed up, in the order the cases first appear.
    """
    by_case: dict[str, list[CaseResult]] = {}
    for result in results:
        by_case.setdefault(result.case, []).append(result)
    summaries = []
    for name, runs in by_case.items():
        costs = [r.cost for r in runs if r.cost is not None]
        cited = [r.cited for r in runs if r.cited is not None]
        summaries.append(CaseSummary(
            name, runs[0].kind, len(runs), sum(r.passed for r in runs),
            _mean([_fact_share(r) for r in runs]),
            sum(bool(r.said_wrong) for r in runs), _mean([len(r.ungrounded) for r in runs]),
            _mean([r.tool_calls for r in runs]), _mean([r.seconds for r in runs]),
            sum(costs) if costs else None, _mean(cited) if cited else None,
            sum(r.input_tokens for r in runs), sum(r.cache_read_tokens for r in runs)))
    return summaries


def _money(value: float | None) -> str:
    return f"${value:.3f}" if value is not None else "-"


def _share(value: float | None) -> str:
    return f"{value:.0%}" if value is not None else "-"


def _cache_share(summaries: list[CaseSummary]) -> str:
    """
    How much of what the runs sent the model came from its prompt cache: 'prompt cache served 71% of 482,000 input
    tokens'.
    """
    sent = sum(s.input_tokens for s in summaries)
    cached = sum(s.cache_read_tokens for s in summaries)
    if not sent:
        return "prompt cache: no input tokens counted"
    return f"prompt cache served {cached / sent:.0%} of {sent:,} input tokens"


def render(summaries: list[CaseSummary]) -> str:
    """
    The summaries as a table, then the overall line: cases that passed every run, runs passed, facts stated, runs
    that said something wrong, claims no tool returned per answer, the cost, and the share of input tokens the
    prompt cache served (Bedrock's Claude and Nova, and OpenAI, report it).
    """
    header = f"{'case':<{_WIDTH}} {'kind':<5} {'passed':>7} {'facts':>6} {'wrong':>5} {'ungrnd':>6} {'cited':>5} " \
             f"{'calls':>5} {'secs':>6} {'cost':>8}"
    lines = [header, "-" * len(header)]
    for s in summaries:
        lines.append(f"{s.case:<{_WIDTH}} {s.kind:<5} {f'{s.passed}/{s.runs}':>7} {s.facts:>6.0%} {s.wrong:>5} "
                     f"{s.ungrounded:>6.1f} {_share(s.cited):>5} {s.calls:>5.1f} {s.seconds:>6.1f} "
                     f"{_money(s.cost):>8}")
    runs = sum(s.runs for s in summaries)
    every = sum(s.passed == s.runs for s in summaries)
    costs = [s.cost for s in summaries if s.cost is not None]
    cited = [s.cited for s in summaries if s.cited is not None]
    lines += ["", f"{every}/{len(summaries)} cases passed every run; {sum(s.passed for s in summaries)}/{runs} runs "
                  f"passed; facts {_mean([s.facts for s in summaries]):.0%}; {sum(s.wrong for s in summaries)} runs "
                  f"said something wrong; {_mean([s.ungrounded for s in summaries]):.1f} claims per answer no tool "
                  f"returned; facts cited {_share(_mean(cited) if cited else None)}; cost "
                  f"{_money(sum(costs) if costs else None)}; {_cache_share(summaries)}"]
    return "\n".join(lines)


def _trend(change: float) -> str:
    """
    ▲ for a case that passed more of its runs, ▼ for fewer, a blank for the same.
    """
    if change > 0:
        return "▲"
    return "▼" if change < 0 else " "


def compare_lines(before: list[CaseSummary], after: list[CaseSummary]) -> tuple[list[str], bool]:
    """
    Each case before and after (runs passed, facts, claims no tool returned, calls), marked ▲ better or ▼ worse by
    the share of runs passed, and whether any case got worse.
    """
    old = {s.case: s for s in before}
    lines = [f"{'case':<{_WIDTH}} {'passed':>13} {'facts':>11} {'ungrounded':>11} {'calls':>11}"]
    worse = False
    for s in after:
        was = old.get(s.case)
        if was is None:
            lines.append(f"{s.case:<{_WIDTH}} {'new':>13} {s.facts:>11.0%}")
            continue
        change = s.passed / s.runs - was.passed / was.runs
        worse = worse or change < 0
        mark = _trend(change)
        lines.append(f"{s.case:<{_WIDTH}} {f'{was.passed}/{was.runs} → {s.passed}/{s.runs}':>13} "
                     f"{f'{was.facts:.0%} → {s.facts:.0%}':>11} {f'{was.ungrounded:.1f} → {s.ungrounded:.1f}':>11} "
                     f"{f'{was.calls:.1f} → {s.calls:.1f}':>11} {mark}")
    return lines, worse


def by_model(results: list[CaseResult]) -> dict[str, list[CaseResult]]:
    """
    The runs of each model, in the order the models first appear.
    """
    groups: dict[str, list[CaseResult]] = {}
    for result in results:
        groups.setdefault(result.model, []).append(result)
    return groups


def likely_range(results: list[CaseResult]) -> tuple[float, float]:
    """
    Where the true pass rate probably lies (95% of the time): Wilson's interval, which stays honest for few questions
    (9 of 10 right is 0.60 to 0.98; 90 of 100 is 0.83 to 0.94). It counts different questions, not runs: a question
    asked three times mostly gets the same answer three times, so repeats say little about other questions.
    """
    asked = len({(r.case, r.question) for r in results})
    if not asked:
        return 0.0, 1.0
    rate, square = _mean([r.passed for r in results]), _SURE ** 2
    middle = (rate + square / (2 * asked)) / (1 + square / asked)
    reach = _SURE * math.sqrt(rate * (1 - rate) / asked + square / (4 * asked ** 2)) / (1 + square / asked)
    return max(0.0, middle - reach), min(1.0, middle + reach)


@dataclass
class ModelScore:
    """
    A model over all its runs: how many passed and where its true pass rate probably lies, the share of facts stated,
    the runs that said something wrong or ended in an error, claims per answer no tool returned, the typical seconds
    and the cost per question (None when it isn't known).
    """

    model: str
    runs: int
    passed: int
    low: float
    high: float
    facts: float
    wrong: int
    errors: int
    ungrounded: float
    seconds: float
    cost: float | None

    @property
    def rate(self) -> float:
        """
        The share of runs that passed.
        """
        return self.passed / self.runs if self.runs else 0.0


def score_models(results: list[CaseResult]) -> list[ModelScore]:
    """
    Each model's score, the best pass rate first.
    """
    scores = []
    for model, runs in by_model(results).items():
        passed = sum(r.passed for r in runs)
        costs = [r.cost for r in runs if r.cost is not None]
        scores.append(ModelScore(
            model, len(runs), passed, *likely_range(runs), facts=_mean([_fact_share(r) for r in runs]),
            wrong=sum(bool(r.said_wrong) for r in runs), errors=sum(bool(r.error) for r in runs),
            ungrounded=_mean([len(r.ungrounded) for r in runs]),
            seconds=statistics.median(r.seconds for r in runs), cost=_mean(costs) if costs else None))
    return sorted(scores, key=lambda found: -found.rate)


def verdict(scores: list[ModelScore]) -> str:
    """
    What the evaluation says, in a sentence or two: how often the best model was right, and whether its lead over the
    next one is more than chance.
    """
    if not scores:
        return "Nothing was asked."
    best = scores[0]
    said = (f"{best.model} answered {best.passed} of {best.runs} questions right ({best.rate:.0%}; "
            f"likely {best.low:.0%} to {best.high:.0%} if asked many more).")
    if len(scores) == 1:
        return said
    second = scores[1]
    if second.high >= best.low:
        return (f"{said} Its lead over {second.model} ({second.rate:.0%}) could be chance: ask more questions "
                "(--wordings all) to tell.")
    return f"{said} It beats {second.model} ({second.rate:.0%}) by more than chance."


def _score_line(name: str, cells: list[str]) -> str:
    return f"{name:<{_AREA_WIDTH}}" + "".join(f" {cell[:_MODEL_WIDTH]:>{_MODEL_WIDTH}}" for cell in cells)


def _passed_cell(runs: list[CaseResult]) -> str:
    passed = sum(r.passed for r in runs)
    return f"{passed}/{len(runs)} {passed / len(runs):>4.0%}" if runs else "-"


def areas_of(results: list[CaseResult]) -> list[str]:
    """
    The areas the runs were about, in the order they first appear.
    """
    return list(dict.fromkeys(r.area for r in results))


def scoreboard(results: list[CaseResult]) -> str:
    """
    The models side by side: a line per service with the runs each model passed, one per kind of case, then its facts,
    wrong answers, errors, ungrounded claims, time and cost.
    """
    scores = score_models(results)
    runs = by_model(results)
    header = _score_line("passed", [s.model for s in scores])
    lines = [header, "-" * len(header)]
    lines += [_score_line(area or "-", [_passed_cell([r for r in runs[s.model] if r.area == area]) for s in scores])
              for area in areas_of(results)]
    lines.append("")
    lines += [_score_line(f"{kind}s", [_passed_cell([r for r in runs[s.model] if r.kind == kind]) for s in scores])
              for kind in dict.fromkeys(r.kind for r in results)]
    rows: list[tuple[str, Callable[[ModelScore], str]]] = [
        ("all", lambda s: f"{s.passed}/{s.runs} {s.rate:>4.0%}"),
        ("likely", lambda s: f"{s.low:.0%} to {s.high:.0%}"),
        ("facts stated", lambda s: f"{s.facts:.0%}"),
        ("said wrong", lambda s: str(s.wrong)),
        ("errors", lambda s: str(s.errors)),
        ("made up/answer", lambda s: f"{s.ungrounded:.1f}"),
        ("typical secs", lambda s: f"{s.seconds:.1f}"),
        ("cost/question", lambda s: _money(s.cost)),
    ]
    lines += [_score_line(name, [cell(s) for s in scores]) for name, cell in rows]
    return "\n".join([*lines, "", verdict(scores)])


def weakest(results: list[CaseResult], most: int = 10) -> list[str]:
    """
    The cases that failed most often over every model, worst first, each with its commonest reason: where to look.
    """
    failures: dict[str, list[CaseResult]] = {}
    asked: dict[str, int] = {}
    for result in results:
        asked[result.case] = asked.get(result.case, 0) + 1
        if not result.passed:
            failures.setdefault(result.case, []).append(result)
    ranked = sorted(failures, key=lambda case: (-len(failures[case]) / asked[case], -len(failures[case])))
    lines = []
    for case in ranked[:most]:
        reason = statistics.mode(r.reasons()[0] for r in failures[case])
        lines.append(f"{case:<{_WIDTH}} failed {len(failures[case])}/{asked[case]}  {reason[:_REASON_SHOWN]}")
    return lines


def _pass_rate(results: list[CaseResult]) -> float:
    return _mean([r.passed for r in results])


def overall_change(before: list[CaseResult], after: list[CaseResult]) -> str:
    """
    The pass rate before and after on the cases both asked, and whether the change is more than chance would give.
    """
    shared = {r.case for r in before} & {r.case for r in after}
    [old, new] = [[r for r in runs if r.case in shared] for runs in (before, after)]
    if not shared:
        return "No case is in both files."
    old_range, new_range = likely_range(old), likely_range(new)
    overlap = old_range[0] <= new_range[1] and new_range[0] <= old_range[1]
    meaning = "the likely ranges overlap, so this could be chance" if overlap else "more than chance"
    return (f"overall {_pass_rate(old):.0%} → {_pass_rate(new):.0%} on {len(shared)} cases (likely {old_range[0]:.0%}-"
            f"{old_range[1]:.0%} → {new_range[0]:.0%}-{new_range[1]:.0%}): {meaning}")
