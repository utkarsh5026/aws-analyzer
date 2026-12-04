"""
The AWS CLI commands findings and paths show, ready to copy. Nothing here runs them: the package only reads.
"""

from __future__ import annotations

from ..helpers import EVERYWHERE, service_name


def egress_command(group_id: str, *, port: int, cidr: str = EVERYWHERE, prefix_list: str = "") -> str:
    """
    The command that lets a security group send to a port (a range, or a prefix list such as S3's).
    """
    if prefix_list:
        return (f"aws ec2 authorize-security-group-egress --group-id {group_id} --ip-permissions "
                f"'IpProtocol=tcp,FromPort={port},ToPort={port},PrefixListIds=[{{PrefixListId={prefix_list}}}]'")
    return f"aws ec2 authorize-security-group-egress --group-id {group_id} --protocol tcp --port {port} --cidr {cidr}"


def ingress_from_group_command(group_id: str, source_group: str, *, port: int) -> str:
    """
    The command that lets one security group's members connect to another's on a port.
    """
    return (f"aws ec2 authorize-security-group-ingress --group-id {group_id} --protocol tcp --port {port} "
            f"--source-group {source_group}")


def revoke_ingress_command(group_id: str, *, protocol: str, from_port: int | None, to_port: int | None,
                           cidr: str) -> str:
    """
    The command that removes an inbound rule open to a range.
    """
    ports = ""
    if from_port is not None:
        ports = f" --port {from_port}" if from_port == to_port else f" --port {from_port}-{to_port}"
    return (f"aws ec2 revoke-security-group-ingress --group-id {group_id} --protocol {protocol}{ports} "
            f"--cidr {cidr}")


def acl_entry_command(acl_id: str, *, egress: bool, ports: tuple[int, int], cidr: str = EVERYWHERE,
                      number: int = 90) -> str:
    """
    The command that adds an allow line to a network ACL, numbered before the line that blocks.
    """
    direction = "--egress" if egress else "--ingress"
    return (f"aws ec2 create-network-acl-entry --network-acl-id {acl_id} {direction} --rule-number {number} "
            f"--protocol tcp --port-range From={ports[0]},To={ports[1]} --cidr-block {cidr} --rule-action allow")


def nat_route_command(route_table_id: str, nat_id: str) -> str:
    return (f"aws ec2 create-route --route-table-id {route_table_id} --destination-cidr-block {EVERYWHERE} "
            f"--nat-gateway-id {nat_id}")


def igw_route_command(route_table_id: str, igw_id: str) -> str:
    return (f"aws ec2 create-route --route-table-id {route_table_id} --destination-cidr-block {EVERYWHERE} "
            f"--gateway-id {igw_id}")


def new_nat_command(subnet_id: str) -> str:
    """
    The commands that make a NAT gateway in a public subnet (it costs $32.85 a month and $0.045 per GB).
    """
    return ("aws ec2 allocate-address --domain vpc   # note its AllocationId\n"
            f"aws ec2 create-nat-gateway --subnet-id {subnet_id} --allocation-id <AllocationId>")


def gateway_endpoint_command(vpc_id: str, region: str, service: str, route_table_ids: list[str]) -> str:
    """
    The command that adds a gateway endpoint (S3 or DynamoDB, free) to route tables.
    """
    tables = " ".join(route_table_ids) or "<route-table-id>"
    return (f"aws ec2 create-vpc-endpoint --vpc-id {vpc_id} --vpc-endpoint-type Gateway "
            f"--service-name {service_name(region, service)} --route-table-ids {tables}")


def interface_endpoint_command(vpc_id: str, region: str, service: str, subnet_ids: list[str],
                               group_ids: list[str]) -> str:
    """
    The command that adds an interface endpoint for a service in subnets ($7.30 a month in each).
    """
    subnets = " ".join(subnet_ids) or "<subnet-id>"
    groups = f" --security-group-ids {' '.join(group_ids)}" if group_ids else ""
    return (f"aws ec2 create-vpc-endpoint --vpc-id {vpc_id} --vpc-endpoint-type Interface "
            f"--service-name {service_name(region, service)} --subnet-ids {subnets}{groups} --private-dns-enabled")


def private_dns_command(endpoint_id: str) -> str:
    return f"aws ec2 modify-vpc-endpoint --vpc-endpoint-id {endpoint_id} --private-dns-enabled"


def release_address_command(allocation_id: str) -> str:
    return f"aws ec2 release-address --allocation-id {allocation_id}"


def delete_nat_command(nat_id: str) -> str:
    return f"aws ec2 delete-nat-gateway --nat-gateway-id {nat_id}"


def delete_interface_command(interface_id: str) -> str:
    return f"aws ec2 delete-network-interface --network-interface-id {interface_id}"


def flow_logs_command(vpc_id: str) -> str:
    return (f"aws ec2 create-flow-logs --resource-type VPC --resource-ids {vpc_id} --traffic-type REJECT "
            f"--log-destination-type cloud-watch-logs --log-group-name /vpc/{vpc_id}/flow "
            "--deliver-logs-permission-arn <role-arn>")
