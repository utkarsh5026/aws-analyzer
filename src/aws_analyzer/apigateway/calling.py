"""
Sending one test call to an API, for the browser's Test and Check-up tabs: ApiCaller, a class of its own so that neither
the View nor the agent can call an API. It sends only GET, HEAD and OPTIONS, only to the API's own execute-api address,
once (it never tries again and never follows a redirect), and reads at most BODY_MOST_BYTES of the answer. What it sends
(a token, a key) is never logged or kept.
"""

from __future__ import annotations

import re
import socket
import ssl
import time
from http.client import HTTPException, HTTPSConnection
from typing import Callable
from urllib.parse import urlsplit

from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest

from .analysis.testing import CantTest, SAFE_METHODS, TestAnswer, TestRequest
from .analyzer import APIGatewayAnalyzer

BODY_MOST_BYTES = 200_000
WAIT_SECONDS = 35.0
SERVICE = "execute-api"
_HOST_RE = re.compile(r"[a-z0-9]+\.execute-api\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?")

Transport = Callable[[TestRequest], TestAnswer]


def send_over_https(request: TestRequest) -> TestAnswer:
    """
    Send one call and read what comes back; an answer that never came has its reason in `error`.
    """
    parts = urlsplit(request.url)
    target = f"{parts.path or '/'}{f'?{parts.query}' if parts.query else ''}"
    connection = HTTPSConnection(parts.hostname or "", timeout=WAIT_SECONDS, context=ssl.create_default_context())
    started = time.perf_counter()
    try:
        connection.request(request.method, target, headers=request.headers)
        response = connection.getresponse()
        body = response.read(BODY_MOST_BYTES + 1)
        took_ms = (time.perf_counter() - started) * 1000
        headers = {name.lower(): value for name, value in response.getheaders()}
        size = int(headers.get("content-length") or len(body)) if len(body) > BODY_MOST_BYTES else len(body)
        return TestAnswer(response.status, took_ms, headers, body[:BODY_MOST_BYTES].decode("utf-8", "replace"), size)
    except socket.gaierror:
        return TestAnswer(None, 0.0, error="Its address couldn't be found from here. A private API's is known only inside its "
                          "VPC; otherwise this machine has no way out to the internet.")
    except TimeoutError:
        return TestAnswer(None, (time.perf_counter() - started) * 1000, error=f"Nothing came back in {WAIT_SECONDS:.0f} "
                          "seconds. This machine may have no way out to the internet (see its VPC and security group).")
    except (OSError, HTTPException) as exc:
        return TestAnswer(None, (time.perf_counter() - started) * 1000, error=f"The connection failed: {type(exc).__name__}.")
    finally:
        connection.close()


class ApiCaller:
    """
    Sends test calls for an analyzer's APIs (see the module's docstring), through the analyzer's `api_transport` when it
    has one (the demo's and the tests'), else the internet.
    """

    def __init__(self, core: APIGatewayAnalyzer) -> None:
        self.core = core

    def send(self, request: TestRequest) -> TestAnswer:
        """
        Send one call. CantTest when it isn't a GET, HEAD or OPTIONS to an execute-api address.
        """
        parts = urlsplit(request.url)
        if request.method not in SAFE_METHODS:
            raise CantTest(f"{request.method} can change data, so it's never sent from here.")
        if parts.scheme != "https" or parts.port or not _HOST_RE.fullmatch(parts.hostname or ""):
            raise CantTest("A test goes only to an API's own execute-api address.")
        transport: Transport = self.core.api_transport or send_over_https
        return transport(self._signed(request) if request.is_signed else request)

    def _signed(self, request: TestRequest) -> TestRequest:
        """
        The same call signed with the credentials aws-analyzer runs with.
        """
        credentials = self.core.session.get_credentials()
        if credentials is None:
            raise CantTest("This route needs an AWS signature, and there are no AWS credentials here to sign with.")
        signing = AWSRequest(method=request.method, url=request.url, headers=dict(request.headers))
        SigV4Auth(credentials.get_frozen_credentials(), SERVICE, self.core.region).add_auth(signing)
        headers = {name.lower(): value for name, value in signing.headers.items()}
        return TestRequest(request.method, request.url, headers)
