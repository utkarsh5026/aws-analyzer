"""
The four tabs of an API's page that work out what's wrong before, or after, a call fails, as data, each from ApiReads
(api_reads.py: the report, the access log and how the stage is set up, read once and shared) and the pure analysis in
apigateway/analysis/:

    why       WhyPage: where calls stop (gates.py) and why one failed, from what its caller saw (said.py, why.py)
    test      TestSetup: every route, with how far a call would get; `send` calls one that only reads (testing.py)
    checkup   CheckupPage: every route at every check, no call made (checkup.py); `safe_tests` calls the ones that read
    changes   ChangesPage: edits not deployed, how stages differ, what changed when errors began (changes.py)

Only `send` and `safe_tests` send anything to the API, each once per click, and only GET, HEAD and OPTIONS (calling.py's
ApiCaller). The token or key a test is given is used for that call and kept nowhere.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from statistics import median

from .._kit.days import day_end
from .._kit.errors import _Hint
from .._kit.fmt import _utcnow
from .._kit.preflight import JobAccess
from ..apigateway.analysis import changes, checkup, gates, testing, why
from ..apigateway.analysis.answers import changes_answers, checkup_answers, gate_answers, send_answers, why_answers
from ..apigateway.analysis.said import SaidError, from_call, read_error
from ..apigateway.analysis.setup import deploy_command, live_route
from ..apigateway.analysis.testing import CantTest, TestAnswer, TestAsk
from ..apigateway.analysis.try_it import curl_lines
from ..apigateway.calling import ApiCaller
from ..apigateway.models import ApiReport, Call, LambdaRun, Route
from ..apigateway.setup_models import ApiSetup
from .api_reads import ApiReads, LogRead
from .api_tabs import ListedCall, LogState, TabApi, _calls, _listed, _log_state, _tab_api
from .page_parts import PageAnswer, page_answers

REPORT_DAYS = 7
LOG_SINCE = "24h"
FIND_SINCE = "7d"
TRACE_SINCE = "10m"
AT_ONCE = 4
TIMES_MOST = 10
BODY_SHOWN = 20_000


@dataclass
class WhyPage:
    """
    The Why tab: where the log's calls stopped, the errors to pick from, and, once one is picked or pasted, the answer,
    with the call it's about when a request ID named one.
    """

    api: TabApi
    log: LogState
    gates: list[gates.GateStep]
    gates_say: str
    calls: int
    kinds: list[why.ErrorKind]
    routes: list[str]
    answer: why.WhyAnswer | None
    call: ListedCall | None
    answers: list[PageAnswer]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class TestRoute:
    """
    A route as the Test tab offers it: what a call to it needs, whether it's sent or only checked (`cant` says why), how
    far the settings say it would get, how long its calls usually take, and the command that calls it.
    """

    __test__ = False

    key: str
    method: str
    path: str
    params: list[str]
    guard: str
    needs_token: bool
    needs_key: bool
    is_signed: bool
    token_place: str
    function: str
    sends: bool
    cant: str
    url: str
    command: str
    usual_ms: float | None
    gates: list[gates.GateStep]
    verdict: checkup.CheckupVerdict
    answers: list[PageAnswer]


@dataclass
class TestPage:
    """
    The Test tab before anything is sent.
    """

    __test__ = False

    api: TabApi
    routes: list[TestRoute]
    has_log: bool
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class TestResult:
    """
    What came back from one test, or several in a row: the verdict and the gates of the first, its status, headers and
    the start of its body, the kind of error to ask the Why tab about, whether a web page could read it (None when no
    origin was given), and each call's time and status.
    """

    __test__ = False

    route: str
    url: str
    status: int | None
    took_ms: float
    verdict: checkup.CheckupVerdict
    gates: list[gates.GateStep]
    headers: list[list[str]]
    body: str
    size: int
    request_id: str
    kind: str
    is_readable: bool | None
    usual_ms: float | None
    times: list[float]
    statuses: list[int | None]
    times_say: str
    sent_at: datetime


@dataclass
class Traced:
    """
    What a test left behind: its line in the access log (None until CloudWatch has it) and the Lambda run behind it.
    """

    call: ListedCall | None
    run: LambdaRun | None


@dataclass
class CheckupPage:
    """
    The Check-up tab: its verdict, the checks as columns, each route at each, and the ones that may be called for real.
    """

    api: TabApi
    verdict: checkup.CheckupVerdict
    columns: list[checkup.CheckColumn]
    routes: list[checkup.CheckedRoute]
    passing: list[str]
    can_test: list[str]
    answers: list[PageAnswer]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


@dataclass
class SafeTest:
    """
    How one of the check-up's calls went.
    """

    route: str
    check: checkup.Check


@dataclass
class SafeTests:
    """
    Every call the check-up made.
    """

    tests: list[SafeTest]


@dataclass
class ChangesPage:
    """
    The What changed tab: its verdict, calls and server errors a day, the day errors began, what changed (the oldest
    first), the edits waiting to be deployed (`knows_waiting` when what the stage serves could be read) with the command
    that deploys them, and how another stage's routes differ from this one's.
    """

    api: TabApi
    days: int
    until: date | None
    verdict: changes.ChangesVerdict
    daily: list[changes.ErrorDay]
    began: datetime | None
    events: list[changes.ChangeEvent]
    waiting: list[changes.RouteChange]
    knows_waiting: bool
    is_always_live: bool
    deploy: str
    other: str
    differs: list[changes.RouteChange]
    answers: list[PageAnswer]
    read_at: datetime
    errors: dict[str, str] = field(default_factory=dict)


def _usual_ms(calls: list[Call], route: Route) -> float | None:
    """
    How long a route's calls that worked usually take, from the log.
    """
    times = [call.latency_ms for call in calls
             if call.route_key == route.key and not call.failed and call.latency_ms is not None]
    return median(times) if times else None


def _cant_send(report: ApiReport, route: Route, stage: str) -> str:
    """
    Why a route can't be called from here, '' when it can.
    """
    try:
        testing.make_request(report.api, route, stage, testing.safe_ask(route))
    except CantTest as exc:
        return str(exc)
    return ""


def _test_route(report: ApiReport, setup: ApiSetup, route: Route, calls: list[Call]) -> TestRoute:
    stage = report.stage.name if report.stage is not None else ""
    checked = checkup.check_route(setup, route, calls)
    live = live_route(setup, route) or route
    cant = _cant_send(report, live, stage) if stage else "The API has no stage, so there's nothing to call."
    spot = testing.identity_field(live)
    return TestRoute(
        key=route.key, method=testing.send_method(route), path=route.path, params=testing.parameters(route),
        guard=live.auth_kind if live.auth != "none" else "", needs_token=testing.wants_token(live),
        needs_key=live.api_key_required, is_signed=live.auth_type == "AWS_IAM",
        token_place=f"{spot.name} header" if spot.place == "header" else f"{spot.name} in the address",
        function=checked.function, sends=not cant, cant=cant, url=f"{report.api.url(stage)}{route.path}",
        command=curl_lines(report.api, live, stage or None), usual_ms=_usual_ms(calls, route),
        gates=checkup.route_way(setup, checked), verdict=checkup.dry_verdict(checked),
        answers=page_answers(send_answers(live, report.stage)))


def _shown_headers(answer: TestAnswer) -> list[list[str]]:
    """
    The answer's headers, the ones that say something about the call first.
    """
    first = ("content-type", "x-amzn-errortype", "access-control-allow-origin", "x-amzn-requestid", "apigw-requestid")
    ordered = sorted(answer.headers, key=lambda name: (first.index(name) if name in first else len(first), name))
    return [[name, answer.headers[name]] for name in ordered]


class ApiChecks:
    """
    The four tabs (see the module's docstring), over ApiReads.
    """

    def __init__(self, reads: ApiReads) -> None:
        self.reads = reads

    def _read(self, name: str, stage: str, refresh: bool) -> tuple[ApiReport, ApiSetup, LogRead]:
        report = self.reads.report(name, stage=stage, days=REPORT_DAYS, refresh=refresh)
        return report, self.reads.setup(report, refresh=refresh), self.reads.log(report, since=LOG_SINCE, refresh=refresh)

    def _logged(self, report: ApiReport, calls: list[Call], request_id: str, since: str) -> Call | None:
        """
        A call by its request ID: among the calls read already, else looked up in the log.
        """
        found = next((call for call in calls if call.request_id == request_id), None)
        if found is not None or report.stage is None or not report.stage.has_access_log:
            return found
        page = self.reads.core().calls(report.api.id, stage=report.stage.name, since=since, limit=5,
                                       pattern=f'"{request_id}"')
        return next((call for call in page.calls if call.request_id == request_id), None)

    def why(self, name: str, *, stage: str = "", said: SaidError | None = None, route: str = "",
            refresh: bool = False) -> WhyPage:
        """
        Where calls stop, and with `said` (what a caller saw) why that one failed, on `route` when it's known.
        """
        report, setup, log = self._read(name, stage, refresh)
        calls, api = _calls(log), report.api
        steps = gates.gate_counts(calls, report.stage)
        answer = call = None
        if said is not None:
            call = self._logged(report, calls, said.request_id, FIND_SINCE) if said.request_id else None
            answer = self._why_answer(report, setup, said, calls, call=call, route=route)
        asked = why_answers(answer) if answer is not None else gate_answers(steps, calls)
        return WhyPage(
            api=_tab_api(report, log.report), log=_log_state(report, log), gates=steps,
            gates_say=gates.gates_sentence(steps, len(calls)), calls=len(calls), kinds=list(why.ERROR_KINDS),
            routes=[each.key for each in api.routes], answer=answer, call=_listed(api, call) if call is not None else None,
            answers=page_answers(asked), read_at=_utcnow(), errors={**api.errors, **setup.errors, **log.errors})

    def _why_answer(self, report: ApiReport, setup: ApiSetup, said: SaidError, calls: list[Call], *,  # noqa: PLR0913
                    call: Call | None, route: str) -> why.WhyAnswer:
        if call is not None:
            said = from_call(said, call)
            if not call.failed:
                return why.answered_fine(call)
        found = report.api.route(call.route_key if call is not None else route)
        names = {each.id: each.name for each in self.reads.core().list_apis()} if said.api_id else {}
        return why.why_answer(why.why_facts(report, setup, said, calls, route=found), api_names=names)

    def why_kind(self, name: str, *, kind: str, stage: str = "", route: str = "", refresh: bool = False) -> WhyPage:
        """
        Why calls get one kind of error (said.ERRORS_KNOWN), without a paste; '' for the tab before anything is asked.
        """
        said = SaidError(kind) if kind in why.KIND_OF else None
        return self.why(name, stage=stage, said=said, route=route, refresh=refresh)

    def why_text(self, name: str, *, text: str, stage: str = "", route: str = "") -> WhyPage:
        """
        Why a call failed, from what its caller pasted.
        """
        return self.why(name, stage=stage, said=read_error(text), route=route)

    def test(self, name: str, *, stage: str = "", refresh: bool = False) -> TestPage:
        """
        Every route, with how far a call to it would get.
        """
        report, setup, log = self._read(name, stage, refresh)
        calls = _calls(log)
        routes = [_test_route(report, setup, route, calls) for route in report.api.routes]
        return TestPage(_tab_api(report, log.report), routes, bool(report.stage and report.stage.has_access_log), _utcnow(),
                        {**report.api.errors, **setup.errors, **log.errors})

    def access(self, name: str, *, stage: str, route: str) -> JobAccess:
        """
        Whether a signed call to an IAM-guarded route would be let in, asked before it's sent.
        """
        report = self.reads.report(name, stage=stage, days=REPORT_DAYS)
        wanted = report.api.route(route)
        if wanted is None or report.stage is None:
            raise _Hint(f"{report.api.name} has no route {route!r}.")
        setup = self.reads.setup(report)
        return self.reads.core().call_access(setup, live_route(setup, wanted) or wanted, report.stage.name)

    def send(self, name: str, *, stage: str, route: str, ask: TestAsk, times: int = 1) -> TestResult:
        """
        Call a route `times` times (1 to TIMES_MOST), one after another. CantTest when it isn't one that may be sent.
        """
        if not 1 <= times <= TIMES_MOST:
            raise CantTest(f"Send it from 1 to {TIMES_MOST} times.")
        report, setup, log = self._read(name, stage, False)
        wanted = report.api.route(route)
        if wanted is None or report.stage is None:
            raise _Hint(f"{report.api.name} has no route {route!r}.")
        live = live_route(setup, wanted) or wanted
        request = testing.make_request(report.api, live, report.stage.name, ask)
        caller = ApiCaller(self.reads.core())
        answers = [caller.send(request) for _ in range(times)]
        shown = testing.make_request(report.api, live, report.stage.name, replace(ask, token="", api_key=""))
        return self._result(setup, live, ask, answers, url=shown.url, usual_ms=_usual_ms(_calls(log), wanted))

    def _result(self, setup: ApiSetup, route: Route, ask: TestAsk, answers: list[TestAnswer], *,  # noqa: PLR0913
                url: str, usual_ms: float | None) -> TestResult:
        now, first = _utcnow(), answers[0]
        times, statuses = [each.took_ms for each in answers], [each.status for each in answers]
        return TestResult(
            route=route.key, url=url, status=first.status, took_ms=first.took_ms,
            verdict=testing.sent_verdict(route, first, ask, usual_ms=usual_ms, now=now),
            gates=testing.sent_way(setup, route, first, now), headers=_shown_headers(first), body=first.body[:BODY_SHOWN],
            size=first.size, request_id=first.request_id, kind=testing.why_kind(route, first, now),
            is_readable=testing.has_cors(first, ask.origin), usual_ms=usual_ms, times=times, statuses=statuses,
            times_say=testing.times_sentence(times, statuses), sent_at=now)

    def trace(self, name: str, *, stage: str, request_id: str) -> Traced:
        """
        What a test left in the logs so far: its access log line, and the Lambda run that line names.
        """
        report = self.reads.report(name, stage=stage, days=REPORT_DAYS)
        call = self._logged(report, [], request_id, TRACE_SINCE)
        if call is None:
            return Traced(None, None)
        run = self.reads.core().lambda_run(report.api, call) if call.lambda_request else None
        return Traced(_listed(report.api, call), run)

    def checkup(self, name: str, *, stage: str = "", refresh: bool = False) -> CheckupPage:
        """
        Every route at every check, from the settings.
        """
        report, setup, log = self._read(name, stage, refresh)
        checked = checkup.checkup(setup, _calls(log))
        can_test = [route.key for route in testing.safe_tests(report.api.routes)
                    if report.stage is not None and not _cant_send(report, route, report.stage.name)]
        return CheckupPage(
            api=_tab_api(report, log.report), verdict=checkup.checkup_verdict(setup, checked), columns=list(checkup.COLUMNS),
            routes=checked, passing=checkup.checkup_passing(checked), can_test=can_test,
            answers=page_answers(checkup_answers(checked)), read_at=_utcnow(),
            errors={**report.api.errors, **setup.errors, **log.errors})

    def safe_tests(self, name: str, *, stage: str = "") -> list[SafeTest]:
        """
        Call every route that may be called with nothing to fill in, once each and without a sign-in, at most AT_ONCE at
        the same time: an open one should answer, a guarded one should refuse.
        """
        report, setup, _ = self._read(name, stage, False)
        if report.stage is None:
            raise CantTest("The API has no stage, so there's nothing to call.")
        caller, used = ApiCaller(self.reads.core()), report.stage.name
        routes = [live_route(setup, route) or route for route in testing.safe_tests(report.api.routes)]

        def check(route: Route) -> SafeTest:
            request = testing.make_request(report.api, route, used, testing.safe_ask(route))
            return SafeTest(route.key, testing.safe_test_check(route, caller.send(request), _utcnow()))

        sendable = [route for route in routes if not _cant_send(report, route, used)]
        with ThreadPoolExecutor(max_workers=AT_ONCE) as pool:
            return list(pool.map(check, sendable))

    def changes(self, name: str, *, stage: str = "", other: str = "", days: int = 7,  # noqa: PLR0913
                until: date | None = None, refresh: bool = False) -> ChangesPage:
        """
        What changed around a stage over the last `days` days (or those up to the day `until`), and with `other` how
        that stage's routes differ from it.
        """
        report = self.reads.report(name, stage=stage, days=days, until=until, refresh=refresh)
        setup, now = self.reads.setup(report, refresh=refresh), _utcnow()
        daily = changes.error_days(report.numbers, now)
        began, waiting = changes.errors_began(daily), changes.waiting_changes(setup)
        since = daily[0].day if daily else day_end(until, now) - timedelta(days=days)
        events = changes.change_events(setup, since, began, day_end(until, now))
        return ChangesPage(
            api=_tab_api(report, None), days=days, until=until,
            verdict=changes.changes_verdict(daily, events, began, waiting),
            daily=daily, began=began, events=events, waiting=waiting,
            knows_waiting=setup.deployed is not None or setup.is_always_live, is_always_live=setup.is_always_live,
            deploy=deploy_command(report.api, report.stage.name) if report.stage is not None else "", other=other,
            differs=self._differs(setup, other) if other else [], answers=page_answers(changes_answers(setup, events, waiting)),
            read_at=now, errors={**report.api.errors, **report.errors, **setup.errors})

    def _differs(self, setup: ApiSetup, other: str) -> list[changes.RouteChange]:
        stage = setup.api.stage(other)
        if stage is None:
            raise _Hint(f"{setup.api.name} has no stage {other!r}.")
        if setup.deployed is None:
            return []
        return changes.route_changes(setup.api, setup.deployed, self.reads.core().deployed_routes(setup.api, stage))
