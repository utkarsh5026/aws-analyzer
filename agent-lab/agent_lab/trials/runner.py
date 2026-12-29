"""
A trial from start to end (TrialRunner): the facts read, questions written, each one asked as soon as it's ready with
several answered side by side, and each answer marked as soon as it's in. Everything is told to a listener as it
happens (TrialEvent), from whichever thread it happens on.
"""

from __future__ import annotations

import queue
import random
import threading
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, replace
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError

from aws_analyzer._kit.errors import _aws_refusal
from aws_analyzer.agent.analyzer import AgentAnalyzer
from aws_analyzer.agent.answers import AgentAnswer, AgentStep
from aws_analyzer.agent.grounding import check_grounding
from .apigateway_facts import read_apigateway_facts
from .bedrock_kb_facts import read_bedrock_kb_facts
from .diagnosis import Slip, diagnose, full_text
from .dynamodb_facts import read_dynamodb_facts
from .facts import FactSheet, moved_facts
from .helper import Helper, TrialProblem, agent_like
from .lambda_facts import read_lambda_facts
from .marking import RIGHT, Mark, check_marker, mark_answer, rests_on_moving, undecided
from .questions import QuestionWriter, TrialQuestion, plan_slots
from .s3_facts import read_s3_facts
from .stepfunctions_facts import read_stepfunctions_facts

FACT_READERS: dict[str, Callable[..., FactSheet]] = {"lambda": read_lambda_facts, "s3": read_s3_facts,
                                                 "stepfunctions": read_stepfunctions_facts,
                                                 "apigateway": read_apigateway_facts, "dynamodb": read_dynamodb_facts,
                                                 "bedrock_kb": read_bedrock_kb_facts}
MOST_QUESTIONS = 100
MOST_SIDE_BY_SIDE = 6
MARKER_CHECKED_ON = 2
ERRORS_IN_A_ROW = 3
SHEETS_READ_AGAIN = 10


@dataclass(frozen=True)
class TrialPlan:
    """
    What to run: the service, how many questions, how many are answered at once, and the most the models may cost in
    USD (None for no limit; it can only be kept when the model's prices are known). `seed` picks the same slots again.
    """

    service: str = "lambda"
    questions: int = 8
    side_by_side: int = 3
    usd: float | None = None
    seed: int | None = None

    def __post_init__(self) -> None:
        if self.service not in FACT_READERS:
            raise ValueError(f"There are no trials for {self.service!r} yet: pick one of {', '.join(FACT_READERS)}.")
        if not 1 <= self.questions <= MOST_QUESTIONS:
            raise ValueError(f"Ask between 1 and {MOST_QUESTIONS} questions.")
        if not 1 <= self.side_by_side <= MOST_SIDE_BY_SIDE:
            raise ValueError(f"Answer between 1 and {MOST_SIDE_BY_SIDE} questions at once.")
        if self.usd is not None and self.usd <= 0:
            raise ValueError("The most a trial may cost must be over $0.")


@dataclass(frozen=True)
class TrialEvent:
    """
    Something that happened, and what it's about:

        reading      text: what's being read from AWS
        facts        sheet: the FactSheet the questions are written from
        writing      count: how many questions are being written
        turned_down  refused: a question that didn't check out, and why (TurnedDown)
        question     question: a question that did (TrialQuestion)
        asking       number: the agent starts on that question
        step         number, step: what the agent does on it (AgentStep)
        answered     number, answer (AgentAnswer), agent, unbacked: what in the answer no tool returned
        marking      number: its answer is being marked
        moved        facts: the ones that say something else, read again since the first time (Fact)
        marked       number, mark (Mark), slips: why it isn't right, when it isn't (Slip)
        diagnosed    number, slips: the same, worked out again once every question's tool calls are in
        marker       check: how the marker did on answers known to be right and wrong (MarkerCheck)
        cost         usd: what the models have cost so far, None when a price isn't known
        limit        text: the trial asks nothing more, and why
    """

    kind: str
    data: dict[str, Any]


class _Enough(Exception):
    """
    The trial asks nothing more: stopped, over its cost, or the agent keeps failing.
    """


def _unbacked(answer: AgentAnswer) -> list[str]:
    """
    The names and numbers in an answer that none of its tool calls returned, as the agent's own check finds them.
    """
    found = check_grounding(answer)
    return [*found.unknown_names, *found.unknown_numbers]


@dataclass(frozen=True)
class _Marked:
    """
    A question whose answer is marked, with why it isn't right as far as it's known.
    """

    question: TrialQuestion
    answer: AgentAnswer
    mark: Mark
    slips: tuple[Slip, ...]


class TrialRunner:
    """
    Runs one trial of an agent (`agent` itself is never asked anything: agent_like() copies of it are). `listener` hears
    each TrialEvent. `helper` writes and marks: the agent's own model unless another agent is given.
    """

    def __init__(self, agent: AgentAnalyzer, plan: TrialPlan, listener: Callable[[TrialEvent], None],
                 *, helper: AgentAnalyzer | None = None, stop: threading.Event | None = None):
        self.agent, self.plan, self._listener = agent, plan, listener
        self.helper = Helper(helper or agent)
        self.stop = stop or threading.Event()
        self._reader = agent_like(agent)
        self._agents: queue.SimpleQueue[AgentAnalyzer] = queue.SimpleQueue()
        self._lock = threading.Lock()
        self._sheet_lock = threading.Lock()
        self._sheet: FactSheet | None = None
        self._later: FactSheet | None = None
        self._read_at = 0.0
        self._times_read_again = 0
        self._answers_cost: float | None = 0.0
        self._errors_in_a_row = 0
        self._answers: dict[int, AgentAnswer] = {}
        self._marked: list[_Marked] = []
        self._is_over = False
        self.problem = ""

    def _tell(self, kind: str, **data: Any) -> None:
        self._listener(TrialEvent(kind, data))

    @property
    def cost(self) -> float | None:
        """
        What the models have cost so far in USD: writing, answering and marking. None when a price isn't known.
        """
        if self._answers_cost is None or self.helper.cost is None:
            return None
        return self._answers_cost + self.helper.cost

    def _read_sheet(self, tell: Callable[[str], None]) -> FactSheet:
        toolkit = self._reader.toolkit(self.plan.service)
        started_at = time.monotonic()
        try:
            sheet = FACT_READERS[self.plan.service](toolkit.analyzer, tell=tell)
        except (ClientError, BotoCoreError) as exc:
            why = _aws_refusal(exc) if isinstance(exc, ClientError) else str(exc)
            raise TrialProblem(f"Couldn't read the account: {why}") from exc
        self._read_at = started_at
        return sheet

    def _sheet_since(self, moment: float) -> FactSheet | None:
        """
        The facts as read at that moment (time.monotonic()) or later: read again when they weren't, since a count over
        the last 24 hours moves from one minute to the next. None when they can't be, or were too often already.
        """
        with self._sheet_lock:
            if self._read_at >= moment:
                return self._later
            if self._times_read_again >= SHEETS_READ_AGAIN:
                return None
            self._times_read_again += 1
            try:
                self._later = self._read_sheet(lambda _text: None)
            except TrialProblem:
                return None
            self._tell("moved", facts=moved_facts(self._sheet, self._later))
            return self._later

    def _end(self, why: str) -> None:
        """
        Asks nothing more, said once.
        """
        with self._lock:
            if self._is_over:
                return
            self._is_over = True
        self._tell("limit", text=why)

    def _check_can_go_on(self) -> None:
        cost = self.cost
        if self.plan.usd is not None and cost is not None and cost >= self.plan.usd:
            self._end(f"The models have cost ${cost:.2f}, the most you allowed is ${self.plan.usd:.2f}: no more "
                      "questions are asked.")
        if self._is_over or self.stop.is_set():
            raise _Enough

    def _count_answer(self, answer: AgentAnswer) -> None:
        """
        Adds what an answer cost, and ends the trial when the agent fails time after time.
        """
        with self._lock:
            is_known = answer.cost is not None and self._answers_cost is not None
            self._answers_cost = self._answers_cost + answer.cost if is_known else None
            self._errors_in_a_row = self._errors_in_a_row + 1 if answer.error else 0
            is_failing = self._errors_in_a_row >= ERRORS_IN_A_ROW
        self._tell("cost", usd=self.cost)
        if is_failing:
            self._end(f"The agent failed {ERRORS_IN_A_ROW} questions in a row, so the rest aren't asked: "
                      f"{answer.error}")

    def _ask(self, agent: AgentAnalyzer, question: TrialQuestion) -> AgentAnswer:
        def on_step(step: AgentStep) -> None:
            self._tell("step", number=question.number, step=step)

        self._tell("asking", number=question.number)
        answer = agent.ask(question.text, new=True, stop=self.stop, on_step=on_step)
        self._count_answer(answer)
        with self._lock:
            self._answers[question.number] = answer
        self._tell("answered", number=question.number, answer=answer, agent=agent, unbacked=_unbacked(answer))
        return answer

    def _mark(self, question: TrialQuestion, answer: AgentAnswer, answered_at: float) -> Mark:
        """
        An answer's marks. One that isn't right over facts that move by themselves is marked again beside those facts
        as they are after the answer, and left undecided when they can't be read again.
        """
        text = full_text(answer)
        if answer.error or not text:
            return Mark(why=answer.error or "The agent gave no answer.")
        mark = mark_answer(self.helper, question, text, self._sheet)
        if mark.verdict == RIGHT or not rests_on_moving(mark, question, self._sheet):
            return mark
        now = self._sheet_since(answered_at)
        if now is None:
            return undecided(mark, question, self._sheet)
        return mark_answer(self.helper, question, text, self._sheet, now)

    def _slips(self, question: TrialQuestion, answer: AgentAnswer, mark: Mark) -> tuple[Slip, ...]:
        """
        Why an answer isn't right, beside what the tools have returned for the other questions so far.
        """
        with self._lock:
            others = [call for number, each in self._answers.items() if number != question.number for call in each.calls]
        return diagnose(question, answer, mark, self._sheet, others)

    def _diagnose_again(self) -> None:
        """
        Works out again why answers aren't right, now that every question's tool calls are in: a value no call had returned
        may have come back for a later question.
        """
        for each in self._marked:
            slips = self._slips(each.question, each.answer, each.mark)
            if slips != each.slips:
                self._tell("diagnosed", number=each.question.number, slips=slips)

    def _try_question(self, question: TrialQuestion) -> None:
        """
        One question from start to end, on a worker thread.
        """
        self._check_can_go_on()
        agent = self._agents.get()
        try:
            answer = self._ask(agent, question)
        finally:
            self._agents.put(agent)
        answered_at = time.monotonic()
        if self.stop.is_set():
            return
        self._tell("marking", number=question.number)
        mark = self._mark(question, answer, answered_at)
        slips = self._slips(question, answer, mark)
        with self._lock:
            self._marked.append(_Marked(question, answer, mark, slips))
        self._tell("marked", number=question.number, mark=mark, slips=slips)
        self._tell("cost", usd=self.cost)

    def _check_marker(self, questions: list[TrialQuestion]) -> None:
        self._check_can_go_on()
        self._tell("marker", check=check_marker(self.helper, questions, self._sheet))
        self._tell("cost", usd=self.cost)

    def _guarded(self, work: Callable[..., None], *args: Any) -> None:
        """
        A worker's work: a problem with the model ends the trial, and is what run() raises.
        """
        try:
            work(*args)
        except _Enough:
            return
        except TrialProblem as exc:
            self.problem = self.problem or str(exc)
            self._end(str(exc))

    def _write_and_ask(self, pool: ThreadPoolExecutor, sheet: FactSheet) -> list[Future]:
        """
        Writes the questions, handing each to a worker as soon as it's checked, and the first few to the marker's own
        test.
        """
        slots = plan_slots(sheet, self.plan.questions, random.Random(self.plan.seed))
        self._tell("writing", count=len(slots))
        written: list[TrialQuestion] = []
        work: list[Future] = []
        writer = QuestionWriter(self.helper, sheet, stop=self.stop,
                                told=lambda refused: self._tell("turned_down", refused=refused))
        for question in writer.write(slots):
            self._tell("question", question=question)
            written.append(question)
            work.append(pool.submit(self._guarded, self._try_question, question))
            if len(written) == MARKER_CHECKED_ON:
                work.append(pool.submit(self._guarded, self._check_marker, list(written)))
            if self._is_over:
                break
        self._tell("cost", usd=self.cost)
        if not written and not self.stop.is_set() and not self._is_over:
            raise TrialProblem(f"{self.helper.model} wrote no question that checked out against the account: try "
                               "again, or have a stronger model write them.")
        return work

    def run(self) -> None:
        """
        Runs the trial; returns once every question is marked, or it was stopped. TrialProblem says why it couldn't go
        on, after the listener has heard everything that did happen.
        """
        sheet = self._sheet = self._read_sheet(lambda text: self._tell("reading", text=text))
        if not sheet.names:
            raise TrialProblem(f"There's nothing to ask about: no {sheet.subject.many} in {sheet.place}.")
        self._tell("facts", sheet=sheet)
        for _ in range(min(self.plan.side_by_side, self.plan.questions)):
            agent = agent_like(self.agent)
            if self.plan.usd is not None and (agent.budget.usd is None or agent.budget.usd > self.plan.usd):
                agent.budget = replace(agent.budget, usd=self.plan.usd)
            self._agents.put(agent)
        with ThreadPoolExecutor(max_workers=self.plan.side_by_side, thread_name_prefix="agent-trial") as pool:
            work: list[Future] = []
            self._guarded(lambda: work.extend(self._write_and_ask(pool, sheet)))
        for done in work:
            done.result()
        self._diagnose_again()
        if self.problem:
            raise TrialProblem(self.problem)
