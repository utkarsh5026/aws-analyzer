"""
A k-NN search as a Python script to copy and run: the imports, a client signed in the way the store needs, the query and
its results (opensearch-py).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

from ..._kit.pycode import PythonName, python_literal

from ..models import Collection, Domain, Endpoint

QUERY_VECTOR = PythonName("query_vector")
_LINE_WIDTH = 88
_BODY_STARTS_AT = len("body = ")
_DEFAULT_PORTS = {"https": 443, "http": 80}
_INSTALL = "# pip install opensearch-py boto3"
_INSTALL_UNSIGNED = "# pip install opensearch-py"


@dataclass
class ClientSetup:
    """
    How the code reaches a store: its address, and the AWS service ('es' for a domain, 'aoss' for a collection) and
    region its requests are signed for, or a user name and password. Without either, requests carry no sign-in.
    """

    url: str = ""
    service: str = ""
    region: str = ""
    uses_password: bool = False


def client_setup(store: Domain | Collection | Endpoint, region: str, *, uses_password: bool = False) -> ClientSetup:
    """
    How code reaches this domain, collection or address; `region` is the one a domain or a collection was read in.
    """
    if isinstance(store, Endpoint):
        return ClientSetup(store.url, store.service or "", store.region or region, uses_password)
    service = "es" if isinstance(store, Domain) else "aoss"
    return ClientSetup(store.url or "", service, region, uses_password)


def _host(url: str) -> dict[str, Any]:
    parts = urlsplit(url)
    port = parts.port or _DEFAULT_PORTS.get(parts.scheme, _DEFAULT_PORTS["https"])
    return {"host": parts.hostname or "<endpoint>", "port": port}


def _signed_client(setup: ClientSetup) -> list[str]:
    region = setup.region or "<region>"
    return [
        _INSTALL,
        "import boto3",
        "from opensearchpy import AWSV4SignerAuth, OpenSearch, RequestsHttpConnection",
        "",
        "credentials = boto3.Session().get_credentials()",
        "client = OpenSearch(",
        f"    hosts=[{_host(setup.url)!r}],",
        f"    http_auth=AWSV4SignerAuth(credentials, {region!r}, {setup.service!r}),",
        "    use_ssl=True,",
        "    verify_certs=True,",
        "    connection_class=RequestsHttpConnection,",
        ")",
    ]


def _plain_client(setup: ClientSetup) -> list[str]:
    """
    A client that signs nothing for AWS: an OpenSearch someone runs themselves, or one with its own users.
    """
    sign_in = ["    http_auth=('<user>', '<password>'),"] if setup.uses_password else []
    return [
        _INSTALL_UNSIGNED,
        "from opensearchpy import OpenSearch",
        "",
        "client = OpenSearch(",
        f"    hosts=[{_host(setup.url)!r}],",
        *sign_in,
        f"    use_ssl={not setup.url.startswith('http://')},",
        ")",
    ]


def _with_named_vector(node: Any) -> Any:
    """
    The body with its query vector as the variable's name, since its numbers fill pages.
    """
    if isinstance(node, dict):
        return {key: QUERY_VECTOR if key == "vector" and isinstance(value, list) else _with_named_vector(value)
                for key, value in node.items()}
    if isinstance(node, (list, tuple)):
        return [_with_named_vector(value) for value in node]
    return node


def query_python(body: dict[str, Any], index: str, setup: ClientSetup | None = None, *, dimension: int | None = None) -> str:
    """
    A k-NN search body as a whole opensearch-py script to copy: its imports, the client, the query and a line per
    result. The query vector is a variable to fill in; `dimension` says how many numbers it takes. Without a `setup`
    (see client_setup) the address is left to fill in.
    """
    setup = setup or ClientSetup(service="es")
    is_signed = bool(setup.service) and not setup.uses_password
    numbers = f"{dimension:,} numbers" if dimension else "the numbers"
    shown = python_literal(_with_named_vector(body), width=_LINE_WIDTH, column=_BODY_STARTS_AT)
    return "\n".join([
        *(_signed_client(setup) if is_signed else _plain_client(setup)),
        "",
        f"# {numbers} from the model that embedded the documents",
        f"{QUERY_VECTOR} = [...]",
        f"body = {shown}",
        "",
        f"response = client.search(index={index!r}, body=body)",
        "for hit in response['hits']['hits']:",
        "    print(hit['_score'], hit['_id'])",
    ])
