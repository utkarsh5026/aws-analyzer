"""
Whether a connection gets from a source (a Lambda function, a notebook, an instance, a subnet) to a destination
(the internet, an AWS service, an address), worked out from the network as read: its security groups, the subnet's
network ACL, the route its table picks, then the NAT gateway, internet gateway or endpoint on the way, each a Step
with what it does and the command that fixes it. Pure, and an approximation of what AWS does: it can't see past a
transit gateway, a peering connection or a firewall appliance, and says so ('unknown') rather than guess.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..helpers import EPHEMERAL_PORTS, GATEWAY_SERVICES, Destination, covers, label, port_words, service_name
from ..models import Endpoint, Network, Path, Reach, RouteTable, Source, Step, Subnet
from .commands import (
    acl_entry_command, egress_command, gateway_endpoint_command, igw_route_command, ingress_from_group_command,
    interface_endpoint_command, nat_route_command, new_nat_command, private_dns_command,
)
from .firewall import Peer, acl_allows_out, acl_lets_answers_in, groups_allow
from .routing import default_route, route_for

_OK, _BLOCKED, _UNKNOWN = "ok", "blocked", "unknown"
_NO_PUBLIC_ADDRESS = {
    "function": ("Lambda functions never get a public address, so an internet gateway can't carry their traffic: in "
                 "a VPC they reach the internet only through a NAT gateway (or an endpoint for an AWS service). Put "
                 "the function in private subnets whose route goes to a NAT gateway"),
    "notebook": ("The notebook's interface in the VPC has no public address, so the internet gateway can't carry its "
                 "traffic: send the subnet's traffic to a NAT gateway, or turn on the notebook's direct internet "
                 "access"),
}
_NO_PUBLIC_ADDRESS_ELSE = ("It has no public address, so the internet gateway can't carry its traffic: give it one "
                           "(an Elastic IP) or send the subnet's traffic to a NAT gateway")


@dataclass(frozen=True)
class _Way:
    """
    How the connection leaves the subnet: 'local' (inside the VPC), 'gateway endpoint', 'interface endpoint' or
    'route' (by the route table, towards the internet), the endpoint it uses, and the other end as rules see it.
    """

    kind: str
    peer: Peer
    endpoint: Endpoint | None = None


def _prefix_list(network: Network, destination: Destination) -> str:
    if destination.service not in GATEWAY_SERVICES:
        return ""
    return network.prefix_lists.get(service_name(network.region, destination.service), "")


def _interface_endpoint(network: Network, vpc_id: str, service: str) -> Endpoint | None:
    return next((e for e in network.endpoints if e.vpc_id == vpc_id and e.service == service
                 and e.kind == "Interface" and e.state.lower() == "available"), None)


def _gateway_endpoint(network: Network, table: RouteTable | None, service: str) -> Endpoint | None:
    if table is None:
        return None
    return next((e for e in network.endpoints if e.service == service and e.kind == "Gateway"
                 and table.id in e.route_table_ids), None)


def _in_vpc(network: Network, vpc_id: str, address: str) -> bool:
    vpc = network.vpc(vpc_id)
    return bool(address) and vpc is not None and any(covers(cidr, address) for cidr in vpc.cidrs)


def _way_out(network: Network, subnet: Subnet, destination: Destination) -> _Way:
    """
    How a connection to `destination` leaves `subnet`.
    """
    if destination.kind == "address" and _in_vpc(network, subnet.vpc_id, destination.address):
        groups = tuple(g for i in network.interfaces if i.private_ip == destination.address for g in i.group_ids)
        return _Way("local", Peer(cidrs=(destination.address,), group_ids=groups))
    if destination.kind == "aws":
        endpoint = _interface_endpoint(network, subnet.vpc_id, destination.service)
        if endpoint is not None and (endpoint.private_dns or destination.service not in GATEWAY_SERVICES):
            cidrs = tuple(s.cidr for s in network.subnets if s.id in endpoint.subnet_ids) or (subnet.cidr,)
            return _Way("interface endpoint", Peer(cidrs=cidrs, group_ids=tuple(endpoint.group_ids)), endpoint)
        gateway = _gateway_endpoint(network, network.route_table_for(subnet.id), destination.service)
        if gateway is not None:
            return _Way("gateway endpoint", Peer(prefix_list=_prefix_list(network, destination)), gateway)
    return _Way("route", Peer(cidrs=(destination.cidr,), prefix_list=_prefix_list(network, destination)))


def _where(way: _Way, destination: Destination) -> str:
    if way.endpoint is not None and way.kind == "interface endpoint":
        return f"the {destination.service} endpoint {way.endpoint.id}"
    return destination.label


def _group_step(network: Network, source: Source, way: _Way, destination: Destination) -> Step | None:
    """
    Whether the source's security groups let the connection out (any one of them is enough).
    """
    if not source.group_ids:
        return None
    groups = [g for g in (network.group(i) for i in source.group_ids) if g is not None]
    names = ", ".join(source.group_ids)
    if not groups:
        return Step("Security group", names, _UNKNOWN, f"Its security groups ({names}) couldn't be read.")
    ports = port_words(destination.protocol, destination.port, destination.port)
    allowed = groups_allow(groups, way.peer, outbound=True, protocol=destination.protocol, port=destination.port)
    if allowed is not None:
        group, _ = allowed
        return Step("Security group", label(group.id, group.name), _OK,
                    f"Security group {label(group.id, group.name)} lets {ports} out to {_where(way, destination)}.")
    fix = egress_command(source.group_ids[0], port=destination.port, cidr=way.peer.cidrs[0],
                         prefix_list=way.peer.prefix_list if way.kind == "gateway endpoint" else "")
    return Step("Security group", names, _BLOCKED,
                f"None of its security groups ({names}) lets {ports} out to {_where(way, destination)}, so the "
                "connection never leaves.", fix)


def _acl_steps(network: Network, subnet: Subnet, cidr: str, destination: Destination, *, where: str) -> list[Step]:
    """
    Whether the subnet's network ACL lets the connection out, and the answers back in (it's stateless).
    """
    acl = network.acl_for(subnet.id)
    if acl is None:
        return []
    out = acl_allows_out(acl, cidr=cidr, protocol=destination.protocol, port=destination.port)
    if out is not None:
        fix = acl_entry_command(acl.id, egress=True, ports=(destination.port, destination.port), cidr=cidr,
                                number=max(out.number - 1, 1))
        return [Step("Network ACL", acl.id, _BLOCKED,
                     f"Network ACL {acl.id} of {label(subnet.id, subnet.name)} (line {out.number}) stops "
                     f"{port_words(destination.protocol, destination.port, destination.port)} going out to {where}.",
                     fix)]
    back = acl_lets_answers_in(acl, cidr=cidr, protocol=destination.protocol)
    if back is not None:
        fix = acl_entry_command(acl.id, egress=False, ports=EPHEMERAL_PORTS, cidr=cidr,
                                number=max(back.number - 1, 1))
        return [Step("Network ACL", acl.id, _BLOCKED,
                     f"Network ACL {acl.id} of {label(subnet.id, subnet.name)} (line {back.number}) stops the answers "
                     f"coming back in from {where} (ports 1024-65535): network ACLs don't remember connections, so "
                     "the way back needs a line of its own.", fix)]
    return [Step("Network ACL", acl.id, _OK, f"Network ACL {acl.id} lets it out and the answers back in.")]


def _local_steps(network: Network, subnet: Subnet, source: Source, destination: Destination) -> list[Step]:
    target = next((i for i in network.interfaces if i.private_ip == destination.address), None)
    route = Step("Route", "local", _OK, f"{destination.address} is inside the VPC: the local route takes it there.")
    if target is None:
        return [route, Step("Destination", destination.address, _UNKNOWN,
                            f"Nothing this read has the address {destination.address}, so its own security group "
                            f"can't be checked: it must let {destination.port} in from {subnet.cidr}.")]
    groups = [g for g in (network.group(i) for i in target.group_ids) if g is not None]
    asker = Peer(cidrs=(subnet.cidr,), group_ids=tuple(source.group_ids))
    allowed = groups_allow(groups, asker, outbound=False, protocol=destination.protocol, port=destination.port)
    if allowed is not None:
        return [route, Step("Destination's security group", label(allowed[0].id, allowed[0].name), _OK,
                            f"{target.id}'s security group {allowed[0].id} lets it in.")]
    fix = ingress_from_group_command(target.group_ids[0], source.group_ids[0], port=destination.port) \
        if target.group_ids and source.group_ids else ""
    return [route, Step("Destination's security group", ", ".join(target.group_ids), _BLOCKED,
                        f"{target.id} ({target.description or destination.address}) doesn't let "
                        f"{port_words(destination.protocol, destination.port, destination.port)} in from here: none "
                        "of its security groups allows this source.", fix)]


def _interface_endpoint_steps(network: Network, subnet: Subnet, source: Source, endpoint: Endpoint,
                              destination: Destination) -> list[Step]:
    steps = [Step("Interface endpoint", endpoint.id, _OK,
                  f"{endpoint.id} puts {destination.service} inside the VPC, so this doesn't need the internet.")]
    if not endpoint.private_dns:
        steps.append(Step("Private DNS", endpoint.id, _UNKNOWN,
                          f"Its private DNS is off, so the SDK's usual name for {destination.service} still goes to "
                          "the public address: pass the endpoint's own DNS name as endpoint_url, or turn it on.",
                          private_dns_command(endpoint.id)))
    groups = [g for g in (network.group(i) for i in endpoint.group_ids) if g is not None]
    asker = Peer(cidrs=(subnet.cidr,), group_ids=tuple(source.group_ids))
    if groups and groups_allow(groups, asker, outbound=False, protocol="tcp", port=destination.port) is None:
        fix = ingress_from_group_command(endpoint.group_ids[0], source.group_ids[0], port=destination.port) \
            if source.group_ids else ""
        steps.append(Step("Endpoint's security group", ", ".join(endpoint.group_ids), _BLOCKED,
                          f"The endpoint's security group doesn't let HTTPS (443) in from {subnet.cidr}, so calls "
                          "time out at the endpoint.", fix))
    return steps


def _gateway_endpoint_steps(endpoint: Endpoint, destination: Destination) -> list[Step]:
    return [Step("Gateway endpoint", endpoint.id, _OK,
                 f"The route table sends {destination.service} traffic to the gateway endpoint {endpoint.id}: free, "
                 "and it doesn't go through a NAT gateway.")]


def _working_nat(network: Network, vpc_id: str) -> str:
    """
    A NAT gateway of the VPC that reaches the internet, to suggest routing to ('' when there's none).
    """
    for nat in network.nat_gateways:
        table = network.route_table_for(nat.subnet_id)
        route = default_route(table) if table else None
        if nat.vpc_id == vpc_id and nat.state == "available" and route and route.target_kind == "internet gateway":
            return nat.id
    return ""


def _public_subnet(network: Network, vpc_id: str) -> str:
    for subnet in network.subnets:
        table = network.route_table_for(subnet.id)
        route = default_route(table) if table else None
        if subnet.vpc_id == vpc_id and route and route.target_kind == "internet gateway":
            return subnet.id
    return "<public-subnet-id>"


def _no_route_fix(network: Network, subnet: Subnet, source: Source, table: RouteTable | None,
                  destination: Destination) -> str:
    table_id = table.id if table else "<route-table-id>"
    if destination.service in GATEWAY_SERVICES:
        return gateway_endpoint_command(subnet.vpc_id, network.region, destination.service, [table_id])
    nat = _working_nat(network, subnet.vpc_id)
    if nat:
        return nat_route_command(table_id, nat)
    if destination.kind == "aws":
        return interface_endpoint_command(subnet.vpc_id, network.region, destination.service, [subnet.id],
                                          source.group_ids)
    return f"{new_nat_command(_public_subnet(network, subnet.vpc_id))}\n{nat_route_command(table_id, '<nat-id>')}"


def _nat_steps(network: Network, nat_id: str, destination: Destination) -> list[Step]:
    """
    The NAT gateway, its own subnet's route to an internet gateway, and that subnet's network ACL.
    """
    nat = network.nat(nat_id)
    if nat is None:
        return [Step("NAT gateway", nat_id, _UNKNOWN, f"The route goes to {nat_id}, which couldn't be read.")]
    if nat.state != "available":
        return [Step("NAT gateway", nat.id, _BLOCKED,
                     f"The route goes to NAT gateway {label(nat.id, nat.name)}, which is {nat.state or 'not working'}: "
                     "make a new one and point the route at it.", new_nat_command(nat.subnet_id))]
    if nat.connectivity == "private":
        return [Step("NAT gateway", nat.id, _BLOCKED,
                     f"{label(nat.id, nat.name)} is a private NAT gateway: it reaches other networks, never the "
                     "internet.")]
    table = network.route_table_for(nat.subnet_id)
    out = default_route(table) if table else None
    nat_step = Step("NAT gateway", label(nat.id, nat.name), _OK,
                    f"NAT gateway {label(nat.id, nat.name)} sends it out from {nat.public_ip or 'its public address'}.")
    if out is None or out.target_kind != "internet gateway":
        igw = next((g.id for g in network.internet_gateways if nat.vpc_id in g.vpc_ids), "<igw-id>")
        return [nat_step, Step("NAT gateway's route", table.id if table else nat.subnet_id, _BLOCKED,
                               f"The NAT gateway's own subnet {nat.subnet_id} has no route to an internet gateway, so "
                               "it can't send anything out.", igw_route_command(table.id if table else "<id>", igw))]
    nat_subnet = network.subnet(nat.subnet_id)
    acl = _acl_steps(network, nat_subnet, destination.cidr, destination, where=destination.label) if nat_subnet else []
    return [nat_step, *[s for s in acl if s.verdict != _OK],
            Step("Internet gateway", out.target, _OK, f"Internet gateway {out.target} takes it to the internet.")]


def _route_steps(network: Network, subnet: Subnet, source: Source, destination: Destination) -> tuple[list[Step], str]:
    """
    The route the subnet's table picks towards the internet, and what's beyond it; with the way it goes.
    """
    table = network.route_table_for(subnet.id)
    route = route_for(table, destination.cidr) if table else None
    if route is None or route.target_kind == "local":
        return [Step("Route", table.id if table else subnet.id, _BLOCKED,
                     f"{label(subnet.id, subnet.name)} has no route to {destination.label}: its route table "
                     f"{table.id if table else '(none)'} sends nothing outside the VPC.",
                     _no_route_fix(network, subnet, source, table, destination))], ""
    if route.state == "blackhole":
        return [Step("Route", table.id, _BLOCKED,
                     f"Route table {table.id} sends it to {route.target}, which no longer exists (a blackhole).",
                     _no_route_fix(network, subnet, source, table, destination))], ""
    route_step = Step("Route", table.id, _OK, f"Route table {table.id} sends {route.destination} to {route.target}.")
    if route.target_kind == "nat":
        return [route_step, *_nat_steps(network, route.target, destination)], f"NAT gateway {route.target}"
    if route.target_kind == "internet gateway":
        return [route_step, _igw_step(source, route.target)], f"internet gateway {route.target}"
    return [route_step, Step(route.target_kind.capitalize(), route.target, _UNKNOWN,
                             f"It goes to {route.target_kind} {route.target}, which this doesn't read past: what's on "
                             "the other side decides.")], f"{route.target_kind} {route.target}"


def _igw_step(source: Source, igw_id: str) -> Step:
    if source.has_public_ip:
        return Step("Internet gateway", igw_id, _OK, f"It has a public address, and internet gateway {igw_id} takes "
                                                     "it to the internet.")
    why = _NO_PUBLIC_ADDRESS.get(source.kind, _NO_PUBLIC_ADDRESS_ELSE)
    return Step("Internet gateway", igw_id, _BLOCKED, f"{why}.")


def _direct_path(subnet_id: str, source: Source) -> Path:
    step = Step("SageMaker internet access", source.name, _OK,
                "SageMaker gives this notebook internet access of its own (direct internet access), outside the VPC.")
    return Path(subnet_id, [step], _OK, "SageMaker's own internet access")


def _way_steps(network: Network, subnet: Subnet, source: Source, way: _Way,
               destination: Destination) -> tuple[list[Step], str]:
    if way.kind == "local":
        return _local_steps(network, subnet, source, destination), "the VPC's local route"
    if way.kind == "interface endpoint" and way.endpoint is not None:
        return (_interface_endpoint_steps(network, subnet, source, way.endpoint, destination),
                f"{destination.service} interface endpoint {way.endpoint.id}")
    if way.kind == "gateway endpoint" and way.endpoint is not None:
        return _gateway_endpoint_steps(way.endpoint, destination), f"{destination.service} gateway endpoint"
    return _route_steps(network, subnet, source, destination)


def path_from(network: Network, source: Source, subnet_id: str, destination: Destination) -> Path:
    """
    The way a connection from `source` in one of its subnets goes to `destination`, step by step.
    """
    if source.direct_internet and destination.kind in ("internet", "aws"):
        return _direct_path(subnet_id, source)
    subnet = network.subnet(subnet_id)
    if subnet is None:
        return Path(subnet_id, [Step("Subnet", subnet_id, _UNKNOWN, f"Subnet {subnet_id} couldn't be read.")],
                    _UNKNOWN)
    way = _way_out(network, subnet, destination)
    steps = [s for s in [_group_step(network, source, way, destination)] if s is not None]
    staying = way.kind == "local" and covers(subnet.cidr, destination.address)
    acl_cidr = way.peer.cidrs[0]
    steps += [] if staying else _acl_steps(network, subnet, acl_cidr, destination, where=_where(way, destination))
    more, via = _way_steps(network, subnet, source, way, destination)
    path = Path(subnet_id, steps + more, via=via)
    stopped = path.stopped_at
    path.verdict = stopped.verdict if stopped else _OK
    return path


def _outside_vpc_path(source: Source, destination: Destination) -> Path:
    """
    The way out of something in no VPC: AWS's own network reaches the internet and AWS services, never a private
    address.
    """
    if destination.kind == "address":
        step = Step("Not in a VPC", source.name, _BLOCKED,
                    f"The {source.label} isn't in a VPC, so it can't reach a private address like "
                    f"{destination.address}: attach it to the VPC that address is in.")
        return Path("", [step], _BLOCKED)
    step = Step("Not in a VPC", source.name, _OK,
                f"The {source.label} isn't in a VPC: AWS's own network takes it to {destination.label}.")
    return Path("", [step], _OK, "AWS's own network")


def reach_paths(network: Network, source: Source, destination: Destination) -> Reach:
    """
    Whether `source` can connect to `destination`, as a path from each subnet it sends from.
    """
    if not source.subnet_ids:
        return Reach(source=source, destination=destination, region=network.region,
                     paths=[_outside_vpc_path(source, destination)], errors=dict(network.errors))
    paths = [path_from(network, source, subnet_id, destination) for subnet_id in source.subnet_ids]
    return Reach(source=source, destination=destination, region=network.region, paths=paths,
                 errors=dict(network.errors))


_ANSWER_WORDS = {"yes": ("Yes", "ok"), "no": ("No", "bad"), "partly": ("Only from some of its subnets", "warn"),
                 "unknown": ("Can't tell", "warn")}
_CAN_WORDS = {"yes": "can", "no": "cannot", "partly": "cannot always"}


@dataclass(frozen=True)
class ReachSummary:
    """
    A reach's answer in one sentence, the sentence under it (the way it goes, or the step that stops it) and its
    tone ('ok', 'bad' or 'warn').
    """

    headline: str
    detail: str
    tone: str


def reach_summary(reach: Reach) -> ReachSummary:
    """
    'Yes: the Lambda function orders-etl can reach S3', with 'Through NAT gateway nat-0abc.' under it; or what stops
    it.
    """
    words, tone = _ANSWER_WORDS[reach.answer]
    subject = f"the {reach.source.label}"
    if reach.answer == "unknown":
        headline = f"{words} whether {subject} reaches {reach.destination.label}"
    else:
        headline = f"{words}: {subject} {_CAN_WORDS[reach.answer]} reach {reach.destination.label}"
    if reach.answer == "yes":
        ways = sorted({p.via for p in reach.paths if p.via})
        return ReachSummary(headline, f"Through {', '.join(ways)}." if ways else "", tone)
    stopped = next((p.stopped_at for p in reach.paths if p.stopped_at is not None), None)
    return ReachSummary(headline, stopped.says if stopped else "", tone)
