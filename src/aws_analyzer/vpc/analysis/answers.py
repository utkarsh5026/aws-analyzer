"""
Answers to what someone asks next about a VPC, pure: why something in it can't get out, whether that's serious, who the
internet can really reach, and what the money goes on. A sentence that answers the question, then the facts it rests on.
A VPC with nothing wrong has none.
"""

from __future__ import annotations

from ..._kit.answers import COST, SERIOUS, QuickAnswer
from ..._kit.fmt import HOURS_PER_MONTH, human_money
from ..models import Interface, VpcFacts
from .cost import LEFT_OUT, nat_share
from .findings import COSTLY_A_MONTH, lambda_shares, names_of, nat_data_monthly
from .inside import things_in
from .overview import VpcOverview
from .routing import BROKEN, OUT, SERVICE_NAMES, SubnetWay, nats_in_use
from .security import OpenDoor, open_doors

STUCK = "Why can't it get out?"
ENTRY = "Can the internet get in?"
_SHOWN = 3


def _broken(overview: VpcOverview) -> list[SubnetWay]:
    return [way for way in overview.ways if way.state == BROKEN and way.residents]


def stuck_answer(overview: VpcOverview) -> QuickAnswer | None:
    """
    What's missing between the subnets where something runs and the internet, a subnet at a time.
    """
    broken = _broken(overview)
    if not broken:
        return None
    points = [f"{way.subnet.label}: {way.says}" for way in broken[:_SHOWN]]
    points.append("Being in a VPC takes a function's or notebook's own internet away. It gets it back only through a NAT "
                  "gateway, never straight through an internet gateway.")
    stranded = [i for way in broken for i in way.stranded or way.residents]
    verb = "runs" if len(things_in(stranded)) == 1 else "run"
    return QuickAnswer(STUCK, f"Where {names_of(stranded)} {verb}, the way out can't carry what's sent.", points, "bad")


def _reachable_words(overview: VpcOverview) -> str:
    services = sorted({SERVICE_NAMES.get(e.service, e.service) for e in overview.facts.endpoints
                       if e.state == "available"})
    if not services:
        return "What's inside the VPC still answers, a database there for example."
    return f"What's inside the VPC still answers, and so do its endpoints: {', '.join(services)}."


def serious_answer(overview: VpcOverview) -> QuickAnswer | None:
    """
    What being stranded does to what runs there, by how many of a Lambda function's runs it hits. None when everything
    gets out.
    """
    broken = _broken(overview)
    if not broken:
        return None
    shares = {name: share for name, share in lambda_shares(overview.ways).items() if share[0]}
    points = [_reachable_words(overview)]
    if not shares:
        return QuickAnswer(SERIOUS, "Yes, for whatever there calls something outside: it waits, then fails.", points,
                           "bad")
    name, (stuck, of) = max(shares.items(), key=lambda item: item[1][0] / item[1][1])
    points.append("A run that waits is billed until its timeout, so it costs the most when it does nothing.")
    if stuck == of:
        return QuickAnswer(SERIOUS, f"Yes: every run of {name} that calls something outside waits, then times out.",
                           points, "bad")
    points.append(f"Lambda picks one of its {of} subnets for a run, so it fails now and then, which looks like a flaky "
                  "service and isn't.")
    return QuickAnswer(SERIOUS, f"Yes: about {stuck} in {of} runs of {name} that call something outside time out.",
                       points, "bad")


def _with_public_address(doors: list[OpenDoor]) -> list[Interface]:
    return [i for door in doors for i in door.used_by if i.public_ip]


def entry_answer(overview: VpcOverview) -> QuickAnswer | None:
    """
    Whether an open security group rule lets anyone in today: it also takes a public address. None when no group in use
    is open.
    """
    facts = overview.facts
    doors = [door for door in open_doors(facts.security_groups, facts.interfaces) if door.used_by]
    if not doors:
        return None
    exposed = _with_public_address(doors)
    named = [f"{door.group.name or door.group.id} opens {door.opens} to {names_of(door.used_by)}."
             for door in doors[:_SHOWN]]
    if not exposed:
        return QuickAnswer(ENTRY, "Not today: what uses the open rules has no public address.",
                           [*named, "It would be open the day one of them gets one, or a public load balancer sends to "
                                    "it, so take the rules away anyway."], "warn")
    return QuickAnswer(ENTRY, f"Yes: anyone can knock on {names_of(exposed)}.",
                       [*named, "They still need a password or a key, but such ports are tried by strangers all day."],
                       "bad")


def _wasted_points(facts: VpcFacts, ways: list[SubnetWay], prices: dict[str, float]) -> list[str]:
    points = []
    idle = [nat.id for nat in facts.nat_gateways if nat.state == "available" and nat.id not in nats_in_use(facts)]
    if idle:
        price = human_money(len(idle) * HOURS_PER_MONTH * prices["nat_hour"])
        points.append(f"{' and '.join(idle)} carries nothing, which is {price} of it." if len(idle) == 1 else
                      f"{len(idle)} NAT gateways carry nothing, which is {price} of it.")
    data = nat_data_monthly(facts, prices)
    avoidable = sorted({SERVICE_NAMES[s] for way in ways if way.state == OUT and way.residents for s in way.pays_nat_for})
    if avoidable and data and data >= COSTLY_A_MONTH:
        points.append(f"Traffic to {' and '.join(avoidable)} is part of the NAT data, and is free through a gateway "
                      "endpoint.")
    return points


def cost_answer(overview: VpcOverview, prices: dict[str, float]) -> QuickAnswer | None:
    """
    What the VPC's bill is made of, when part of it buys nothing. None when nothing's wasted.
    """
    wasted = _wasted_points(overview.facts, overview.ways, prices)
    if not wasted or not overview.cost:
        return None
    top, share = overview.cost[0], nat_share(overview.cost)
    is_nat = top.label.startswith("NAT")
    headline = (f"Its NAT gateways are {share:.0%} of it, billed by the hour and again by the GB." if is_nat else
                f"{top.label}: {human_money(top.monthly)} of it a month.")
    parts = [f"{part.label}, {human_money(part.monthly)}/month: {part.basis}." for part in overview.cost[:_SHOWN]]
    return QuickAnswer(COST, headline, [*wasted, *parts, LEFT_OUT], "warn")


def vpc_answers(overview: VpcOverview, prices: dict[str, float]) -> list[QuickAnswer | None]:
    """
    Everything Nim can say about a VPC, None where its facts don't answer the question.
    """
    return [stuck_answer(overview), serious_answer(overview), entry_answer(overview), cost_answer(overview, prices)]
