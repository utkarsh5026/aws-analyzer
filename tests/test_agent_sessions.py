"""
Several conversations with the agent at once (agent/sessions/): which wait and which work, stopping, deleting and
pausing one without touching the others, the day's limit, and that agents made beside one another share no state. The
board's tests hold toy agents with a threading.Event, so nothing depends on timing.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import date
from types import SimpleNamespace

import pytest

from aws_analyzer._kit.errors import _Hint
from aws_analyzer.agent import AgentAnswer
from aws_analyzer.agent.sessions import (DayBook, DayLimitReached, SessionBoard, SessionBusy, SessionGone,
                                         SessionLimits, SessionProblem, Turn, agent_beside)
from aws_analyzer.agent.sessions.models import SessionState, can_follow
from test_agent import aws, calls, make, says, scripted, seeded  # noqa: F401 - aws and seeded are fixtures

WAIT_SECONDS = 10


class Listener:
    """
    Records what a question's follower is told, and lets a test wait for its start and end.
    """

    def __init__(self) -> None:
        self.told: list[str] = []
        self.has_started = threading.Event()
        self.has_ended = threading.Event()

    def accepted(self, turn: Turn) -> None:
        self.told.append("accepted")

    def started(self, turn: Turn) -> None:
        self.told.append("started")
        self.has_started.set()

    def ended(self, turn: Turn) -> None:
        self.told.append("ended")
        self.has_ended.set()


@dataclass
class ToyCore:
    history: list = field(default_factory=list)
    waiting: list = field(default_factory=list)


def _toy_view() -> SimpleNamespace:
    return SimpleNamespace(core=ToyCore())


@dataclass
class Asked:
    """
    A question on a board, held until `release` is set.
    """

    turn: Turn
    listener: Listener
    release: threading.Event

    @property
    def session(self):
        return self.turn.session

    def finish(self) -> None:
        self.release.set()
        assert self.listener.has_ended.wait(WAIT_SECONDS)


def _ask(board: SessionBoard, question: str = "Why?", *, session=None, cost: float | None = 0.5, pauses: bool = False,
         resuming: bool = False) -> Asked:
    release, listener = threading.Event(), Listener()

    def run(view) -> AgentAnswer:
        release.wait(WAIT_SECONDS)
        if resuming:
            answer = view.core.history[-1]
        else:
            answer = AgentAnswer(question, text="Because.", input_tokens=900, output_tokens=100)
            view.core.history.append(answer)
        answer.cost = cost
        view.core.waiting = [object()] if pauses else []
        answer.calls = [SimpleNamespace(waiting=object())] if pauses else []
        return answer

    turn = Turn(session or board.new_session(question), question, run, listener, is_resuming=resuming)
    board.submit(turn)
    return Asked(turn, listener, release)


def test_which_state_may_follow_which():
    assert can_follow(SessionState.WORKING, SessionState.NEEDS_YOU)
    assert can_follow(SessionState.DONE, SessionState.QUEUED)
    assert not can_follow(SessionState.DONE, SessionState.WORKING)
    assert not can_follow(SessionState.NEEDS_YOU, SessionState.DONE)


def test_the_fourth_question_waits_for_a_place_and_then_starts():
    board = SessionBoard(_toy_view)
    working = [_ask(board, f"Question {number}") for number in range(3)]
    fourth, fifth = _ask(board, "Question 4"), _ask(board, "Question 5")

    assert [asked.session.state for asked in working] == ["working"] * 3
    assert [fourth.session.state, fifth.session.state] == ["queued"] * 2
    assert [board.ahead_of(fourth.session), board.ahead_of(fifth.session)] == [0, 1]
    assert fourth.listener.told == ["accepted"]

    working[1].finish()

    assert fourth.listener.has_started.wait(WAIT_SECONDS)
    assert working[1].session.state == "done"
    assert working[0].session.state == "working" and fifth.session.state == "queued"
    for asked in (working[0], working[2], fourth, fifth):
        asked.finish()


def test_a_session_answers_one_question_at_a_time_and_goes_on_after():
    board = SessionBoard(_toy_view)
    first = _ask(board, "Which Lambda failed?")

    with pytest.raises(SessionBusy, match="still answering"):
        _ask(board, "And why?", session=first.session)
    first.finish()
    _ask(board, "And why?", session=first.session).finish()

    assert [answer.question for answer in first.session.answers] == ["Which Lambda failed?", "And why?"]
    assert first.session.title == "Which Lambda failed?"


def test_a_session_that_needs_you_gives_its_place_back():
    board = SessionBoard(_toy_view, SessionLimits(at_once=1))
    paused, waiting = _ask(board, "Big one", pauses=True), _ask(board, "Small one")

    paused.finish()

    assert paused.session.state == "needs_you"
    assert waiting.listener.has_started.wait(WAIT_SECONDS)
    with pytest.raises(SessionProblem, match="waiting for your choice"):
        _ask(board, "Something else", session=paused.session)
    resumed = _ask(board, "Big one", session=paused.session, resuming=True)
    assert resumed.session.state == "queued"
    waiting.finish()
    resumed.finish()
    assert resumed.session.state == "done"
    assert len(resumed.session.answers) == 1


def test_stopping_a_queued_question_ends_it_at_once_and_leaves_the_others():
    board = SessionBoard(_toy_view, SessionLimits(at_once=1))
    working, queued = _ask(board, "First"), _ask(board, "Second")

    board.stop_turn(queued.turn)

    assert queued.listener.told == ["accepted", "ended"]
    assert queued.session.state == "stopped"
    assert (queued.session.unanswered, queued.session.problem) == ("Second", "Stopped before it started.")
    assert working.session.state == "working" and not working.turn.stop.is_set()
    working.finish()


def test_stopping_a_queued_choice_keeps_it_waiting_for_you():
    board = SessionBoard(_toy_view, SessionLimits(at_once=1))
    paused = _ask(board, "Big one", pauses=True)
    paused.finish()
    working = _ask(board, "Other")
    resumed = _ask(board, "Big one", session=paused.session, resuming=True)

    board.stop_turn(resumed.turn)

    assert paused.session.state == "needs_you"
    working.finish()


def test_deleting_a_working_session_stops_it_and_it_doesnt_come_back():
    board = SessionBoard(_toy_view)
    asked, other = _ask(board, "First"), _ask(board, "Second")

    board.delete(asked.session.id)

    assert asked.turn.stop.is_set() and not other.turn.stop.is_set()
    asked.finish()
    assert [session.title for session in board.all()] == ["Second"]
    with pytest.raises(SessionGone):
        board.get(asked.session.id)
    with pytest.raises(SessionGone):
        _ask(board, "More", session=asked.session)
    assert board.spent.usd == 0.5
    other.finish()


def test_the_days_limit_stops_new_questions_but_not_a_choice():
    board = SessionBoard(_toy_view, SessionLimits(usd_per_day=1.0))
    paused = _ask(board, "One", cost=0.6, pauses=True)
    paused.finish()
    _ask(board, "Two", cost=0.6).finish()

    with pytest.raises(DayLimitReached, match=r"\$1\.20.*\$1\.00 a day"):
        _ask(board, "Three")
    assert len(board.all()) == 2
    _ask(board, "One", cost=0.7, session=paused.session, resuming=True).finish()
    assert board.spent.usd == pytest.approx(1.3)

    board.set_day_limit(5)
    _ask(board, "Three").finish()


@pytest.mark.parametrize("usd", [0, -1, float("inf"), float("nan")])
def test_a_days_limit_that_isnt_an_amount_is_refused(usd):
    with pytest.raises(SessionProblem, match="above 0"):
        SessionBoard(_toy_view).set_day_limit(usd)


def test_a_model_without_a_price_is_held_to_tokens():
    board = SessionBoard(_toy_view, SessionLimits(tokens_per_day=1_000))
    _ask(board, "One", cost=None).finish()

    with pytest.raises(DayLimitReached, match="1,000 tokens"):
        _ask(board, "Two")


def test_a_new_day_starts_from_nothing():
    days = [date(2026, 12, 26)]
    book = DayBook(lambda: days[-1])
    book.note("a:1", AgentAnswer("q", cost=9.0))
    assert book.spent.usd == 9.0
    days.append(date(2026, 12, 27))
    assert book.spent.usd == 0


def test_an_agent_that_cant_be_made_says_why_and_can_be_tried_again():
    views = iter([_Hint("Set up a model first."), None])

    def make_view():
        problem = next(views)
        if problem is not None:
            raise problem
        return _toy_view()

    board = SessionBoard(make_view)
    failed = _ask(board, "Why?")
    failed.finish()
    assert (failed.session.state, failed.session.problem) == ("failed", "Set up a model first.")
    assert failed.session.unanswered == "Why?"

    _ask(board, "Why?", session=failed.session).finish()

    assert (failed.session.state, failed.session.unanswered) == ("done", "")


@pytest.mark.usefixtures("seeded")
def test_agents_side_by_side_keep_their_calls_counts_and_conversations_apart():
    """
    Two twins asked together, their tool calls overlapping, each count what the same question counts asked alone.
    """
    def answering(tool: str):
        return make(scripted(calls((tool, {})), says("Done.")), findings=False, verify=False)

    alone = {tool: agent_beside(answering(tool)).ask("Go") for tool in ("function_health", "find_functions")}
    together = threading.Barrier(2)
    twins = {tool: agent_beside(answering(tool)) for tool in alone}
    answers = {}

    def ask(tool: str) -> None:
        together.wait(WAIT_SECONDS)
        answers[tool] = twins[tool].ask("Go")

    threads = [threading.Thread(target=ask, args=(tool,)) for tool in twins]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(WAIT_SECONDS)

    for tool, answer in answers.items():
        assert [call.name for call in answer.calls] == [tool]
        assert answer.aws_calls == alone[tool].aws_calls and answer.aws_calls
        assert len(twins[tool].history) == 1


@pytest.mark.usefixtures("seeded")
def test_a_twin_answers_as_its_agent_does():
    agent = make(scripted(), findings=False, notes="prod is 1111", interrupt_on=["function_logs"], subagents=True)

    twin = agent_beside(agent)

    assert sorted(kit.name for kit in twin.toolkits) == sorted(kit.name for kit in agent.toolkits)
    assert sorted(twin.instructions().splitlines()) == sorted(agent.instructions().splitlines())
    assert (twin.model, twin.budget, twin.interrupt_on) == (agent.model, agent.budget, agent.interrupt_on)
    assert twin.thread != agent.thread and twin._guard is not agent._guard
    assert twin.mcp_kit.hub is agent.mcp_kit.hub
    assert twin.toolkit("lambda").analyzer is not agent.toolkit("lambda").analyzer
