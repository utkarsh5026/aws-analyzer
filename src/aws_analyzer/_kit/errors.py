"""
AWS errors: their codes, the permission a denied call needs, and `_Hint` for a question back to the user.
"""

from __future__ import annotations

import re

from botocore.exceptions import BotoCoreError, ClientError

_OTHER_DENIED_CODES = frozenset({"UnauthorizedOperation", "AuthorizationError", "AllAccessDisabled", "Forbidden", "403"})
_NAMES_ACTION = re.compile(r"not authorized to perform:?\s*[\w-]+:\w+")
_ENCODED_REASON = re.compile(r"\s*Encoded authorization failure message: \S+")
_S3_PERMISSIONS = {
    "ListBuckets": "s3:ListAllMyBuckets", "ListObjectsV2": "s3:ListBucket", "HeadBucket": "s3:ListBucket",
    "ListObjectVersions": "s3:ListBucketVersions", "ListMultipartUploads": "s3:ListBucketMultipartUploads",
    "GetObject": "s3:GetObject", "HeadObject": "s3:GetObject", "GetObjectTagging": "s3:GetObjectTagging",
}


def _error_code(exc: ClientError) -> str:
    return exc.response.get("Error", {}).get("Code", "Unknown")


def _error_name(exc: ClientError | BotoCoreError) -> str:
    return _error_code(exc) if isinstance(exc, ClientError) else type(exc).__name__


def _is_denied(code: str) -> bool:
    """
    Whether an error code says the caller isn't allowed: 'AccessDeniedException', EC2's 'UnauthorizedOperation', SNS's
    'AuthorizationError', the bare '403' S3 answers a HEAD with.
    """
    return "denied" in code.lower() or code in _OTHER_DENIED_CODES


def _why(code: str, permission: str) -> str:
    """
    ('AccessDeniedException', 's3:GetObject') -> 'AccessDeniedException; needs s3:GetObject'. Other codes stay
    as they are.
    """
    return f"{code}; needs {permission}" if _is_denied(code) else code


def _aws_refusal(exc: ClientError) -> str:
    """
    'AWS refused it (AccessDeniedException): User: ... is not authorized to perform: lambda:GetFunction ...', in AWS's
    own words. S3 often says only 'Access Denied', so the permission the call needs is added: '...; needs
    s3:GetObject'. EC2's encoded reason, a long blob only `aws sts decode-authorization-message` reads, is left out.
    """
    code = _error_code(exc)
    message = _ENCODED_REASON.sub("", exc.response.get("Error", {}).get("Message", ""))
    words = f"AWS refused it ({code}): {message}".rstrip(": ")
    permission = _S3_PERMISSIONS.get(exc.operation_name, "")
    if permission and _is_denied(code) and not _NAMES_ACTION.search(message):
        return f"{words.rstrip('.')}; needs {permission}"
    return words


class _Hint(ValueError):
    """
    A question back to the user (e.g. which knowledge base), shown as a plain note rather than an error.
    """


class _NotThere(_Hint):
    """
    A name that was looked up and isn't there, with the closest ones: an answer in itself, not a read that failed.
    """
