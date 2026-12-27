"""
The scripted investigations of acme's VPCs (tests/fake_vpc.py), for fake_investigator.py: a subnet whose traffic can't get
out and the function stranded in it, S3 and DynamoDB traffic that pays the NAT gateway, SSH open to the internet, and a
VPC where nothing runs. Its reads are real (moto answers them), and every name and number it gives comes from them.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Callable

from fake_case_parts import CaseMove, Told, chain, show_case, step

_STRANDED = re.compile(r"(?P<subnet>\S+) has no way out for (?P<function>[\w-]+)")
_GROUP = re.compile(r"(?P<group>sg-\w+)[^.]*lets anyone on the internet")
_PAYS_NAT = re.compile(r"pays the NAT gateway")
_COMMAND = re.compile(r"aws ec2 .+?(?=, then | and aws |$)")


def _finding(told: Told, pattern: re.Pattern[str]) -> str:
    """
    What vpc_details says about the problem.
    """
    return next(f["message"] for f in told.results["vpc_details"]["findings"] if pattern.search(f["message"]))


def _commands_in(text: str) -> str:
    return "\n".join(_COMMAND.findall(text))


def _stranded_reads(told: Told) -> list[tuple[str, dict[str, Any]]]:
    found = _STRANDED.search(told.subject)
    assert found is not None
    function = found["function"]
    return [("vpc_subnets", {"vpc": told.name, "subnet": found["subnet"]}),
            ("network_path", {"name": function, "vpc": told.name}), ("function_errors", {"function": function, "since": "7d"})]


def _timeouts(told: Told, function: str) -> list[dict[str, Any]]:
    """
    What the function's own errors add: runs that timed out, which these may be.
    """
    causes = told.results["function_errors"].get("causes") or []
    late = next((cause for cause in causes if cause["kind"] == "Timeout"), None)
    if late is None:
        return []
    return [{"text": f"Whether this is behind the {late['count']} runs of {function} that timed out in the last 7 days: its "
                     "logs don't say which subnet a run was in.", "evidence": [told.ref("function_errors")]}]


def _stranded_case(told: Told) -> dict[str, Any]:
    """
    A subnet on a route table meant for public ones, and what runs there.
    """
    subnet, path = told.results["vpc_subnets"]["subnets"][0], told.results["network_path"]
    subnets, way, network = told.ref("vpc_subnets"), told.ref("network_path"), told.ref("vpc_details")
    table, function = subnet["route_table"], path["name"]
    gateway = next(route["through"] for route in table["routes"] if route["through"].startswith("igw-"))
    stuck, of = path["subnets_it_cant_get_out_of"], path["subnets_it_is_in"]
    nat = next(nat for nat in told.results["vpc_details"]["nat_gateways"] if nat["gets_traffic_out"])
    return {
        "status": "found", "headline": f"{subnet['subnet']} uses the route table made for the public subnets",
        "detail": f"The other private subnets go out through the NAT gateway. This one skips it, so {function} can't get out.",
        "steps": [
            step("table", f"{subnet['subnet']} is on the {table['name']} route table",
                 f"Its traffic goes straight to the internet gateway `{gateway}`.", "cause", subnets, kind="setting"),
            step("address", "An internet gateway carries only public addresses",
                 f"{' and '.join(subnet['cant_get_out'])} run here without one: Lambda never gives a function one.", "step",
                 subnets, kind="resource"),
            step("wait", "Calls to the internet get no answer", "They don't fail: they wait until the run times out.",
                 "step", subnets, kind="traffic"),
            step("impact", f"About {stuck} run in {of} of {function} is stuck there",
                 f"Lambda spreads its runs over {of} subnets, and it can't get out of {stuck}.", "effect", way, kind="impact")],
        "links": chain("table", "address", "wait", "impact"),
        "fixes": [{"title": f"Give {subnet['subnet']} a route table that goes through the NAT gateway",
                   "why": f"Don't change the {table['name']} table itself: the public subnets, and the NAT gateway in one of "
                          "them, need it as it is.",
                   "command": _commands_in(subnet["fix"]), "evidence": [subnets]}],
        "ruled_out": [{"text": f"A broken NAT gateway: {nat['name'] or nat['id']} gets traffic out for the other subnets.",
                       "evidence": [network]},
                      {"text": "A security group in the way: its own lets HTTPS out to anywhere.", "evidence": [way]}],
        "unexplained": [*_timeouts(told, function),
                        {"text": "Who put it on that table, and when: AWS's description of a route table doesn't say."}],
        "explains": told.explained(_STRANDED.pattern)}


def _nat_reads(told: Told) -> list[tuple[str, dict[str, Any]]]:
    return [("vpc_subnets", {"vpc": told.name})]


def _nat_case(told: Told) -> dict[str, Any]:
    """
    Traffic to S3 and DynamoDB that goes through the NAT gateway for want of a gateway endpoint.
    """
    details, ref, subnets = told.results["vpc_details"], told.ref("vpc_details"), told.ref("vpc_subnets")
    paying = [each["subnet"] for each in told.results["vpc_subnets"]["subnets"] if each.get("pays_the_nat_gateway_for")]
    hours = next(part for part in details["monthly_cost_by_part"] if part["part"] == "NAT gateway hours")
    return {
        "status": "found", "headline": "The VPC has no free way to S3 and DynamoDB, so their traffic pays the NAT gateway",
        "detail": "A gateway endpoint for each costs nothing and takes that traffic off the NAT gateway.",
        "steps": [
            step("missing", "No gateway endpoint for S3 or DynamoDB",
                 f"{' and '.join(paying)} have only the NAT gateway to reach them.", "cause", ref, subnets, kind="setting"),
            step("nat", "So it all goes through the NAT gateway",
                 f"It carries about {details['nat_gb_a_month']} GB a month, every service's traffic together.", "step", ref,
                 kind="traffic"),
            step("bill", "Each GB is billed", "That's on top of the "
                 f"${hours['usd']:.2f} a month the gateway costs just for being there.", "effect", ref, kind="cost")],
        "links": chain("missing", "nat", "bill"),
        "fixes": [{"title": "Add both gateway endpoints", "why": "They're free. Connections that are open while the route "
                                                                   "changes can drop once, so do it when little is running.",
                   "command": _commands_in(_finding(told, _PAYS_NAT)), "evidence": [ref]}],
        "ruled_out": [{"text": "A NAT gateway nothing uses: route tables send traffic to it.", "evidence": [ref]}],
        "unexplained": [{"text": "How much of it is S3's or DynamoDB's: CloudWatch counts the gateway's bytes, not where "
                                 "they went. Only flow logs would say, and none are on.", "evidence": [ref]}],
        "explains": told.explained(_PAYS_NAT.pattern)}


def _door_reads(told: Told) -> list[tuple[str, dict[str, Any]]]:
    found = _GROUP.search(told.subject)
    assert found is not None
    return [("vpc_security", {"vpc": told.name, "group": found["group"]})]


def _door_case(told: Told) -> dict[str, Any]:
    """
    A security group that lets the whole internet reach SSH on a machine with a public address.
    """
    group, ref = told.results["vpc_security"]["security_groups"][0], told.ref("vpc_security")
    door, user = group["open_to_the_internet"][0], group["used_by"][0]
    return {
        "status": "found", "headline": f"Anyone on the internet can try to sign in to {user['name']}",
        "detail": f"{group['group']} lets every address in, and the machine has a public one.",
        "steps": [
            step("rule", f"{group['group']} opens {door['what']} to everyone", f"Its rule reads `{group['lets_in'][0]}`.",
                 "cause", ref, kind="setting"),
            step("public", "The machine using it has a public address",
                 f"`{user['name']}` answers at {user['public_ips'][0]}.", "step", ref, kind="resource"),
            step("reach", "So the whole internet can reach its sign-in", "Only its SSH keys stand in the way.", "effect", ref,
                 kind="impact")],
        "links": chain("rule", "public", "reach"),
        "fixes": [{"title": "Let in only your own addresses, then take the open rule away",
                   "why": "Add yours first, or this closes the door on you too. Session Manager needs no open port at all.",
                   "command": door["close_it"], "evidence": [ref]}],
        "unexplained": [{"text": "Whether anyone has tried: the VPC has no flow logs, and the machine's own logs aren't read "
                                 "here.", "evidence": [told.ref("vpc_details")]}],
        "explains": told.explained(_GROUP.pattern)}


def _no_reads(told: Told) -> list[tuple[str, dict[str, Any]]]:
    return [("vpc_security", {"vpc": told.name})]


def _empty_case(told: Told) -> dict[str, Any]:
    """
    A VPC with nothing running in it.
    """
    details, ref = told.results["vpc_details"], told.ref("vpc_details")
    return {"status": "harmless", "headline": f"Nothing needs doing: nothing runs in {told.name}",
            "detail": "Turn flow logs on once something does, so a call that hangs can be traced.",
            "ruled_out": [{"text": f"Money spent for nothing: it costs ${details['monthly_cost_usd']:.2f} a month.",
                           "evidence": [ref]},
                          {"text": "A way in from the internet: no security group is open to it.",
                           "evidence": [told.ref("vpc_security")]}],
            "explains": told.explained("No flow logs")}


def _unknown_case(told: Told) -> dict[str, Any]:
    """
    A problem this script has no story for.
    """
    return {"status": "not_found", "headline": "It couldn't find what's behind this",
            "detail": "This demo's agent is a script, not a model, and it doesn't know this problem.",
            "ruled_out": [{"text": "A group of its own open to the internet beside those the page names.",
                           "evidence": [told.ref("vpc_security")]}],
            "unexplained": [{"text": "Everything else: a real model would go on from here."}]}


@dataclass(frozen=True)
class VpcStory:
    """
    One it knows: what it reads after the first look, what it says it suspects, and the case it ends with.
    """

    reads: Callable[[Told], list[tuple[str, dict[str, Any]]]]
    suspects: str
    case: Callable[[Told], dict[str, Any]]


_STORIES = (
    (_STRANDED, VpcStory(_stranded_reads, "One subnet may be on the wrong route table", _stranded_case)),
    (_PAYS_NAT, VpcStory(_nat_reads, "S3 traffic may have no way but the NAT gateway", _nat_case)),
    (_GROUP, VpcStory(_door_reads, "A rule may be open wider than it was meant to be", _door_case)))
_EMPTY = VpcStory(_no_reads, "Nothing may be running here at all", _empty_case)
_UNKNOWN = VpcStory(_no_reads, "It isn't clear yet what this comes from", _unknown_case)


def _story(told: Told) -> VpcStory:
    for pattern, story in _STORIES:
        if pattern.search(told.subject):
            return story
    return _UNKNOWN if told.results["vpc_details"]["running_in_it"] else _EMPTY


def next_vpc_step(told: Told) -> CaseMove:
    """
    What the model does next about a VPC.
    """
    if "vpc_details" not in told.results:
        return CaseMove("I'll start with how the network is set up.", [("vpc_details", {"vpc": told.name})])
    story = _story(told)
    last = told.results.get("show_case")
    if last is None:
        return CaseMove("", [show_case(headline=story.suspects, status="looking"), *story.reads(told)])
    case = story.case(told)
    if last["status"] == "looking":
        return CaseMove("", [show_case(**case)])
    return CaseMove(answer=f"{case['headline']}. {case['detail']}")
