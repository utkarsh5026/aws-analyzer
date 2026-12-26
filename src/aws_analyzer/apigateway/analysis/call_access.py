"""
The permission a signed test call needs: a route guarded by IAM takes only callers whose policies, or the API's own
one, allow execute-api:Invoke on it. Pure: APIGatewayAnalyzer.call_access asks IAM about it.
"""

from __future__ import annotations

from ..._kit.preflight import PermissionNeed
from ..models import Api, Route
from .testing import PATH_PARAMETER_RE, send_method

CALL = "execute-api:Invoke"
_ANY_VALUE = "*"


def call_need(api: Api, route: Route, stage: str, account: str) -> PermissionNeed:
    """
    The permission to call a route on a stage, each value its path takes standing for any.
    """
    path = PATH_PARAMETER_RE.sub(_ANY_VALUE, route.path).lstrip("/")
    arn = f"arn:aws:execute-api:{api.region}:{account}:{api.id}/{stage}/{send_method(route)}/{path}"
    return PermissionNeed(CALL, f"call {route.key}", (arn,), arn)
