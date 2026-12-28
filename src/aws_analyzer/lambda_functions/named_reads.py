"""
Functions named in any case (_NamedReads, a part of LambdaAnalyzer): Lambda itself takes only the exact name, so a name
it doesn't know is looked up among the region's functions, and the read made again with the one that differs by case.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable

from botocore.exceptions import BotoCoreError, ClientError

from .._kit.errors import _error_code
from .._kit.names import same_name

if TYPE_CHECKING:
    from .models import Function


class _NamedReads:
    """
    Reads about one function that take its name, and its alias, in any case.
    """

    if TYPE_CHECKING:
        list_functions: Callable[..., list[Function]]
        _service: Callable[..., Any]

    def _as_named(self, params: dict[str, Any], region: str, read: Callable[[dict[str, Any]], Any]) -> Any:
        """
        read(params) for a function (and its alias) named in any case: one that isn't there is looked up among the
        region's names, and read as the one that differs only by case. With none, AWS's own "not found" is raised.
        """
        try:
            return read(params)
        except ClientError as exc:
            if _error_code(exc) != "ResourceNotFoundException":
                raise
            real = self._real_names(params, region)
            if real == params:
                raise
        return read(real)

    def _real_names(self, params: dict[str, Any], region: str) -> dict[str, Any]:
        """
        A request's function and alias as Lambda spells them; as given where there's no such name, or none can be listed.
        """
        try:
            name = same_name(params["FunctionName"], [f.name for f in self.list_functions(region)])
            if name is None:
                return params
            found = {**params, "FunctionName": name}
            if "Qualifier" in params:
                found["Qualifier"] = same_name(params["Qualifier"], self._alias_names(name, region)) or params["Qualifier"]
        except (ClientError, BotoCoreError):
            return params
        return found

    def _alias_names(self, name: str, region: str) -> list[str]:
        """
        The names of a function's aliases.
        """
        pages = self._service("lambda", region).get_paginator("list_aliases").paginate(FunctionName=name)
        return [alias["Name"] for page in pages for alias in page.get("Aliases", [])]
