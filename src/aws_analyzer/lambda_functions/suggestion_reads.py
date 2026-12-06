"""
What LambdaAnalyzer reads from AWS Compute Optimizer: its memory suggestions for a region's functions, or for one
(GetLambdaFunctionRecommendations). Compute Optimizer answers OptInRequiredException until it's turned on for the
account; that, and any other refusal, comes back as MemorySuggestions.error instead of raising.
"""

from __future__ import annotations

from typing import Any, Callable

from botocore.exceptions import ClientError

from .._kit.errors import _error_code

from .helpers import _pages
from .models import MemorySuggestions
from .analysis.suggestions import suggestions_by_arn


class _SuggestionReads:
    """
    memory_suggestions(); a mixin of LambdaAnalyzer, which gives it region and _service.
    """

    region: str
    _service: Callable[..., Any]

    def memory_suggestions(self, *, region: str | None = None, arns: list[str] | None = None) -> MemorySuggestions:
        """
        AWS Compute Optimizer's memory suggestions for the functions in `region` (default: the analyzer's), or only
        for `arns`, by unqualified function ARN. When Compute Optimizer isn't turned on or can't be read, .error says
        why and there are none.
        """
        where = region or self.region
        found = MemorySuggestions(where)
        optimizer = self._service("compute-optimizer", where)
        asked = {"functionArns": arns} if arns else {}
        try:
            recs = _pages(optimizer, "get_lambda_function_recommendations", "lambdaFunctionRecommendations", **asked)
        except ClientError as exc:
            found.error = _error_code(exc)
            return found
        found.by_arn = suggestions_by_arn(recs)
        return found
