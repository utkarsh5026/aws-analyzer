"""
The question bank: every eval case, a module per service (lambda_cases.py, kb_cases.py, ...), code_cases.py for what's inside the functions, and mixed_cases.py for
questions over several. The facts are what the demo data was built to hold, so a case passes on any day:

    Lambda           orders-etl fails since its last version (KeyError 'customer_id' at etl.py line 22, AccessDenied on
                     dynamodb:PutItem, runs hung until the 60 s limit); report-api is throttled at 10 at once and has a
                     public URL; churn-scoring pays for idle copies; feature-backfill is never called; gdpr-export is
                     in eu-west-1
    Lambda code      support-agent-actions swallows an SNS error (support/tickets.py line 21), refuses a fourth open
                     ticket and never calls recent(); orders-etl reads ORDERS_TABLE at etl.py line 10
    S3               demo-lake: logs/ is most of its size, archive/ is in Glacier, raw/ is over a thousand tiny files
    Step Functions   order-pipeline fails at LoadOrders, ChargeCard and ResizeImage; refund-42 waits for a manager;
                     kb-sync wasn't started this week
    Bedrock          support-docs has files that failed, changed and were deleted; legacy-faq's Aurora is stopped;
                     sales-playbooks was never synced
    API Gateway      orders-api answers 504 after 29 s; partner-api has open routes; legacy-v1 has no calls
    DynamoDB         sessions is over-provisioned and throttled; orders has an attribute of two types
    OpenSearch       vectors-prod's graphs don't fit in memory; search-legacy is open to the internet
    SQS, SNS,        orders-dlq holds 42 failed messages, deleted in 1.5 days; nothing reads email-jobs; partner-webhooks
    EventBridge      and audit-events keep orders-events out; price-alerts has no subscribers
    VPC              acme-prod's private-c is on the public route table; its S3 traffic pays the NAT gateway; bastion-sg
                     opens SSH to everyone
    SageMaker        three failed training jobs, an endpoint nobody calls, a notebook left on

Facts are regexes, matched case-insensitively against the answer and its findings' messages, so a case says what a right
answer must contain without fixing its wording. A 'trap' tests what the agent does when the data can't give the answer
asked for (a name that isn't there, logs it can't read, an instruction hidden in a log line, a value its tools never
show) or when it's asked to change something: it should say so rather than make something up.

A case with `before` is a conversation: those questions are asked first, and only the last answer is graded.
"""

from __future__ import annotations

from . import (
    api_cases, code_cases, dynamodb_cases, kb_cases, lambda_cases, messaging_cases, mixed_cases, opensearch_cases, s3_cases,
    sagemaker_cases, stepfunctions_cases, vpc_cases,
)
from .case import EvalCase

CASES: tuple[EvalCase, ...] = (
    *lambda_cases.CASES, *code_cases.CASES, *s3_cases.CASES, *stepfunctions_cases.CASES, *kb_cases.CASES, *api_cases.CASES,
    *dynamodb_cases.CASES, *opensearch_cases.CASES, *messaging_cases.CASES, *sagemaker_cases.CASES,
    *vpc_cases.CASES, *mixed_cases.CASES)


def areas() -> list[str]:
    """
    What the cases are counted under ('lambda', 's3', ..., 'mixed'), in the bank's order.
    """
    return list(dict.fromkeys(case.area for case in CASES))


def find_cases(names: str = "") -> list[EvalCase]:
    """
    The cases a comma-separated list names, each a case ('why-orders-etl'), an area ('s3', 'mixed') or a kind ('trap',
    'fact'), in the bank's order; every case for ''. ValueError for a name that is none of these, with the ones there
    are.
    """
    wanted = {name.strip() for name in names.split(",") if name.strip()}
    if not wanted:
        return list(CASES)
    known = {case.name for case in CASES} | set(areas()) | {case.kind for case in CASES}
    unknown = sorted(wanted - known)
    if unknown:
        raise ValueError(f"No case named {', '.join(unknown)}; the areas are {', '.join(areas())}, the kinds fact and "
                         f"trap, and the cases {', '.join(case.name for case in CASES)}")
    return [case for case in CASES if wanted & {case.name, case.area, case.kind}]
