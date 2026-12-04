"""
Small, pure helpers for VPC reports: what a reference names (an ID, an ARN, a console link, a Lambda function or a
SageMaker notebook), what a destination is ('internet', 's3', '10.0.3.4:5432', 'pypi.org'), address ranges, and port
numbers in words.
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass

from .._kit.errors import _Hint


HTTPS = 443
EVERYWHERE = "0.0.0.0/0"
EVERYWHERE_V6 = "::/0"
ALL_PROTOCOLS = "-1"
EPHEMERAL_PORTS = (1024, 65535)

_ID_KINDS = {"vpc": "vpc", "subnet": "subnet", "sg": "security group", "nat": "NAT gateway",
             "eni": "interface", "i": "instance", "igw": "internet gateway", "vpce": "endpoint",
             "rtb": "route table", "acl": "network ACL"}
_ID_RE = re.compile(r"\b(vpc|subnet|sg|nat|eni|igw|vpce|rtb|acl|i)-[0-9a-f]{8,17}\b")
_REGION_RE = re.compile(r"\b([a-z]{2}(?:-gov)?-[a-z]+-\d)\b")
_REGION_PARAM_RE = re.compile(r"[?&]region=([a-z]{2}(?:-gov)?-[a-z]+-\d)\b")
_LAMBDA_ARN_RE = re.compile(r"arn:aws[\w-]*:lambda:([\w-]+):\d{12}:function:([\w-]+)")
_NOTEBOOK_ARN_RE = re.compile(r"arn:aws[\w-]*:sagemaker:([\w-]+):\d{12}:notebook-instance/([\w-]+)")
_NAMED_PREFIXES = {"lambda": "function", "function": "function", "notebook": "notebook", "sagemaker": "notebook"}

PORT_WORDS = {22: "SSH", 80: "HTTP", 443: "HTTPS", 1433: "SQL Server", 3306: "MySQL", 3389: "Remote Desktop",
              5432: "PostgreSQL", 5439: "Redshift", 6379: "Redis", 8888: "Jupyter", 9200: "OpenSearch",
              11211: "Memcached", 27017: "MongoDB"}
RISKY_PORTS = frozenset({22, 1433, 3306, 3389, 5432, 5439, 6379, 8888, 9200, 11211, 27017})

SERVICE_ALIASES = {"cloudwatch": "monitoring", "cloudwatch-logs": "logs", "ecr": "ecr.dkr", "sagemaker": "sagemaker.api",
                   "sagemaker-runtime": "sagemaker.runtime", "stepfunctions": "states", "secrets": "secretsmanager",
                   "parameter-store": "ssm", "eventbridge": "events", "apigateway": "execute-api",
                   "kinesis": "kinesis-streams", "api-gateway": "execute-api"}
AWS_SERVICES = frozenset({
    "s3", "dynamodb", "sqs", "sns", "sts", "logs", "monitoring", "secretsmanager", "ssm", "ecr.api", "ecr.dkr", "kms",
    "lambda", "states", "events", "bedrock", "bedrock-runtime", "bedrock-agent", "bedrock-agent-runtime",
    "sagemaker.api", "sagemaker.runtime", "execute-api", "athena", "glue", "ec2", "kinesis-streams", "elasticloadbalancing",
    "codeartifact.api", "codeartifact.repositories", "aoss", "es", "rds", "redshift-data", "textract", "comprehend",
})
GATEWAY_SERVICES = frozenset({"s3", "dynamodb"})
SERVICE_TITLES = {"s3": "S3", "dynamodb": "DynamoDB", "sqs": "SQS", "sns": "SNS", "sts": "STS",
                  "logs": "CloudWatch Logs", "monitoring": "CloudWatch", "secretsmanager": "Secrets Manager",
                  "ssm": "Systems Manager", "ecr.api": "ECR", "ecr.dkr": "ECR (image pulls)", "kms": "KMS",
                  "lambda": "Lambda", "states": "Step Functions", "events": "EventBridge", "bedrock": "Bedrock",
                  "bedrock-runtime": "Bedrock (models)", "bedrock-agent-runtime": "Bedrock (knowledge bases)",
                  "sagemaker.api": "SageMaker", "sagemaker.runtime": "SageMaker endpoints",
                  "execute-api": "API Gateway", "athena": "Athena", "glue": "Glue"}


@dataclass(frozen=True)
class Ref:
    """
    What a reference names: its kind ('vpc', 'subnet', 'security group', 'function', 'notebook', 'name', ...), its ID
    or name, and the region it names, when it names one.
    """

    kind: str
    id: str
    region: str = ""


def parse_ref(text: str) -> Ref:
    """
    'vpc-0abc...', an ARN, a console link, 'lambda:orders-etl', a Lambda or SageMaker notebook ARN, or a plain name ->
    a Ref. A plain name is kind 'name': a Lambda function, a notebook instance or a Name tag, found when it's read.
    """
    text = (text or "").strip()
    if not text:
        raise _Hint("Name what to look at: a VPC, subnet, security group or instance ID, a Lambda function or a "
                    "SageMaker notebook instance ('lambda:orders-etl', 'notebook:research').")
    region = _REGION_PARAM_RE.search(text) or _REGION_RE.search(text)
    for pattern, kind in ((_LAMBDA_ARN_RE, "function"), (_NOTEBOOK_ARN_RE, "notebook")):
        found = pattern.search(text)
        if found:
            return Ref(kind, found.group(2), found.group(1))
    found = _ID_RE.search(text)
    if found:
        return Ref(_ID_KINDS[found.group(1)], found.group(0), region.group(1) if region else "")
    prefix, _, rest = text.partition(":")
    if rest and prefix.lower() in _NAMED_PREFIXES:
        return Ref(_NAMED_PREFIXES[prefix.lower()], rest.strip())
    return Ref("name", text)


def name_of(tags: list[dict[str, str]] | None) -> str:
    """
    The Name tag of a resource, or ''.
    """
    for tag in tags or []:
        if tag.get("Key") == "Name":
            return tag.get("Value", "")
    return ""


def label(resource_id: str, name: str) -> str:
    """
    'subnet-0abc (private-a)', or the ID alone when it has no name.
    """
    return f"{resource_id} ({name})" if name else resource_id


def network_of(cidr: str) -> ipaddress.IPv4Network | ipaddress.IPv6Network | None:
    """
    An address range from its CIDR (or a single address), or None for something else (a prefix list's ID).
    """
    try:
        return ipaddress.ip_network(cidr, strict=False)
    except ValueError:
        return None


def covers(outer: str, inner: str) -> bool:
    """
    Whether the range `outer` holds all of `inner` ('0.0.0.0/0' holds everything of its family).
    """
    outer_net, inner_net = network_of(outer), network_of(inner)
    if outer_net is None or inner_net is None or outer_net.version != inner_net.version:
        return False
    return inner_net.subnet_of(outer_net)  # type: ignore[arg-type]


def prefix_length(cidr: str) -> int:
    """
    '10.0.1.0/24' -> 24; -1 for something that isn't a range.
    """
    network = network_of(cidr)
    return network.prefixlen if network is not None else -1


def usable_addresses(cidr: str) -> int:
    """
    How many addresses a subnet can hand out: its size less the five AWS keeps.
    """
    network = network_of(cidr)
    return max(network.num_addresses - 5, 0) if network is not None else 0


def is_private_address(text: str) -> bool:
    """
    Whether an address or range is in a private range (10/8, 172.16/12, 192.168/16, ...).
    """
    network = network_of(text)
    return bool(network is not None and network.is_private)


def port_words(protocol: str, from_port: int | None, to_port: int | None) -> str:
    """
    ('tcp', 22, 22) -> 'SSH (22)'; ('-1', ...) -> 'every port'; ('tcp', 0, 65535) -> 'every TCP port'.
    """
    if protocol == ALL_PROTOCOLS:
        return "every port"
    name = {"6": "tcp", "17": "udp", "1": "icmp"}.get(protocol, protocol).upper()
    if name == "ICMP":
        return "ICMP (ping)"
    if from_port is None or (from_port in (0, -1) and to_port in (65535, -1)):
        return f"every {name} port"
    if from_port == to_port:
        word = PORT_WORDS.get(from_port)
        return f"{word} ({from_port})" if word else f"{name} {from_port}"
    return f"{name} {from_port}-{to_port}"


def service_name(region: str, service: str) -> str:
    """
    ('us-east-1', 's3') -> 'com.amazonaws.us-east-1.s3', the name a VPC endpoint is made for.
    """
    return f"com.amazonaws.{region}.{service}"


def short_service(name: str) -> str:
    """
    'com.amazonaws.us-east-1.s3' -> 's3'; 'com.amazonaws.vpce.us-east-1.vpce-svc-0abc' -> 'vpce-svc-0abc'.
    """
    parts = name.split(".")
    if len(parts) >= 4 and parts[0] == "com" and parts[1] == "amazonaws":
        rest = parts[3:] if _REGION_RE.fullmatch(parts[2]) else parts[4:]
        return ".".join(rest) or name
    return name


@dataclass(frozen=True)
class Destination:
    """
    Where a connection goes: 'internet' (a public host), 'aws' (an AWS service by its endpoint name: 's3', 'sqs',
    'bedrock-runtime'), or 'address' (an IP address or range), with the port and protocol it uses and how to say it.
    """

    kind: str
    label: str
    service: str = ""
    address: str = ""
    port: int = HTTPS
    protocol: str = "tcp"

    @property
    def cidr(self) -> str:
        """
        The range the firewall rules are checked against: the address, else anywhere on the internet.
        """
        return self.address or EVERYWHERE


def _split_port(text: str) -> tuple[str, int | None]:
    host, colon, port = text.rpartition(":")
    if colon and port.isdigit() and host.count(":") == 0:
        return host, int(port)
    return text, None


def _strip_url(text: str) -> str:
    text = re.sub(r"^[a-z]+://", "", text.strip().lower())
    return text.split("/", 1)[0]


def parse_destination(text: str) -> Destination:
    """
    'internet', 'pypi.org', 'https://api.openai.com', 's3', 'sqs', 'bedrock-runtime', 'cloudwatch', '10.0.3.4:5432' or
    '10.0.3.0/24' -> a Destination. HTTPS (443) unless a port is given.
    """
    raw = (text or "internet").strip()
    host, port = _split_port(_strip_url(raw) if "/" not in raw or "://" in raw else raw.lower())
    port = port or HTTPS
    if host in ("internet", "the internet", "web", "public", ""):
        return Destination("internet", "the internet", port=port)
    service = SERVICE_ALIASES.get(host, host)
    if service.startswith("com.amazonaws."):
        service = short_service(service)
    if service in AWS_SERVICES:
        return Destination("aws", SERVICE_TITLES.get(service, f"AWS {service}"), service=service, port=port)
    if network_of(host) is not None:
        kind = "address" if is_private_address(host) else "internet"
        return Destination(kind, f"{host} port {port}", address=host, port=port)
    return Destination("internet", f"{host} (on the internet)", port=port)
