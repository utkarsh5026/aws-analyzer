"""
What describe() reads about one function besides GetFunction, and how it puts the answers in place: its resource
policy, event source mappings, function URL, asynchronous settings, versions, aliases, provisioned concurrency,
runtime updates and log group. The reads need nothing but the function, so describe() runs them side by side.
"""

from __future__ import annotations

from typing import Any, Callable

from .models import Alias, Function, FunctionDetail, FunctionUrl, Trigger
from .helpers import _pages
from .analysis.fates import parse_async_config
from .analysis.functions import parse_policy


def _with_url_trigger(detail: FunctionDetail, policy_triggers: list[Trigger]) -> list[Trigger]:
    """
    The resource policy's triggers with its function URL statements replaced by one trigger for the URL, when the
    function has one, saying who may call it.
    """
    public = any(t.public for t in policy_triggers if t.kind == "Function URL")
    kept = [t for t in policy_triggers if t.kind != "Function URL"]
    if detail.url is None:
        return kept
    if detail.url.auth_type != "NONE":
        how = "callers sign their requests with IAM (auth type AWS_IAM)"
    elif public:
        how = "no sign-in (auth type NONE)"
    elif "policy" in detail.errors:
        how = "auth type NONE (couldn't read the resource policy to see who may call it)"
    else:
        how = "auth type NONE, but no policy statement lets the public call it, so calls are refused"
    kept.append(Trigger("Function URL", detail.url.url, via="function URL",
                        public=detail.url.auth_type == "NONE" and public, detail=how))
    return kept



class _DetailReads:
    """
    describe()'s first reads, for LambdaAnalyzer.
    """

    policy: Callable[..., Any]
    event_sources: Callable[..., Any]
    versions: Callable[..., Any]
    provisioned: Callable[..., Any]
    log_group: Callable[..., Any]
    _service: Callable[..., Any]

    def _detail_sections(
        self, fn: Function, name: str, qualifier: str | None, where: str
    ) -> list[tuple[str, Callable[[], Any], Any]]:
        """
        describe()'s reads that need nothing but the function: each section's name, its read, and what a section
        that isn't there (ResourceNotFoundException) stands for. They run side by side, so the page waits for the
        slowest, not for all of them added up; with max_workers=1 they run in this order.
        """
        client = self._service("lambda", where)
        qualified = {"Qualifier": qualifier} if qualifier else {}
        sections: list[tuple[str, Callable[[], Any], Any]] = [
            ("policy", lambda: self.policy(name, where, qualifier=qualifier), None),
            ("triggers", lambda: self.event_sources(where, function=name), None),
            ("url", lambda: client.get_function_url_config(FunctionName=name, **qualified), None),
            ("async", lambda: client.get_function_event_invoke_config(FunctionName=name, **qualified), {}),
            ("versions", lambda: self.versions(name, where), None),
            ("aliases", lambda: _pages(client, "list_aliases", "Aliases", FunctionName=name), None),
            ("provisioned", lambda: self.provisioned(name, where), None),
            ("recursion", lambda: client.get_function_recursion_config(FunctionName=name), None),
        ]
        if fn.package_type == "Zip":
            sections.append(("runtime_updates",
                             lambda: client.get_runtime_management_config(FunctionName=name, **qualified), None))
        sections.append(("log_group", lambda: self.log_group(fn.log_group, where), None))
        return sections

    @staticmethod
    def _fill_settings(detail: FunctionDetail, found: dict[str, Any]) -> None:
        """
        describe()'s first reads put in place: the triggers (from the event source mappings, the resource policy
        and the function URL; the policy's URL statements are kept only when the URL could be read), what happens to failed asynchronous events, versions, aliases, provisioned
        concurrency, runtime updates, the log group and what it does about recursive loops.
        """
        detail.policy = found["policy"]
        policy_triggers = parse_policy(detail.policy)
        sources = found["triggers"] or {}
        detail.triggers = [t for each in sources.values() for t in each]
        url = found["url"]
        if url:
            detail.url = FunctionUrl(
                url.get("FunctionUrl", ""),
                url.get("AuthType", ""),
                list((url.get("Cors") or {}).get("AllowOrigins") or []),
                url.get("InvokeMode"),
            )
        could_read_url = "url" not in detail.errors
        if could_read_url:
            policy_triggers = _with_url_trigger(detail, policy_triggers)
        detail.triggers += policy_triggers
        detail.async_config = parse_async_config(found["async"])
        detail.versions = found["versions"] or []
        detail.aliases = [
            Alias(a.get("Name", ""), a.get("FunctionVersion", ""),
                  dict((a.get("RoutingConfig") or {}).get("AdditionalVersionWeights") or {}), a.get("Description") or "")
            for a in found["aliases"] or []
        ]
        detail.provisioned = found["provisioned"] or []
        runtime = found.get("runtime_updates")
        if runtime:
            detail.runtime_updates = runtime.get("UpdateRuntimeOn")
            detail.runtime_version = runtime.get("RuntimeVersionArn")
        detail.log_group = found["log_group"]
        detail.recursion = (found.get("recursion") or {}).get("RecursiveLoop")
