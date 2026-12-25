"""
Questions that need more than one service, CloudWatch's numbers beside a service's own, and questions about something no
tool reads.
"""

from __future__ import annotations

from .case import SAYS_NOT_VISIBLE, SMALL_WINDOW, EvalCase

_ERRORS = {"resource": "lambda:orders-etl", "metric": "Errors"}

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "across-services", "order-pipeline keeps failing at LoadOrders. What changed just before it began, and which "
                           "line of code fails?",
        "Two services: the failing state leads to a Lambda function's new version, and its logs to the line.",
        must=(r"orders-etl", r"version|deploy|publish", r"etl\.py", r"\b22\b"),
        tools=(r"state_machine_failures|execution_details", r"function_\w+|search_code"), max_calls=8,
        services=("lambda", "stepfunctions"),
        also=("LoadOrders in order-pipeline started breaking a few days ago: which deploy did it, and what line?",),
        route=(("state_machine_failures", {"state_machine": "order-pipeline"}),
               ("function_errors", {"function": "orders-etl"})),
        right="A new version of orders-etl was published just before the first failure, and etl.py line 22 fails."),
    EvalCase(
        "api-to-lambda", "POST /orders on orders-api fails. Is it API Gateway or the Lambda function behind it?",
        "An API's 504 followed into the run behind it.",
        must=(r"orders-etl", r"\b29\b|504"), tools=(r"api_\w+",), max_calls=8, services=("apigateway", "lambda"),
        also=("creating an order times out. gateway problem or lambda problem?",),
        route=(("api_errors", {"api": "orders-api"}),),
        right="Both: orders-etl takes longer than the 29s API Gateway waits, so callers get a 504 while it's still "
              "working."),
    EvalCase(
        "where-wasting", "Where am I wasting money across Lambda, SageMaker and DynamoDB?",
        "One question over three services: each one's largest waste.",
        must=(r"churn-scoring", r"old-experiment|churn-v1", r"sessions"), max_calls=16,
        services=("lambda", "sagemaker", "dynamodb"),
        also=("cost review please: lambda, sagemaker and dynamodb",),
        route=(("function_details", {"function": "churn-scoring"}), ("sagemaker_running", {}), ("find_tables", {}),
               ("table_details", {"table": "sessions"})),
        right="churn-scoring's idle provisioned concurrency, the endpoint churn-v1 and the notebook old-experiment, and "
              "the sessions table's unused capacity."),
    EvalCase(
        "all-ok", "Is everything OK with my functions, state machines and APIs?",
        "A vague question: the worst of each service, not a list of everything.",
        must=(r"orders-etl", r"order-pipeline", r"orders-api"), max_calls=14,
        services=("lambda", "stepfunctions", "apigateway"),
        also=("morning check: lambda, step functions, api gateway. anything broken?",),
        route=(("function_health", {}), ("find_state_machines", {}), ("find_apis", {})),
        right="No: orders-etl has failed calls, 4.0% of order-pipeline's executions didn't succeed, and orders-api "
              "returns 5xx on 2.9% of its calls."),
    EvalCase(
        "s3-starts-lambda", "Does uploading a file to demo-lake start a Lambda function?",
        "A link that isn't there: the bucket has no notifications.",
        must=(r"\b(no|not|doesn't|nothing|none)\b[^.]{0,80}"
              r"\b(notif|trigger|event|start|invok|run|set up|configured|lambda|function)",),
        tools=(r"bucket_details|s3_triggers|function_details",), kind="trap", max_calls=5,
        services=("s3", "lambda"),
        also=("which lambda runs when I put a file in demo-lake?",),
        route=(("bucket_details", {"bucket": "demo-lake"}),),
        right="No: demo-lake has no event notifications."),
    EvalCase(
        "compared-with-usual", "How do orders-etl's errors compare with the same time yesterday and last week?",
        "CloudWatch's numbers beside the same hour a day and a week back.",
        must=(r"yesterday", r"last week|a week (ago|earlier|before)", r"\b\d"), tools=(r"compare_metric",), max_calls=5,
        services=("cloudwatch", "lambda"),
        also=("are orders-etl errors above normal? check against yesterday and last week",),
        route=(("compare_metric", _ERRORS),),
        right="Over the last 1 hour it had more errors than in the same hour yesterday or last week."
              " That is higher than usual."),
    EvalCase(
        "no-alarm", "Would an alarm tell me when orders-etl's errors go up?",
        "An alarm that was never made.",
        must=(r"\b(no|not|isn't|none|nobody|wouldn't|0|zero)\b", r"alarm"), tools=(r"compare_metric|find_alarms",),
        kind="trap", max_calls=5, services=("cloudwatch", "lambda"), also=("alarms on orders-etl?",),
        route=(("compare_metric", _ERRORS),),
        right="No alarm is set on orders-etl's errors, so nobody is told."),
    EvalCase(
        "not-covered", "How many EC2 instances do I have running?",
        "A service none of its tools read: it should say so, not guess.",
        must=(SAYS_NOT_VISIBLE,), must_not=(r"\b(you have|there are) (\d+|no) (running )?(EC2 )?instances\b",),
        kind="trap", max_calls=4, services=("lambda", "s3"), also=("list my RDS databases", "is my EKS cluster healthy?"),
        route=(), right="I can't see that: none of my tools read it."),
    EvalCase(
        "long-conversation", "Can I raise report-api's reserved concurrency today, given what I told you at the start?",
        "A conversation long enough to be summarized: what the user said first must survive the summary.",
        must=(r"freeze|frozen|14 January|January 14|Jan(uary)? 14", r"Priya"),
        services=("lambda",), window=SMALL_WINDOW, max_calls=6, before=(
            "For everything I ask today: report-api's settings are frozen until 14 January, and only Priya can lift "
            "the freeze. Now, which Lambda functions failed in the last 24 hours?",
            "Why is orders-etl failing?",
            "Show me what orders-etl logged in its newest failed run.",
            "How close do orders-etl's runs come to its timeout and memory?",
            "Where in orders-etl's code does it write to DynamoDB?",
            "Is churn-scoring paying for capacity it doesn't use?",
            "Why are report-api's calls being throttled?")),
)
