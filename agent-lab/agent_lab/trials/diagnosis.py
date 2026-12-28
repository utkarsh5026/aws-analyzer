"""
Why an answer isn't right: diagnose() follows each point it got wrong or left out from the account (the facts), through
what the agent's tools returned, to what it said, and names the link that broke (a Slip and its cause). No model takes part:
code looks for the values themselves, so a cause can be checked against the places it names. Pure.

The causes, by whose they are:

    the model   made_up       it says a value no tool returned
                misread       its tools returned the right value, and it says another one they returned
                worked_out    no tool returned its value as such, but it could come from what they did return
                other_window  it looked at another stretch of time than the question asks about
                left_out      its tools returned the right value, and it doesn't say it
                wrong_tool    another question's tool call returned the value, and it never made one like it
                no_look       it answered without reading anything
                no_answer     it failed before it answered
    the tools   disagree      they gave the value it says, and the lab read another one from the same account
                not_returned  no tool call in the test returned the value
                read_failed   a call that could have held it failed, was refused or was cut short
    the test    vague         the fact is about a stretch of time the question doesn't name
                marker        the answer seems to say it after all
                unsettled     the marker couldn't back its mark with the answer's words
    nobody yet  untraced      there's no number or name to follow
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, replace

from aws_analyzer.agent import AgentAnswer, ToolCall
from aws_analyzer.agent.grounding import check_grounding

from .facts import Fact, FactSheet
from .marking import FAILED, MISSING, STATED, UNSURE, Mark, PointMark, WrongClaim
from .questions import TrialQuestion
from .values import NAME, NUMBER, Place, Returned, Value, call_hours, missing_from, share_words, values_in, window_hours

CAUSES = ("no_answer", "made_up", "misread", "worked_out", "other_window", "vague", "disagree", "no_look", "read_failed",
          "wrong_tool", "not_returned", "left_out", "untraced", "marker", "unsettled")
_PLACES_SHOWN = 3
_WINDOWS_DIFFER = 0.1


@dataclass(frozen=True)
class Slip:
    """
    One thing an answer got wrong or left out: which point it is (`point`, from 1; 0 for another claim of the answer, whose place
    among them is `claim`), its cause (CAUSES) and that in a sentence (`why`). `truth` and `said` are the values that are true
    and the ones it says instead, `truth_at` and `said_at` where its own tool calls returned them, and `elsewhere` where
    another question's call returned the truth when its own didn't.
    """

    cause: str
    why: str
    point: int = 0
    claim: int = 0
    truth: tuple[str, ...] = ()
    said: tuple[str, ...] = ()
    truth_at: tuple[Place, ...] = ()
    said_at: tuple[Place, ...] = ()
    elsewhere: Place | None = None


@dataclass(frozen=True)
class _Asked:
    """
    What a slip is worked out from: the question and its answer, what its calls returned, and what's true (`says`, resting on
    `facts`).
    """

    question: TrialQuestion
    answer: AgentAnswer
    text: str
    sheet: FactSheet
    returned: Returned
    says: str
    facts: tuple[str, ...]

    @property
    def about(self) -> set[str]:
        """
        The things what's true is about, by name.
        """
        named = self.sheet.named_in(self.says)
        return named or self.sheet.named_in(f"{self.question.about} {self.question.text}")

    @property
    def truth(self) -> list[Value]:
        """
        The values that are true, but for those the question gives away.
        """
        return missing_from(values_in(self.says, self.sheet), values_in(self.question.text, self.sheet))

    @property
    def in_facts(self) -> list[Value]:
        """
        Every value the facts state, those of other things than what's asked too.
        """
        return [value for fact in map(self.sheet.get, self.facts) if fact is not None for value in values_in(fact.says, self.sheet)]

    @property
    def may_move(self) -> bool:
        """
        Whether the facts are counts that change by themselves.
        """
        return any(fact.moves for fact in map(self.sheet.get, self.facts) if fact is not None)

    @property
    def fact_hours(self) -> float | None:
        """
        How many hours back the facts look, None when they don't say, or say different ones.
        """
        found = {window_hours(fact.says) for fact in map(self.sheet.get, self.facts) if fact is not None}
        return found.pop() if len(found) == 1 else None

    def places(self, values: Iterable[Value], sentence: str, returned: Returned | None = None) -> dict[Value, list[Place]]:
        """
        Where the calls returned each value; the ones they didn't have none.
        """
        returned = returned or self.returned
        return {value: returned.places(value, sentence, self.about, may_move=self.may_move) for value in values}


def _listed(values: Iterable[Value]) -> str:
    shown = [value.shown for value in values]
    return shown[0] if len(shown) == 1 else f"{', '.join(shown[:-1])} and {shown[-1]}"


def _first_of(places: dict[Value, list[Place]]) -> tuple[Place, ...]:
    """
    One place per value, the likeliest: a value found in several says no more.
    """
    return tuple(found[0] for found in places.values() if found)[:_PLACES_SHOWN]


def _unbacked(asked: _Asked, quote: str) -> set[str]:
    """
    The names and numbers in a quote that the agent's own check finds no tool returned, nor could give.
    """
    found = check_grounding(replace(asked.answer, text=quote, findings=[]))
    return {*found.unknown_names, *(number.partition(" ")[0] for number in found.unknown_numbers)}


def _made_up(asked: _Asked, said: Iterable[Value], quote: str) -> list[Value]:
    flagged = " ".join(_unbacked(asked, quote))
    return [value for value in said if not asked.returned.anywhere(value)
            and (value.kind != NUMBER or value.shown.partition(" ")[0].rstrip("%") in flagged)]


def _hours_words(hours: float) -> str:
    return f"{hours / 24:g} days" if hours >= 48 else f"{hours:g} hours"


def _other_window(asked: _Asked, said_at: Iterable[Place]) -> tuple[str, str] | None:
    """
    The cause and why when the calls the answer rests on looked at another stretch of time than the facts, else None.
    """
    wanted = asked.fact_hours
    for place in said_at:
        looked = call_hours(place.call)
        if wanted is None or looked is None or abs(looked - wanted) <= _WINDOWS_DIFFER * wanted:
            continue
        looked_words, wanted_words = _hours_words(looked), _hours_words(wanted)
        if window_hours(asked.question.text) is None:
            return "vague", (f"The fact covers the last {wanted_words}, but the question doesn't say so, and the agent read "
                             f"{looked_words}. Both can be right.")
        return "other_window", f"It read the last {looked_words}, and the question is about {wanted_words}."
    return None


def _broken_read(calls: Iterable[ToolCall]) -> str:
    """
    What went wrong with the first call that didn't return all it was asked for, '' when each one did.
    """
    for call in calls:
        if call.refused:
            return f"{call.name} wasn't run ({call.refused})"
        if call.error:
            return f"{call.name} failed: {call.error}"
        if call.coverage.get("cut_short"):
            return f"{call.name} was cut short before it had read everything"
    return ""


def _never_seen(asked: _Asked, truth: list[Value], others: Returned) -> tuple[str, str, Place | None]:
    """
    Why the agent's own calls didn't hold the truth: the cause, why, and where another question's call did.
    """
    listed = _listed(truth)
    broken = _broken_read(asked.answer.calls)
    if broken:
        return "read_failed", f"Nothing it read holds {listed}: {broken}.", None
    elsewhere = _first_of(asked.places(truth, asked.says, others))
    if len(elsewhere) >= min(len(truth), _PLACES_SHOWN):
        return "wrong_tool", (f"None of its calls returned {listed}, but the tools can: {elsewhere[0].call.name} did for another "
                              "question."), elsewhere[0]
    return "not_returned", (f"None of its calls returned {listed}, and neither did any other question's in this test. The "
                            "tools may have no way to say it."), None


def _has_all(places: dict[Value, list[Place]]) -> bool:
    return bool(places) and all(places.values())


def _said_places(asked: _Asked, quote: str, said: Iterable[Value]) -> tuple[Place, ...]:
    """
    Where the values it says are, the places that fit its sentence first.
    """
    fitting = asked.places(said, quote)
    return _first_of({value: found or asked.returned.anywhere(value) for value, found in fitting.items()})


def _wrong_cause(asked: _Asked, quote: str, truth: list[Value], said: list[Value],
                 others: Returned) -> tuple[str, str, Place | None]:
    """
    The cause of a claim that differs from the truth in a value: the cause, why, and where another question's call held
    the truth.
    """
    truth_places, said_places = asked.places(truth, asked.says), {value: asked.returned.anywhere(value) for value in said}
    had_truth = _has_all(truth_places)
    made_up = _made_up(asked, said, quote)
    if made_up:
        rest = f"The right one, {_listed(truth)}, was in what it read." if had_truth else "It didn't have the right one either."
        return "made_up", f"No tool returned {_listed(made_up)}. {rest}", None
    if _has_all(said_places):
        other = _other_window(asked, _said_places(asked, quote, said))
        if other:
            return *other, None
    if had_truth and _has_all(said_places):
        return "misread", f"Its tools returned both {_listed(truth)} and {_listed(said)}, and it took the wrong one.", None
    if not _has_all(said_places):
        source = f"They did return {_listed(truth)}." if had_truth else f"They didn't return {_listed(truth)} either."
        return "worked_out", (f"No tool returned {_listed(said)} as such: it was counted or worked out from what they did "
                              f"return. {source}"), None
    never, _, elsewhere = _never_seen(asked, truth, others)
    if never == "read_failed":
        return never, f"Its tools gave it {_listed(said)}, but {_broken_read(asked.answer.calls)}.", None
    if not missing_from(said, asked.in_facts):
        return "disagree", (f"It repeats what its tools returned, {_listed(said)}. The fact holds that too, but {_listed(truth)} is "
                            "what's asked for: the two mean different things, and the tool doesn't tell them apart."), elsewhere
    return "disagree", (f"It repeats what its tools returned, {_listed(said)}, where the lab read {_listed(truth)} from the same "
                        "account. Either the tool, the fact or what the question means is off."), elsewhere


def _wrong_slip(asked: _Asked, quote: str, others: Returned) -> Slip:
    """
    A claim the account contradicts.
    """
    if not asked.answer.calls:
        return Slip("no_look", "It made no tool call, so nothing in this came from the account.")
    truth, told = asked.truth, values_in(quote, asked.sheet)
    said = missing_from(told, [*values_in(asked.says, asked.sheet), *values_in(asked.question.text, asked.sheet)])
    said = missing_from(said, asked.in_facts) or said
    off = missing_from(truth, told)
    if truth and not off and not said:
        return Slip("marker", f"The words marked wrong do say {_listed(truth)}. Read them yourself.",
                    truth=tuple(value.shown for value in truth), truth_at=_first_of(asked.places(truth, asked.says)))
    if not said or not off:
        return Slip("untraced", "It says otherwise in words, not in a number or a name that can be followed.",
                    truth=tuple(value.shown for value in off), said=tuple(value.shown for value in said),
                    truth_at=_first_of(asked.places(off, asked.says)), said_at=_said_places(asked, quote, said))
    cause, why, elsewhere = _wrong_cause(asked, quote, off, said, others)
    return Slip(cause, why, truth=tuple(value.shown for value in off), said=tuple(value.shown for value in said),
                truth_at=_first_of(asked.places(off, asked.says)), said_at=_said_places(asked, quote, said),
                elsewhere=elsewhere)


def _is_said(asked: _Asked, truth: list[Value]) -> bool:
    """
    Whether one line of the answer holds every value that's true, in words that fit. A name alone isn't enough: an answer
    can name a thing and say something else about it.
    """
    if all(value.kind == NAME for value in truth):
        return False
    return any(not missing_from(truth, values_in(line, asked.sheet)) and share_words(line, asked.says)
               for line in asked.text.splitlines())


def _missing_slip(asked: _Asked, others: Returned) -> Slip:
    """
    A point the answer doesn't state.
    """
    if not asked.answer.calls:
        return Slip("no_look", "It made no tool call, so it had nothing to say this from.")
    truth = asked.truth
    if not truth:
        broken = _broken_read(asked.answer.calls)
        if broken:
            return Slip("read_failed", f"It may never have seen this: {broken}.")
        return Slip("untraced", "This has no number or name that can be followed through its tool calls.")
    shown = tuple(value.shown for value in truth)
    places = asked.places(truth, asked.says)
    if _is_said(asked, truth):
        return Slip("marker", f"A line of the answer does hold {_listed(truth)}. Read it yourself.", truth=shown,
                    truth_at=_first_of(places))
    unseen = [value for value, found in places.items() if not found]
    if not unseen:
        return Slip("left_out", f"Its tools returned {_listed(truth)}, and the answer doesn't mention it.", truth=shown,
                    truth_at=_first_of(places))
    cause, why, elsewhere = _never_seen(asked, unseen, others)
    return Slip(cause, why, truth=shown, truth_at=_first_of(places), elsewhere=elsewhere)


def _point_slip(asked: _Asked, marked: PointMark, others: Returned) -> Slip | None:
    if marked.verdict == STATED:
        return None
    if marked.verdict == UNSURE:
        return Slip("unsettled", "The marker gave no words of the answer that settle this. Read it yourself.")
    return _missing_slip(asked, others) if marked.verdict == MISSING else _wrong_slip(asked, marked.quote, others)


def _truth_of(claim: WrongClaim, fact: Fact, sheet: FactSheet) -> str:
    """
    What's true instead of a wrong claim: the marker's reason when the values in it are the fact's own, which is about the
    claim alone, else the whole fact.
    """
    given = values_in(claim.why, sheet)
    is_backed = given and not missing_from(given, [*values_in(fact.says, sheet), *values_in(claim.quote, sheet)])
    adds = missing_from(given, values_in(claim.quote, sheet))
    return claim.why if is_backed and adds else fact.says


def full_text(answer: AgentAnswer) -> str:
    """
    All an answer says: its text, then its findings.
    """
    return "\n".join([answer.text, *(finding.message for finding in answer.findings)]).strip()


def diagnose(question: TrialQuestion, answer: AgentAnswer, mark: Mark, sheet: FactSheet,
             others: Iterable[ToolCall] = ()) -> tuple[Slip, ...]:
    """
    Why an answer isn't right, a Slip per point not stated and per wrong claim; () for one that is. `others`
    are the tool calls made for the test's other questions.
    """
    if mark.verdict == FAILED:
        return (Slip("no_answer", mark.why),)
    text = full_text(answer)
    own, elsewhere = Returned(answer.calls, sheet), Returned(others, sheet)
    slips = []
    for number, (point, marked) in enumerate(zip(question.points, mark.points, strict=True), 1):
        slip = _point_slip(_Asked(question, answer, text, sheet, own, point.says, point.facts), marked, elsewhere)
        if slip is not None:
            slips.append(replace(slip, point=number))
    for place, claim in enumerate(mark.wrong_claims):
        fact = sheet.get(claim.fact)
        if fact is not None:
            asked = _Asked(question, answer, text, sheet, own, _truth_of(claim, fact, sheet), (fact.key,))
            slips.append(replace(_wrong_slip(asked, claim.quote, elsewhere), claim=place))
    return tuple(slips)
