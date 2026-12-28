"""
The web app: FastAPI over the ReportRunner. GET / is the page (static/index.html with the session's token in it),
GET /api/catalog the services and their commands, POST /api/run a command's report (as HTML, and as blocks of JSON),
GET /api/style/<service> the stylesheet those blocks are drawn with, the jobs (POST /api/jobs runs a command in the
background, GET /api/jobs/<id>/events follows its progress and reports as Server-Sent Events, DELETE /api/jobs/<id>
stops it: jobs.py), the live streams (GET /api/live/...: live.py), GET /api/data/... the tables a report is drawn from
as JSON (for the services whose Views have data()), GET /api/resources/<service> one service's names for the page's
search (resources.py), GET /api/attention/<service> what needs attention in one service (attention.py) and
GET /api/attention the checks already made, GET /api/lambda_functions/runs a function's runs for its page's
Logs tab (runs.py), POST /api/lambda_functions/ask-logs a request in words as a search of them (log_ask.py), GET /api/lambda_functions/functions the function list in three steps (lambda_list.py),
GET /api/lambda_functions/functions/<name>[/errors|/source] a function's page and its
errors as data (lambda_pages.py), GET .../changes what differs between two of its versions (lambda_changes.py), GET and POST .../invoke[/setup] its Invoke tab, the call a job (invoke_routes.py),
GET .../runs/<request id>[/story|/compare] one run's page (lambda_run.py, its routes in run_routes.py), GET and POST /api/bedrock_chat/... a conversation with a knowledge base, its answers
streamed (kb_chat.py), GET /api/bedrock_chat/models the models by company with every way to call each
(bedrock_models.py), GET and POST /api/agent/... the agent, its sessions side by side, their steps streamed as they work (agent_chat.py, agent_sessions.py),
GET /api/bedrock_kb/kbs the knowledge base list in two steps (kb_list.py), GET /api/bedrock_kb/kbs/<kb>/... a knowledge base's files, one file's chunks and a question
asked of it (kb_pages.py, its routes in kb_routes.py), GET /api/messaging/overview SQS, SNS and EventBridge's page
(messaging_pages.py, its route in messaging_routes.py), GET, POST and DELETE /api/watch the things watched all
at once (watch/), GET, POST and DELETE /api/notifications what happened (notifications/),
GET /api/athena/overview, /query/<id> and /tables/<name>
and POST /api/athena/plan Athena and the Glue catalog's pages (athena_routes.py), with --allow-uploads the uploads and copies to S3
(s3_uploads.py, s3_copies.py; 403 without it), GET /api/vpc/vpcs the VPC list in two steps (vpc_list.py) and
GET /api/vpc/vpcs/<vpc> a VPC's page (vpc_pages.py, their routes in vpc_routes.py), GET /api/cloudwatch_logs/lines,
/groups and /around the region's logs (logs_pages.py, their routes in logs_routes.py), GET /api/ecs/services, /service and /task-log the ECS
services (ecs_list.py, ecs_pages.py, their routes in ecs_routes.py), GET /api/glue/jobs, /job, /run and /run-log the Glue
jobs and their runs (glue_list.py, glue_pages.py, their routes in glue_routes.py), GET /api/iam/roles, /role, /usage and
/check the IAM roles (iam_list.py, iam_pages.py, their routes in iam_routes.py), GET /api/redshift/warehouses and
/warehouse Redshift's clusters and Serverless workgroups (redshift_list.py, redshift_pages.py, their routes in
redshift_routes.py), GET /api/rds/databases, /database and /load the RDS and Aurora databases (rds_list.py, rds_pages.py,
their routes in rds_routes.py), GET /api/sagemaker_env/<tab> SageMaker's tabs, from its disk to who got in (sagemaker_pages.py, their routes in sagemaker_routes.py), GET /api/apigateway/apis/<api> an API's page (api_pages.py, its route in api_routes.py), GET /api/stepfunctions/machines/<machine>[/marks] a state machine's page and what colours
its graph (sfn_pages.py, its routes in sfn_routes.py), GET /api/opensearch/... the domain and Serverless collection list,
one's page, its indexes, documents and search (os_list.py, os_pages.py, os_documents.py, os_search.py, their routes in
os_routes.py), GET /api/s3/... the S3 browser's folders (s3_browse.py), POST /api/s3/listing and /api/s3/search its listings and searches on many threads (s3_listing.py), files (s3_files.py), a file's details (s3_details.py), a search written from plain English (POST /api/s3/describe, s3_describe.py), the largest, newest and oldest files (s3_ranked.py) and what takes a folder's space (POST /api/s3/space, s3_space.py), its copies, old versions, differences from another folder and contents (POST /api/s3/looks/<look>, s3_looks.py), and for now
GET /api/whats-new what each release changed (whats_new.py) and GET /ping, a check of what the notebook's proxy passes
(ping.py).

Every request but the page's own files needs the token the terminal printed: the page's address carries it once
(?token=...), the server keeps it in a cookie for that address, and the page sends it back with each API call in a
header (a stream, which an EventSource opens, as ?token=: it can't add a header), which another website open in the same browser can't add (CORS), so it can't make this server read AWS for
it. Every answer carries a Content-Security-Policy that runs only this server's own scripts: a report is HTML made by
the Views, which escape what AWS returns, and the policy is the second wall if anything slipped through. The
Referrer-Policy is same-origin: the address that carries the token never reaches another site, and the page's own form
posts (a .zip of S3 files) still say where they come from, since under no-referrer a browser sends them with
`Origin: null`, which SageMaker's notebook proxy refuses as "Invalid origin" before they reach this server.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import secrets
from collections.abc import AsyncIterator, Awaitable
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path
from types import ModuleType
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send
from pydantic import BaseModel, Field

from .. import __version__
from .._kit.days import read_until
from .._kit.errors import _aws_refusal, _error_code
from .assets import MissingBuild, PageAssets, page_assets
from .catalog import SERVICES
from .jobs import Job
from .list_windows import ListWindow
from .bedrock_models import BedrockModels, add_models_route
from .agent_chat import AgentChats, add_agent_routes
from .agent_sessions import AgentSessions, add_session_routes
from .agent_models import AgentModels, add_agent_models_route
from .kb_chat import KbChats, add_chat_routes
from .invoke_routes import add_invoke_routes
from .run_routes import add_run_routes
from .kb_routes import add_kb_routes
from .api_routes import add_api_routes
from .athena_routes import add_athena_routes
from .ddb_routes import add_ddb_routes
from .ddb_writer_routes import add_writer_routes
from .os_routes import add_os_routes
from .sfn_routes import add_sfn_routes
from .messaging_routes import add_messaging_routes
from .vpc_routes import add_vpc_routes
from .logs_routes import add_logs_routes
from .ecs_routes import add_ecs_routes
from .iam_routes import add_iam_routes
from .glue_routes import add_glue_routes
from .rds_routes import add_rds_routes
from .redshift_routes import add_redshift_routes
from .machine_routes import add_machine_routes
from .sagemaker_routes import add_sagemaker_routes
from .log_ask_routes import add_log_ask_route
from .live import LiveHub, add_live_routes
from .notifications.routes import add_notification_routes
from .watch.routes import LazyWatcher, add_watch_routes
from .permissions import read_permissions
from .ping import add_ping_routes
from .attention import check_for
from .resources import is_searchable
from .whats_new import add_whats_new_route
from .s3_browse import S3Browser, add_s3_routes
from .s3_listing import S3Listings, add_listing_routes
from .s3_describe import add_describe_route
from .s3_details import S3Details, add_s3_details_route
from .s3_files import S3Files, add_s3_file_routes
from .s3_plans import S3Plans, add_s3_plan_routes
from .s3_looks import S3Looks, add_s3_look_routes
from .s3_ranked import S3Ranked, add_s3_ranked_route
from .s3_space import S3Space, add_s3_space_route
from .s3_copies import S3Copies, add_copy_routes
from .s3_uploads import S3Uploads, add_upload_routes
from .region import add_region_route, region_shown
from .sign_in import add_sign_in_routes
from .runner import CantList, CantRun, NoData, ReportRunner, gives_data, style_of
from .runs import CantReadRuns, RunsAsked, read_runs
from .streams import (HEARTBEAT, HEARTBEAT_SECONDS, STREAM_HEADERS, STREAM_TYPE, WRONG_TOKEN, Said, last_seen,
                      socket_message, socket_token, sse_message)

log = logging.getLogger("aws_analyzer.server")
STATIC = Path(__file__).with_name("static")
TOKEN_HEADER = "X-AWS-Analyzer-Token"
POLICY = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; "
          "media-src 'self' data: https:; frame-src 'self' data:; connect-src 'self'; object-src 'none'; "
          "base-uri 'none'; form-action 'self'; frame-ancestors 'self'")
SECURITY_HEADERS = {"Content-Security-Policy": POLICY, "X-Content-Type-Options": "nosniff",
                    "Referrer-Policy": "same-origin", "Cache-Control": "no-store"}
BUILT_FILES = "/static/dist/assets/"
KEPT_FOREVER = "public, max-age=31536000, immutable"
SMALLEST_COMPRESSED = 1024
UNBUILT_PAGE = ("<!doctype html><title>aws-analyzer</title><p>This copy of aws-analyzer has no build of its page. "
                "In a checkout, run <code>make web</code>; an installed copy needs installing again. The terminal "
                "running <code>aws-analyzer serve</code> says more.</p>")
LOCKED_PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>aws-analyzer</title></head>
<body style="font:16px system-ui,sans-serif;max-width:36rem;margin:15vh auto;padding:0 1rem;line-height:1.6">
<h1 style="font-size:1.4rem">This page needs its link</h1>
<p>Open the address <code>aws-analyzer serve</code> printed in the terminal: it ends in <code>?token=...</code>,
which keeps other people and other websites from using this server. Started it again? Its new link has a new
token.</p></body></html>"""


class RunRequest(BaseModel):
    """
    What the page asks to run: a service's command with what its form's boxes hold, or a call written as in a
    notebook (a report's next step, "errors('orders-etl', since='7d')").
    """

    service: str
    command: str = ""
    arguments: dict[str, str] = Field(default_factory=dict)
    call: str = ""


def _is_token(given: str | None, token: str) -> bool:
    return bool(given) and secrets.compare_digest(given.encode(), token.encode())


def _page_html(token: str, assets: PageAssets) -> str:
    page = (STATIC / "index.html").read_text(encoding="utf-8")
    return page.replace("__TOKEN__", token).replace("__VERSION__", __version__).replace("__ASSETS__", assets.tags())


def _unbuilt_page(problem: MissingBuild) -> HTMLResponse:
    """
    What the browser gets when the page isn't built: a fixed sentence, since the problem names the server's files;
    the problem itself goes to the terminal's log.
    """
    log.error("Can't serve the page: %s", problem)
    return HTMLResponse(UNBUILT_PAGE, status_code=500)


def _overview_command(service: str) -> str:
    """
    The command whose report is about every resource of the service, the one its attention check runs ('' when it
    has none): the page lists its findings a line each.
    """
    check = check_for(service)
    return check.command if check else ""


def _catalog(runner: ReportRunner) -> dict[str, Any]:
    """
    Every service and the commands the page offers for it (read from the View classes: nothing from AWS), but for the
    region and profile, which can be picked while the server runs.
    """
    services = [{"key": service.key, "title": service.title, "icon": service.icon, "data": gives_data(service.key),
                 "searchable": is_searchable(service.key), "checkable": check_for(service.key) is not None,
                 "overview": _overview_command(service.key),
                 "permissions": list(read_permissions(service.key)),
                 "commands": [asdict(command) for command in runner.commands(service.key)]} for service in SERVICES]
    settings = runner.settings
    return {"version": __version__, "uploads": settings.allow_uploads, "demo": settings.is_demo, "services": services}


def _page_response(request: Request, token: str, cookie: str) -> Response:
    """
    The page, for a browser with the token (in the address the first time, then in the cookie this sets), else the
    page that asks for the link; without a build of the page, what to run to make one.
    """
    given = request.query_params.get("token") or request.cookies.get(cookie)
    if not _is_token(given, token):
        return HTMLResponse(LOCKED_PAGE, status_code=403)
    try:
        assets = page_assets()
    except MissingBuild as problem:
        return _unbuilt_page(problem)
    response = HTMLResponse(_page_html(token, assets))
    response.set_cookie(cookie, token, httponly=True, samesite="strict")
    return response


def _token_check(token: str) -> Callable[..., None]:
    """
    What a route depends on to refuse a request without the page's token in its header.
    """
    def check_token(given: str | None = Header(default=None, alias=TOKEN_HEADER)) -> None:
        if not _is_token(given, token):
            raise HTTPException(status_code=403, detail="This needs the page's token: open the link the terminal "
                                                        "printed.")

    return check_token


def _add_routes(app: FastAPI, runner: ReportRunner, token: str, cookie: str, agent: Any = None) -> None:
    check_token = _token_check(token)

    @app.get("/", response_class=HTMLResponse)
    def page(request: Request) -> Response:
        return _page_response(request, token, cookie)

    catalog: dict[str, Any] = {}

    @app.get("/api/catalog", dependencies=[Depends(check_token)])
    def services() -> dict[str, Any]:
        if not catalog:
            catalog.update(_catalog(runner))
        return {**catalog, "region": region_shown(runner.settings),
                "profile": runner.settings.profile or ""}

    @app.post("/api/run", dependencies=[Depends(check_token)])
    def run(asked: RunRequest) -> dict[str, Any]:
        try:
            if asked.call:
                report = runner.run_call(asked.service, asked.call)
            else:
                report = runner.run(asked.service, asked.command, asked.arguments)
        except CantRun as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return asdict(report)

    add_whats_new_route(app, check_token)
    add_region_route(app, runner, check_token)
    add_sign_in_routes(app, runner, check_token)
    _add_style_route(app, check_token)
    _add_data_routes(app, runner, check_token)
    _add_resource_routes(app, runner, check_token)
    _add_runs_route(app, runner, check_token)
    _add_job_routes(app, runner, check_token)
    _add_job_stream(app, runner, token)
    _add_attention_routes(app, runner, check_token)
    _add_lambda_routes(app, runner, check_token)
    _add_code_routes(app, runner, check_token)
    _add_check_routes(app, runner, check_token)
    add_invoke_routes(app, runner, check_token)
    add_run_routes(app, runner, check_token, _page_answer)
    _add_s3_routes(app, runner, check_token)
    add_chat_routes(app, KbChats(runner), check_token)
    add_models_route(app, BedrockModels(runner), check_token)
    add_kb_routes(app, runner, check_token)
    _add_service_routes(app, runner, check_token)
    chats = AgentChats(runner, agent)
    app.state.agent_sessions = AgentSessions(runner, chats)
    add_agent_routes(app, chats, check_token)
    add_session_routes(app, app.state.agent_sessions, check_token,
                       lambda request: _is_token(request.cookies.get(cookie), token))
    add_agent_models_route(app, AgentModels(lambda: chats.view), check_token)
    add_writer_routes(app, runner, chats, check_token)
    add_log_ask_route(app, chats, check_token)
    add_describe_route(app, chats, check_token)


def _add_service_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    The pages of each service whose routes are a module of their own.
    """
    add_messaging_routes(app, runner, check_token)
    add_vpc_routes(app, runner, check_token)
    add_logs_routes(app, runner, check_token)
    add_ecs_routes(app, runner, check_token)
    add_iam_routes(app, runner, check_token)
    add_glue_routes(app, runner, check_token)
    add_redshift_routes(app, runner, check_token)
    add_rds_routes(app, runner, check_token)
    add_machine_routes(app, runner, check_token)
    add_sagemaker_routes(app, runner, check_token)
    add_api_routes(app, runner, check_token)
    add_sfn_routes(app, runner, check_token)
    add_ddb_routes(app, runner, check_token)
    add_athena_routes(app, runner, check_token)
    add_os_routes(app, runner, check_token)


def _add_s3_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    S3's routes: its browser, a file's details, the plans, the ranked files, a folder's space and the copies.
    """
    browser = S3Browser(runner)
    add_s3_routes(app, browser, check_token)
    add_listing_routes(app, S3Listings(browser), check_token)
    add_s3_details_route(app, S3Details(runner), check_token)
    add_s3_plan_routes(app, S3Plans(runner), check_token)
    add_s3_ranked_route(app, S3Ranked(runner), check_token)
    add_s3_space_route(app, S3Space(runner), check_token)
    add_s3_look_routes(app, S3Looks(runner), check_token)
    add_copy_routes(app, S3Copies(runner), check_token)


def _add_attention_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    GET /api/attention/<service>[?refresh=true]: what needs attention in one service, from its overview, with the
    report it came from; kept by the runner, so a second look reads nothing. GET /api/attention: the checks kept,
    for Home (nothing is read). 400 for a service there isn't, 422 when it has no overview to check.
    """

    @app.get("/api/attention", dependencies=[Depends(check_token)])
    def checked() -> dict[str, Any]:
        return {"checked": [asdict(attention) for attention in runner.checked()]}

    @app.get("/api/attention/{service}", dependencies=[Depends(check_token)])
    def attention(service: str, refresh: bool = False) -> dict[str, Any]:
        try:
            return asdict(runner.attention(service, refresh=refresh))
        except CantRun as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except CantList as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc


LAMBDA = "lambda_functions"
NOT_FOUND = "ResourceNotFoundException"


def _lambda_pages() -> ModuleType:
    """
    lambda_pages, imported the first time a function's page is asked for, so the server loads no analyzer before.
    """
    from . import lambda_pages

    return lambda_pages


def _lambda_list() -> ModuleType:
    """
    lambda_list, imported the first time the function list is asked for.
    """
    from . import lambda_list

    return lambda_list


def _lambda_performance() -> ModuleType:
    """
    lambda_performance, imported the first time a function's Performance or Cost tab is asked for.
    """
    from . import lambda_performance

    return lambda_performance


def _lambda_code() -> ModuleType:
    """
    lambda_code, imported the first time a function's Code tab is asked for.
    """
    from . import lambda_code

    return lambda_code


def _lambda_changes() -> ModuleType:
    """
    lambda_changes, imported the first time a function's Changes tab is asked for.
    """
    from . import lambda_changes

    return lambda_changes


def _said_in_words(request: Request, exc: StarletteHTTPException) -> str:
    """
    What an HTTP error says to the page: a route's own words, or for an address no route matches (Starlette's bare
    'Not Found'), which address it was, so the page says more than its status.
    """
    if exc.status_code == 404 and exc.detail == "Not Found":
        return f"This server has nothing at {request.url.path}."
    return str(exc.detail)


def _page_answer(read: Callable[[], Any], name: str) -> dict[str, Any]:
    """
    A function's page as the API answers it: 404 for a function that isn't there, 400 for what can't be read as
    asked (since='last tuesday', a file the package doesn't hold, around= past its limit), 502 for any other refusal from AWS, the
    reason in words each time.
    """
    pages = _lambda_pages()
    try:
        return pages.page_json(read())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ClientError as exc:
        code = _error_code(exc)
        if code == NOT_FOUND:
            raise HTTPException(status_code=404, detail=f"There's no function {name} in that region.") from exc
        raise HTTPException(status_code=502, detail=_aws_refusal(exc)) from exc
    except BotoCoreError as exc:
        raise HTTPException(status_code=502, detail=f"AWS couldn't be reached ({type(exc).__name__}).") from exc


def _add_code_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    A Lambda function's Code tab (lambda_code.py): GET /api/lambda_functions/functions/<name>/code?file= (its package's
    files and one file's text), .../code/search?q=&regex=&match_case=&files= (the lines that hold some text) and
    .../code/symbol?symbol= (where a Python name is defined and used) and .../code/marks (the lines worth marking: each
    AWS call and each line a finding is about), and its Changes tab (lambda_changes.py): GET .../changes?old=&new= (what
    differs between two versions), each with ?region= too.
    """
    base = f"/api/{LAMBDA}/functions/{{name}}"

    def ref(name: str, region: str | None) -> Any:
        return _lambda_pages().FunctionRef(name, region or None)

    def core() -> Any:
        return runner.core(LAMBDA)

    @app.get(f"{base}/code", dependencies=[Depends(check_token)])
    def code(name: str, file: str | None = None, region: str | None = None) -> dict[str, Any]:
        return _page_answer(lambda: _lambda_code().code_page(core(), ref(name, region), file=file or None), name)

    @app.get(f"{base}/code/search", dependencies=[Depends(check_token)])
    def code_search(name: str, q: str, regex: bool = False, files: str = "", match_case: bool = False,  # noqa: PLR0913
                    region: str | None = None) -> dict[str, Any]:
        return _page_answer(lambda: _lambda_code().search_page(core(), ref(name, region), q, regex=regex,
                                                               files=files or None, match_case=match_case), name)

    @app.get(f"{base}/code/symbol", dependencies=[Depends(check_token)])
    def code_symbol(name: str, symbol: str, region: str | None = None) -> dict[str, Any]:
        return _page_answer(lambda: _lambda_code().symbol_page(core(), ref(name, region), symbol), name)

    @app.get(f"{base}/code/marks", dependencies=[Depends(check_token)])
    def code_marks(name: str, region: str | None = None) -> dict[str, Any]:
        return _page_answer(lambda: _lambda_code().marks_page(core(), ref(name, region)), name)

    @app.get(f"{base}/changes", dependencies=[Depends(check_token)])
    def changes(name: str, old: str = "", new: str = "", region: str | None = None) -> dict[str, Any]:
        module = _lambda_changes()
        asked = module.Compared(old or None, new or None)
        return _page_answer(lambda: module.changes_page(core(), ref(name, region), asked), name)


def _add_lambda_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    Lambda's function list (lambda_list.py): GET /api/lambda_functions/functions?region=&step=list|numbers|extras,
    the region's functions read in three steps, each answering the whole list as far as it's read (&refresh=true reads
    again). A Lambda function's page as data (lambda_pages.py): GET /api/lambda_functions/functions/<name> (its settings,
    wiring, numbers, cost and how it's worked out, and findings; ?days=30&until=), .../performance (every run's time and
    memory, the verdict and what the memory what-if works from; ?since=24h&until=), .../errors (each cause, the chart's columns and what happened to
    the failed events; ?since=24h&until=), .../network (a function in a VPC: each subnet's way out and its security
    groups' HTTPS) and .../source?file=&line= (the lines of its package around one; ?around=8), and the Code tab's (_add_code_routes). Each takes ?region= too. A run's lines are the Logs tab's: GET /api/lambda_functions/runs (runs.py).
    """
    base = f"/api/{LAMBDA}/functions/{{name}}"
    lister: list[Any] = []

    def kept_lister() -> Any:
        if not lister:
            lister.append(_lambda_list().FunctionLister())
        return lister[0]

    @app.get(f"/api/{LAMBDA}/functions", dependencies=[Depends(check_token)])
    def functions(region: str = "", step: str = "list", days: int = 30, until: str = "",
                  refresh: bool = False) -> dict[str, Any]:
        return _page_answer(lambda: kept_lister().read(core(), region=region, step=step, refresh=refresh,
                                                       window=ListWindow(days, read_until(until))), "")

    def ref(name: str, region: str | None) -> Any:
        return _lambda_pages().FunctionRef(name, region or None)

    def core() -> Any:
        return runner.core(LAMBDA)

    @app.get(base, dependencies=[Depends(check_token)])
    def function(name: str, region: str | None = None, days: int = 30, until: str = "") -> dict[str, Any]:
        return _page_answer(lambda: _lambda_pages().function_page(core(), ref(name, region), days=days,
                                                                  until=read_until(until)), name)

    @app.get(f"{base}/errors", dependencies=[Depends(check_token)])
    def errors(name: str, region: str | None = None, since: str = "24h", until: str | None = None) -> dict[str, Any]:
        return _page_answer(lambda: _lambda_pages().errors_page(core(), ref(name, region), since=since, until=until),
                            name)

    @app.get(f"{base}/performance", dependencies=[Depends(check_token)])
    def performance(name: str, region: str | None = None, since: str = "24h",
                    until: str | None = None) -> dict[str, Any]:
        return _page_answer(
            lambda: _lambda_performance().performance_page(core(), ref(name, region), since=since, until=until), name)

    @app.get(f"{base}/source", dependencies=[Depends(check_token)])
    def source(name: str, file: str, line: int = 1, around: int | None = None,
               region: str | None = None) -> dict[str, Any]:
        lines_around = {} if around is None else {"around": around}
        return _page_answer(lambda: _lambda_pages().source_page(core(), ref(name, region), file, line=line,
                                                                **lines_around), name)


def _add_check_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    Checks a function's page reads only when a tab shows them (lambda_pages.py): GET
    /api/lambda_functions/functions/<name>/network[?region=], the Settings tab's network check, and .../suggestion,
    the Cost tab's card of what AWS Compute Optimizer suggests for its memory; and .../why?since=7d, Nim's answer to
    "Why is it failing?" on the Overview, from its error logs, read when it's asked.
    """

    @app.get(f"/api/{LAMBDA}/functions/{{name}}/why", dependencies=[Depends(check_token)])
    def why(name: str, region: str | None = None, since: str = "7d") -> dict[str, Any]:
        pages = _lambda_pages()
        return _page_answer(lambda: pages.why_page(runner.core(LAMBDA), pages.FunctionRef(name, region or None),
                                                   since=since), name)

    @app.get(f"/api/{LAMBDA}/functions/{{name}}/network", dependencies=[Depends(check_token)])
    def network(name: str, region: str | None = None) -> dict[str, Any]:
        pages = _lambda_pages()
        return _page_answer(lambda: pages.network_page(runner.core(LAMBDA), pages.FunctionRef(name, region or None)),
                            name)

    @app.get(f"/api/{LAMBDA}/functions/{{name}}/suggestion", dependencies=[Depends(check_token)])
    def suggestion(name: str, region: str | None = None) -> dict[str, Any]:
        pages = _lambda_pages()
        return _page_answer(
            lambda: pages.suggestion_page(runner.core(LAMBDA), pages.FunctionRef(name, region or None)), name)


def _add_style_route(app: FastAPI, check_token: Callable[..., None]) -> None:
    """
    GET /api/style/<service>: the CSS a service's reports are drawn with (its stylesheet and the theme's rules), for
    the reports the page draws from their blocks.
    """

    @app.get("/api/style/{service}", dependencies=[Depends(check_token)])
    def style(service: str) -> dict[str, str]:
        try:
            return {"service": service, "css": style_of(service)}
        except CantRun as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


def _started(start: Callable[[], Job]) -> dict[str, Any]:
    try:
        return start().summary()
    except CantRun as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


NO_SUCH_JOB = "There's no such job: it ended a while ago, or the server was started again."


def _job_named(runner: ReportRunner, job_id: str) -> Job:
    job = runner.jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail=NO_SUCH_JOB)
    return job


def _add_job_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    POST /api/jobs starts a command (what the form's boxes hold, or a call as written in a notebook) and answers at
    once with the job; GET /api/jobs lists them, GET /api/jobs/<id> is one with its events so far (?after=n: the
    ones after the nth), DELETE /api/jobs/<id> stops it.
    """

    @app.post("/api/jobs", dependencies=[Depends(check_token)])
    def start(asked: RunRequest) -> dict[str, Any]:
        if asked.call:
            return _started(lambda: runner.start_call_job(asked.service, asked.call))
        return _started(lambda: runner.start_job(asked.service, asked.command, asked.arguments))

    @app.get("/api/jobs", dependencies=[Depends(check_token)])
    def jobs() -> dict[str, Any]:
        return {"jobs": [job.summary() for job in runner.jobs.all() if job.shown]}

    @app.get("/api/jobs/{job_id}", dependencies=[Depends(check_token)])
    def job(job_id: str, after: int = 0) -> dict[str, Any]:
        found = _job_named(runner, job_id)
        events = [asdict(event) for event in found.events_after(after)]
        return {**found.summary(), "events_after": events}

    @app.delete("/api/jobs/{job_id}", dependencies=[Depends(check_token)])
    def stop(job_id: str) -> dict[str, Any]:
        _job_named(runner, job_id)
        return runner.jobs.stop(job_id).summary()


async def _job_messages(job: Job, after: int, is_gone: Callable[[], Awaitable[bool]]) -> AsyncIterator[Said | None]:
    """
    A job's events after the `after`th, as they come, ending with 'done' (said again to a page that comes back after
    it ended); None for a heartbeat while nothing happens; nothing more once `is_gone` says the page has gone.
    Whether the job had ended is read before its events are, so a report it added just before it ended is always sent
    before the 'done' this says for it.
    """
    sent = after
    with job.listening() as woken:
        while True:
            woken.clear()
            had_ended = not job.is_running
            for event in job.events_after(sent):
                sent = event.number
                yield Said(event.kind, event.data, event.number)
                if event.kind == "done":
                    return
            if had_ended:
                yield Said("done", {"state": job.state, "seconds": job.seconds})
                return
            if await is_gone():
                return
            try:
                await asyncio.wait_for(woken.wait(), HEARTBEAT_SECONDS)
            except TimeoutError:
                yield None


async def _job_events(job: Job, after: int, request: Request) -> AsyncIterator[str]:
    """
    A job's events as Server-Sent Events: each one numbered, a comment line for a heartbeat.
    """
    async for said in _job_messages(job, after, request.is_disconnected):
        yield HEARTBEAT if said is None else sse_message(said.kind, said.data, said.number)


async def _never_gone() -> bool:
    return False


async def _job_socket(socket: WebSocket, runner: ReportRunner, job_id: str, token: str) -> None:
    """
    A job's events over a WebSocket, for a proxy that holds Server-Sent Events back (a SageMaker notebook instance's
    does): the token as the first message (else a close with WRONG_TOKEN), then each event as {number, kind, data},
    a {kind: 'heartbeat'} while nothing happens, and 'done' last, since the proxy drops the close code. A page that
    reconnects asks for what it missed with ?after=.
    """
    await socket.accept()
    if not await socket_token(socket, lambda given: _is_token(given, token)):
        await socket.close(code=WRONG_TOKEN, reason="This needs the page's token")
        return
    job = runner.jobs.get(job_id)
    if job is None:
        await socket.send_json(socket_message(Said("note", {"text": NO_SUCH_JOB, "level": "warn"})))
        await socket.send_json(socket_message(Said("done", {"state": "failed", "seconds": 0})))
        await socket.close()
        return
    after = last_seen(None, socket.query_params.get("after"))
    async for said in _job_messages(job, after, _never_gone):
        await socket.send_json(socket_message(said))
    await socket.close()


def _add_job_stream(app: FastAPI, runner: ReportRunner, token: str) -> None:
    """
    GET /api/jobs/<id>/events?token=...: the job's events as Server-Sent Events (streams.py), from the one after
    Last-Event-ID (or ?after=) on. The WebSocket /api/jobs/<id>/socket?after=n: the same events as JSON messages.
    """

    @app.get("/api/jobs/{job_id}/events")
    def events(job_id: str, request: Request, after: int | None = None,
               last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
               given: str | None = Header(default=None, alias=TOKEN_HEADER)) -> StreamingResponse:
        _check_stream_token(request, given, token)
        job = _job_named(runner, job_id)
        stream = _job_events(job, last_seen(last_event_id, after), request)
        return StreamingResponse(stream, media_type=STREAM_TYPE, headers=STREAM_HEADERS)

    @app.websocket("/api/jobs/{job_id}/socket")
    async def socket_events(socket: WebSocket, job_id: str) -> None:
        with contextlib.suppress(WebSocketDisconnect):
            await _job_socket(socket, runner, job_id, token)


def _check_stream_token(request: Request, given: str | None, token: str) -> None:
    """
    A stream's token: in the header like any API call, or as ?token=, since an EventSource can't add a header.
    """
    if not (_is_token(given, token) or _is_token(request.query_params.get("token"), token)):
        raise HTTPException(status_code=403, detail="This needs the page's token: open the link the terminal printed.")


def _add_resource_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    GET /api/resources/<service>[?refresh=true]: one service's functions, buckets, tables... for the page's search,
    kept by the runner so a second search reads nothing. 400 for a service there isn't, 422 when it can't be listed.
    """

    @app.get("/api/resources/{service}", dependencies=[Depends(check_token)])
    def resources(service: str, refresh: bool = False) -> dict[str, Any]:
        try:
            return asdict(runner.resources(service, refresh=refresh))
        except CantRun as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except CantList as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc


_NOT_FOUND = "ResourceNotFoundException"
_AWS_REFUSED = 502


def _add_runs_route(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    GET /api/lambda_functions/runs?name=...[&since=1h][&until=...][&days=...][&search=...][&request_id=...][&region=...][&where=...][&lines=...]:
    a function's runs as JSON for its page's Logs tab (runs.py), from `since` to `until` or on separate UTC days. 400 when no function is named, 404 when there's none of that name, 502
    with AWS's words when AWS refused the read.
    """

    @app.get("/api/lambda_functions/runs", dependencies=[Depends(check_token)])
    def runs(name: str = "", since: str = "", until: str = "", days: str = "", search: str = "",  # noqa: PLR0913
             request_id: str = "", region: str = "", sort: str = "", group_by: str = "", where: str = "",
             lines: str = "") -> dict[str, Any]:
        try:
            asked = RunsAsked(name, since=since, until=until, days=days, search=search, request_id=request_id,
                              region=region, sort=sort, group_by=group_by, where=where, lines=lines)
            return read_runs(runner.core("lambda_functions"), asked)
        except (CantReadRuns, ValueError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except ClientError as exc:
            error = exc.response.get("Error", {})
            if error.get("Code") == _NOT_FOUND:
                raise HTTPException(status_code=404, detail=f"There's no Lambda function named {name}.") from exc
            raise HTTPException(status_code=_AWS_REFUSED, detail=_aws_refusal(exc)) from exc
        except BotoCoreError as exc:
            raise HTTPException(status_code=_AWS_REFUSED, detail=f"Couldn't reach AWS: {exc}") from exc


def _data_answer(read: Callable[[], Any]) -> dict[str, Any]:
    """
    A report's data as the API answers it: 400 when the page asked for something that can't run, 422 when it ran
    and gave no tables, with the reason in words either way.
    """
    try:
        return asdict(read())
    except CantRun as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except NoData as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _add_data_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    GET /api/data/<service>?call=errors('orders-etl') and GET /api/data/<service>/<command>?name=orders-etl&since=7d:
    the tables behind a report, its columns' meanings and kinds, its charts and its summary, as JSON.
    """

    @app.get("/api/data/{service}", dependencies=[Depends(check_token)])
    def data_of_call(service: str, call: str) -> dict[str, Any]:
        return _data_answer(lambda: runner.data_call(service, call))

    @app.get("/api/data/{service}/{command}", dependencies=[Depends(check_token)])
    def data_of_command(service: str, command: str, request: Request) -> dict[str, Any]:
        arguments = dict(request.query_params)
        return _data_answer(lambda: runner.data(service, command, arguments))


class SecuredAnswers:
    """
    ASGI middleware giving every answer SECURITY_HEADERS, and the page's built files, whose names change with what's in
    them, a year in the browser's cache. It only adds to the answer on its way out: Starlette's own `@app.middleware`
    takes a browser that left before its answer for an error, and writes a traceback in the terminal.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def sending(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                if scope["path"].startswith(BUILT_FILES) and message["status"] == 200:
                    headers["Cache-Control"] = KEPT_FOREVER
                for name, value in SECURITY_HEADERS.items():
                    headers.setdefault(name, value)
            await send(message)

        await self.app(scope, receive, sending)


def create_app(runner: ReportRunner, token: str, *, cookie: str = "aws_analyzer_token", agent: Any = None) -> FastAPI:
    """
    The app for one server: its runner, the token its link carries, and the cookie that keeps it (named for the
    port, so two servers on one machine don't take each other's), and the AgentView the Agent page asks (None: one
    made from the runner's settings when the page first asks).
    """
    hub = LiveHub(runner)
    uploads = S3Uploads(runner)
    watcher = LazyWatcher(runner)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        watcher.resume()
        runner.follower.resume()
        yield
        watcher.stop()
        runner.follower.stop()
        runner.jobs.shutdown()
        await run_in_threadpool(uploads.drop_all)
        await hub.close()

    app = FastAPI(title="aws-analyzer", version=__version__, docs_url=None, redoc_url=None, openapi_url=None,
                  lifespan=lifespan)

    app.add_middleware(SecuredAnswers)

    @app.exception_handler(StarletteHTTPException)
    async def said(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse({"message": _said_in_words(request, exc)}, status_code=exc.status_code,
                            headers=getattr(exc, "headers", None))

    _add_routes(app, runner, token, cookie, agent)
    add_watch_routes(app, watcher, _token_check(token))
    add_notification_routes(app, runner.center, runner.follower, _token_check(token))
    add_live_routes(app, hub, check=lambda request, given: _check_stream_token(request, given, token),
                    is_token=lambda given: _is_token(given, token),
                    header=TOKEN_HEADER)
    add_s3_file_routes(app, S3Files(runner), lambda request, given: _check_stream_token(request, given, token))
    add_upload_routes(app, uploads, lambda request: _is_token(request.headers.get(TOKEN_HEADER), token))
    add_ping_routes(app, token=token, cookie=cookie, is_token=lambda given: _is_token(given, token), header=TOKEN_HEADER)
    app.mount("/static", GZipMiddleware(StaticFiles(directory=STATIC), minimum_size=SMALLEST_COMPRESSED), name="static")
    return app
