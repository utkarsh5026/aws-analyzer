"""
The tests a running lab holds: Lab starts them one at a time on a thread of their own, and each TestRun keeps its events
for as many pages as follow it. The newest TESTS_KEPT are kept, until the lab stops.
"""

from __future__ import annotations

import logging
import secrets
import threading
import time
import traceback
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from aws_analyzer._kit.errors import _Hint
from aws_analyzer._kit.fmt import _utcnow
from aws_analyzer.agent import AgentAnalyzer
from aws_analyzer.agent.llm import PROVIDERS, explain_model_error, model_place, no_model_hint, provider_info
from aws_analyzer.agent.model_picks import suggested_models
from aws_analyzer.agent.window.model_panel import form_for, price_text, shown_model

from .events import event_json
from .trials import FACT_READERS, TrialEvent, TrialPlan, TrialProblem, TrialRunner, agent_on
from .trials.runner import MOST_QUESTIONS, MOST_SIDE_BY_SIDE

log = logging.getLogger("agent_lab")
TESTS_KEPT = 20
RUNNING, DONE, STOPPED, FAILED = "running", "done", "stopped", "failed"


@dataclass(frozen=True)
class Service:
    """
    A service as the page's sentence names it: what the questions are about, what of it a model is sent, and whether a
    test reads one region of it or the whole account.
    """

    title: str
    things: str
    sends: str
    is_regional: bool = True

    def as_option(self, key: str, region: str) -> dict[str, str]:
        """
        The service as the page offers it.
        """
        return {"key": key, "title": self.title, "things": self.things, "sends": self.sends,
                "place": region if self.is_regional else "this account"}


SERVICES = {
    "lambda": Service("Lambda", "Lambda functions", "Function names, errors and settings"),
    "s3": Service("S3", "S3 buckets", "Bucket, folder and file names, sizes and settings, but never what's in a file,",
                  is_regional=False),
    "stepfunctions": Service("Step Functions", "Step Functions state machines",
                             "State machine, state and execution names, settings, error messages and the names of an input's "
                             "fields, but not their values,"),
    "apigateway": Service("API Gateway", "API Gateway APIs",
                          "API, route and function names, settings, status codes and error messages, but not who called or "
                          "what they sent,"),
    "dynamodb": Service("DynamoDB", "DynamoDB tables",
                        "Table, index and attribute names, settings, sizes, and the types and key shapes of items, but not "
                        "their values,"),
    "bedrock_kb": Service("Bedrock Knowledge Bases", "Bedrock knowledge bases",
                          "Knowledge base, data source and file names, settings, sync counts and error messages, but not what's "
                          "in the documents,"),
}


class CantTest(ValueError):
    """
    A test, or a model, that can't be used as asked; the message says why.
    """


class LabBusy(RuntimeError):
    """
    A test is running, and the lab runs one at a time.
    """


@dataclass
class TestRun:
    """
    One test: what was asked for, the models, its events so far (each with the seconds since it started) and how many
    answers came to each verdict. `stop` ends it early.
    """

    plan: TrialPlan
    model: str
    marker: str
    id: str = field(default_factory=lambda: secrets.token_urlsafe(6))
    started_at: str = field(default_factory=lambda: _utcnow().isoformat())
    state: str = RUNNING
    verdicts: Counter[str] = field(default_factory=Counter)
    stop: threading.Event = field(default_factory=threading.Event)
    _began: float = field(default_factory=time.monotonic)
    _seconds: float | None = None
    _events: list[dict[str, Any]] = field(default_factory=list)
    _changed: threading.Condition = field(default_factory=threading.Condition)

    @property
    def seconds(self) -> float:
        """
        How long it has run, or ran.
        """
        return round(time.monotonic() - self._began, 2) if self._seconds is None else self._seconds

    def summary(self) -> dict[str, Any]:
        """
        The test as a list shows it.
        """
        return {"id": self.id, "state": self.state, "started_at": self.started_at, "seconds": self.seconds,
                "service": SERVICES[self.plan.service].title, "questions": self.plan.questions,
                "side_by_side": self.plan.side_by_side, "model": self.model, "marker": self.marker,
                "verdicts": dict(self.verdicts)}

    def add(self, kind: str, data: dict[str, Any]) -> None:
        """
        Records an event and wakes whoever waits for one.
        """
        with self._changed:
            self._events.append({"kind": kind, "at": self.seconds, "data": data})
            self._changed.notify_all()

    def hear(self, event: TrialEvent) -> None:
        """
        The runner's listener.
        """
        if event.kind == "marked":
            self.verdicts[event.data["mark"].verdict] += 1
        self.add(event.kind, event_json(event))

    def finish(self, state: str) -> None:
        """
        Ends the test; 'ended' is always its last event.
        """
        self._seconds = self.seconds
        self.state = state
        self.add("ended", {"state": state})

    def events_after(self, count: int, wait: float) -> list[dict[str, Any]]:
        """
        The events past the first `count`, waiting up to `wait` seconds for one while the test runs.
        """
        with self._changed:
            self._changed.wait_for(lambda: len(self._events) > count or self.state != RUNNING, timeout=wait)
            return self._events[count:]


def model_json(agent: AgentAnalyzer) -> dict[str, Any]:
    """
    The model the agent answers with, where what it's sent goes and how it's priced; without one, how to give it one.
    """
    is_ready = bool(agent.provider) or agent.chat_model is not None
    name = shown_model(agent.provider, agent.model or agent.model_id or "")
    return {"is_ready": is_ready, "name": name, "provider": provider_info(agent.provider).title if is_ready else "",
            "place": model_place(agent.provider, name, agent.endpoint) if is_ready else "",
            "price": price_text(agent.provider, agent.model_id or "", agent.prices) if agent.provider else "",
            "hint": "" if is_ready else no_model_hint(agent.model_id or "")}


def _providers_json() -> list[dict[str, Any]]:
    """
    Each provider a model can come from, and what its form asks for.
    """
    shown = []
    for name, info in PROVIDERS.items():
        form = form_for(name)
        shown.append({"name": name, "title": info.title, "key_env": info.key_env, "asks_key": form.key,
                      "asks_endpoint": bool(form.endpoint), "asks_version": form.version,
                      "suggestions": suggested_models(name, info.default, info.example)})
    return shown


class Lab:
    """
    Tests of one agent, which is only ever copied: agent_like() copies of it answer.
    """

    def __init__(self, agent: AgentAnalyzer, *, is_demo: bool = False):
        self.agent, self.is_demo = agent, is_demo
        self.tests: list[TestRun] = []
        self._one_at_a_time = threading.Lock()

    def options(self) -> dict[str, Any]:
        """
        What the page opens with: the model, the saved ones, what a test can be, and the tests so far, newest first.
        """
        services = [SERVICES[key].as_option(key, self.agent.region) for key in FACT_READERS]
        return {"model": model_json(self.agent), "saved_models": self.agent.saved_models.names(),
                "providers": _providers_json(), "is_demo": self.is_demo, "region": self.agent.region,
                "services": services, "most_questions": MOST_QUESTIONS, "most_side_by_side": MOST_SIDE_BY_SIDE,
                "tests": [test.summary() for test in self.tests]}

    def use_model(self, provider: str, model: str, **settings: str | None) -> None:
        """
        Gives the agent a model, saved where aws-analyzer keeps its models; CantTest says why it can't be used.
        """
        if self.is_demo:
            raise CantTest("The demo answers with its scripted model: start the lab without --demo to use a real one.")
        if self._one_at_a_time.locked():
            raise LabBusy("A test is running: change the model once it has ended.")
        try:
            self.agent.use_model(provider, model or None, **settings)
        except (_Hint, ImportError, ValueError) as exc:
            raise CantTest(str(exc)) from exc
        except Exception as exc:  # noqa: BLE001 - any provider's client can raise anything; the user gets it in words
            raise CantTest(explain_model_error(exc, provider)) from exc

    def get(self, test_id: str) -> TestRun | None:
        """
        A test by its ID; None for one the lab doesn't hold.
        """
        return next((test for test in self.tests if test.id == test_id), None)

    def _agent_named(self, saved: str) -> AgentAnalyzer:
        """
        The agent on one of its saved models, '' for the one in use.
        """
        if saved:
            return agent_on(self.agent, saved)
        if not model_json(self.agent)["is_ready"]:
            raise CantTest("The agent has no model yet: give it one first.")
        return self.agent

    def start(self, plan: TrialPlan, *, model: str = "", marker: str = "") -> TestRun:
        """
        Starts a test and returns it at once. `model` and `marker` are saved models' names: what the agent answers with
        ('' for the one in use), and what writes the questions and marks ('' for the agent's).
        """
        try:
            agent = self._agent_named(model)
            helper = agent_on(self.agent, marker) if marker else agent
        except ValueError as exc:
            raise CantTest(str(exc)) from exc
        if not self._one_at_a_time.acquire(blocking=False):
            raise LabBusy("A test is already running: stop it, or wait for it to end.")
        test = TestRun(plan, agent.model, helper.model)
        self.tests = [test, *self.tests][:TESTS_KEPT]
        threading.Thread(target=self._run, args=(test, agent, helper), name=f"test-{test.id}", daemon=True).start()
        return test

    def _run(self, test: TestRun, agent: AgentAnalyzer, helper: AgentAnalyzer) -> None:
        """
        The test, on its own thread; what stops it early becomes a 'problem' event.
        """
        state = FAILED
        try:
            TrialRunner(agent, test.plan, test.hear, helper=helper, stop=test.stop).run()
            state = STOPPED if test.stop.is_set() else DONE
        except TrialProblem as problem:
            test.add("problem", {"text": str(problem)})
        except Exception as exc:  # noqa: BLE001 - the thread's guard: the page gets a sentence, the log the traceback
            log.error("test %s failed:\n%s", test.id, traceback.format_exc())
            test.add("problem", {"text": f"The test stopped with {type(exc).__name__}: {exc}. The details are in the "
                                         "terminal running the lab."})
        finally:
            self._one_at_a_time.release()
            test.finish(state)
