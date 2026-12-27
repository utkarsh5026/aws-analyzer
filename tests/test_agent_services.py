"""
The agent's toolkits for Step Functions, API Gateway, SageMaker, DynamoDB, OpenSearch and SQS / SNS /
EventBridge, each run on the fakes its own service's tests use, and through the agent's runtime: what the model reads,
the Lambda run a failed step or call leads to, what the guard lets through, and what never reaches the model.
"""

import json
from datetime import datetime, timedelta, timezone

import boto3
import pytest
from fake_apigateway import TIMEOUT_RUN, cloudwatch as apigw_cloudwatch, now_utc, seed as seed_apis
from fake_messaging import seed as seed_messaging
from fake_sagemaker import fake_clients as sagemaker_clients
from fake_stepfunctions import FAILED_RUN, clients as sfn_clients, lambda_lines
from moto import mock_aws
from test_agent import calls, says, scripted
from test_lambda_functions import create, lambda_clients, put_logs
from test_opensearch import bedrock, cloudwatch as os_cloudwatch, cluster, make_domain, serverless, sts

from aws_analyzer.agent import (
    AgentAnalyzer, AgentView, Budget, DEFAULT_TOOLKITS, ReadOnlyError, summarize_running,
)
from aws_analyzer.agent.toolkits.apigateway_tools import APIGatewayToolkit
from aws_analyzer.agent.toolkits.messaging_tools import private_text
from aws_analyzer.agent.window.chat import _SERVICES, _badges, _tool_words
from aws_analyzer.agent.window.tool_words import _TOOL_WORDS
from aws_analyzer.agent.answers import ToolCall, services_of
from aws_analyzer.apigateway import APIGatewayAnalyzer
from aws_analyzer.lambda_functions import LambdaAnalyzer
from aws_analyzer.messaging import MessagingAnalyzer
from aws_analyzer.opensearch import OpenSearchAnalyzer
from aws_analyzer.sagemaker_env import Billable, RunningReport, SageMakerAnalyzer
from aws_analyzer.stepfunctions import StepFunctionsAnalyzer

REGION = "us-east-1"
NEW_KITS = ("stepfunctions", "apigateway", "sagemaker", "dynamodb", "opensearch", "messaging", "vpc")


def tool(core, name):
    return next(t for t in core.tools() if t.__name__ == name)


def test_every_agent_gets_the_new_toolkits_by_default():
    assert DEFAULT_TOOLKITS[:3] == ("lambda", "s3", "bedrock_kb") and set(NEW_KITS) <= set(DEFAULT_TOOLKITS)
    core = AgentAnalyzer(region=REGION)
    names = [fn.__name__ for fn in core.tools()]
    assert len(names) == len(set(names))
    for expected in ("find_state_machines", "execution_details", "api_errors", "training_job", "table_shape",
                     "check_vectors", "follow_message"):
        assert expected in names
    reads = core.reads
    assert reads["api_errors"][0] == "apigateway:GET" and "states:GetExecutionHistory" in reads["execution_details"]
    assert "dynamodb:Scan" in reads["table_shape"]
    with pytest.raises(ValueError, match="cores= has no toolkit 'stepfunction'. Did you mean 'stepfunctions'"):
        AgentAnalyzer(region=REGION, cores={"stepfunction": object()})


def test_each_toolkit_has_a_badge_and_words_in_the_window():
    assert _SERVICES["states"].title == "AWS Step Functions" and _SERVICES["apigateway"].title == "Amazon API Gateway"
    for name in NEW_KITS:
        kit = AgentAnalyzer(region=REGION, toolkits=[name]).toolkit(name)
        assert all(fn.__name__ in _TOOL_WORDS for fn in kit.tools())
        assert {service for reads in kit.reads.values() for service in services_of(reads)} <= set(_SERVICES)
    assert _badges(["es", "aoss", "lambda"]).count('class="ag-svc ') == 2
    running = ToolCall("execution_details", {"execution": "order-pipeline/ord-7f3a"}, first="execution")
    assert _tool_words(running, running=True) == "following order-pipeline/ord-7f3a step by step"
    assert _tool_words(ToolCall("api_errors", {"api": "orders-api"}, first="api"), running=False) == \
        "found why orders-api's calls fail"





@pytest.fixture
def sfn_world():
    """
    acme's state machines on fake Step Functions clients, and orders-etl in moto with the run that broke ord-7f3a.
    """
    now = datetime.now(timezone.utc).replace(microsecond=0)
    with mock_aws():
        role = boto3.client("iam").create_role(RoleName="etl", AssumeRolePolicyDocument="{}")["Role"]["Arn"]
        create("orders-etl", role)
        lam = LambdaAnalyzer(region=REGION, clients={"lambda": lambda_clients()})
        sfn = StepFunctionsAnalyzer(region=REGION, clients=sfn_clients(now))
        sfn.max_workers = 1
        scheduled = sfn.execution("order-pipeline/ord-7f3a", logs=False).failed_step.attempts[-1].scheduled
        put_logs("/aws/lambda/orders-etl", lambda_lines(scheduled))
        yield AgentAnalyzer(region=REGION, toolkits=["lambda", "stepfunctions"], lambda_core=lam,
                            cores={"stepfunctions": sfn})


def test_a_failed_workflow_leads_to_the_lambda_run_that_broke_it(sfn_world):
    core = sfn_world
    found = tool(core, "find_state_machines")()
    assert found["complete"] and found["state_machines"][0]["numbers"]["unsuccessful"] >= 1
    pipeline = next(m for m in found["state_machines"] if m["name"] == "order-pipeline")
    assert pipeline["numbers"]["unsuccessful_pct"] == 4.0 and "orders-etl" in pipeline["lambda_functions"]

    failures = tool(core, "state_machine_failures")("order-pipeline")
    top = failures["groups"][0]
    assert (top["state"], top["error"], top["share_pct"]) == ("LoadOrders", "KeyError", 60.0)
    assert top["lambda_run"] == {"function": "orders-etl", "request_id": FAILED_RUN}
    assert top["newest"]["execution"] == "order-pipeline/ord-7f3a"
    assert failures["findings"][0]["level"] == "warn"
    assert failures["region"] == REGION and failures["window"]["hours"] == 168.0

    compared = tool(core, "compare_with_success")("order-pipeline/ord-7f3a")
    assert compared["complete"] and compared["compared_with"]["name"] == "ord-cfae"
    assert compared["input_fields_that_differ"] == [
        {"field": "customer_id", "difference": "missing", "here": None, "there": '"C-4471"'}]
    assert [s["state"] for s in compared["states_that_differ"]] == ["ChargeCard", "LoadOrders"]
    assert compared["findings"][0]["message"].startswith("ord-7f3a's input has no customer_id")

    detail = tool(core, "execution_details")("order-pipeline/ord-7f3a")
    assert detail["failed_step"]["state"] == "LoadOrders" and detail["status"] == "FAILED"
    run = detail["lambda_run"]
    assert run["request_id"] == FAILED_RUN and run["found"] == "found by its request ID" and run["status"] == "failed"
    assert run["in_code"][0]["file"] == "etl.py" and run["in_code"][0]["line"] == 22
    assert any("KeyError: 'customer_id'" in line for line in run["lines"])
    json.dumps(detail)


def test_the_stepfunctions_toolkit_reads_lambda_through_the_lambda_toolkit():
    core = AgentAnalyzer(region=REGION, toolkits=["lambda", "stepfunctions"])
    kit = core.toolkit("stepfunctions")
    assert kit.analyzer.lambda_core is core.toolkit("lambda").analyzer
    prompt = kit.instructions(core.budget)
    assert "function_logs(function,\n  search=request_id)" in prompt
    alone = AgentAnalyzer(region=REGION, toolkits=["stepfunctions"]).toolkit("stepfunctions")
    assert "function_logs" not in alone.instructions(Budget())


def test_an_execution_that_isnt_there_names_the_close_machines(sfn_world):
    out = tool(sfn_world, "state_machine_details")("order-pipe")
    assert out["complete"] is False and "No state machine named 'order-pipe'" in out["error"]
    assert "order-pipeline" in out["error"]





@pytest.fixture
def apigw_world():
    with mock_aws():
        ids = seed_apis(now_utc())
        apis = APIGatewayAnalyzer(region=REGION, clients={"cloudwatch": apigw_cloudwatch(ids)},
                                  lambda_core=LambdaAnalyzer(region=REGION))
        apis.max_workers = 1
        yield AgentAnalyzer(region=REGION, toolkits=["lambda", "apigateway"], cores={"apigateway": apis})


def test_a_504_leads_to_the_lambda_run_that_took_too_long(apigw_world):
    core = apigw_world
    found = tool(core, "find_apis")()
    assert found["apis"][0]["name"] == "orders-api" and found["apis"][0]["share_of_5xx_pct"] > 90

    errors = tool(core, "api_errors")("orders-api")
    top = errors["groups"][0]
    assert (top["status"], top["route"]) == (504, "POST /orders") and top["newest"]["lambda_request_id"] == TIMEOUT_RUN
    run = errors["lambda_run"]
    assert run["function"] == "orders-etl" and run["found"] and run["duration_ms"] > 29_000
    assert run["lines"][0].endswith(f"START RequestId: {TIMEOUT_RUN} Version: $LATEST")

    one = tool(core, "api_calls")("orders-api", since="24h", search=TIMEOUT_RUN)
    assert one["window"]["hours"] == 24.0 and one["region"] == REGION
    assert one["matching"] == 1 and one["lambda_run"]["request_id"] == TIMEOUT_RUN
    failing = tool(core, "api_calls")("orders-api", since="24h", status="5")
    assert failing["matching"] == sum(n for status, n in failing["statuses"].items() if status.startswith("5"))

    details = tool(core, "api_details")("orders-api")
    post = next(r for r in details["routes"] if r["route"] == "POST /orders")
    assert post["lambda_function"] == "orders-etl" and post["timeout_ms"] == 29_000


def test_a_log_that_records_lambdas_request_ids_is_not_said_to_lack_them(apigw_world):
    api_calls = tool(apigw_world, "api_calls")
    assert "no_lambda_request_ids" not in api_calls("orders-api", since="24h")
    assert "no_lambda_request_ids" in api_calls("search-api", since="24h")


def test_a_websocket_apis_routes_are_only_as_open_as_its_connect(apigw_world):
    api_details = tool(apigw_world, "api_details")
    assert not [row["route"] for row in api_details("chat-ws")["routes"] if row["open_to_anyone"]]
    assert [row["route"] for row in api_details("partner-api")["routes"] if row["open_to_anyone"]] == [
        "GET /partners", "POST /webhook"]


def test_an_api_that_is_not_there_is_an_answer_and_not_a_failed_read(apigw_world):
    apigw_world.chat_model = scripted(calls(("api_errors", {"api": "orders-ap"})),
                                      says("There's no API called orders-ap, so none of its calls failed [1]."))
    answer = apigw_world.ask("Why does orders-ap fail?")

    assert answer.calls[0].result["error"].startswith("No API named 'orders-ap' in us-east-1. Did you mean 'orders-api'")
    assert not answer.calls[0].error and answer.recheck is None


def test_api_gateway_reads_need_apigateway_get():
    from botocore.exceptions import ClientError

    denied = ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "GetRestApis")
    assert APIGatewayToolkit().permission_for(denied) == "apigateway:GET"
    logs = ClientError({"Error": {"Code": "AccessDeniedException", "Message": "no"}}, "FilterLogEvents")
    assert APIGatewayToolkit().permission_for(logs) == "logs:FilterLogEvents"





@pytest.fixture
def sagemaker():
    core = SageMakerAnalyzer(clients=sagemaker_clients(datetime.now(timezone.utc)), region=REGION)
    return AgentAnalyzer(region=REGION, toolkits=["sagemaker"], cores={"sagemaker": core})


def test_a_failed_pipeline_leads_to_its_training_job_and_why_it_failed(sagemaker):
    jobs = tool(sagemaker, "training_jobs")()
    assert jobs["statuses"]["Failed"] == 3
    churn = next(j for j in jobs["jobs"] if j["name"] == "churn-xgb-0517")
    assert churn["failure_kind"] == "missing package" and "lightgbm" in churn["failure"]

    run = tool(sagemaker, "pipeline_run")("churn-pipeline")
    train = next(s for s in run["steps"] if s["step"] == "TrainModel")
    assert run["failed_steps"] == ["TrainModel"] and train["job"] == {"kind": "training job", "name": "churn-xgb-0517"}
    assert next(s for s in run["steps"] if s["step"] == "Evaluate")["status"] == "not run"
    assert tool(sagemaker, "pipeline_run")("churn-pipeline", run="1")["run"] == "run-0516"

    bert = tool(sagemaker, "training_job")("bert-finetune-0516")
    assert bert["failure_kind"] == "GPU memory" and "batch size" in bert["why_it_failed"]
    assert [h["host"] for h in bert["hosts"]] == ["algo-1", "algo-2"]
    assert bert["hosts"][0]["error"][-1].startswith("torch.OutOfMemoryError")

    endpoints = tool(sagemaker, "sagemaker_endpoints")()
    assert endpoints["endpoints"][0]["name"] == "bert-demo" and endpoints["findings"][0]["level"] == "warn"


def test_whats_running_puts_the_most_expensive_first():
    now = datetime(2026, 11, 8, 12, tzinfo=timezone.utc)
    report = RunningReport(REGION, resources=[
        Billable("endpoint", "cheap", status="InService", instances=[("ml.t3.medium", 1)], since=now,
                 invocations=10.0),
        Billable("notebook instance", "big-gpu", status="InService", instances=[("ml.g5.xlarge", 1)],
                 since=now - timedelta(days=3), idle="off"),
    ], stopped=[Billable("notebook instance", "old", status="Stopped", volume_gb=50)])
    out = summarize_running(report, SageMakerAnalyzer(region=REGION).prices, now)
    assert [r["name"] for r in out["resources"]] == ["big-gpu", "cheap"] and out["running"] == 2
    assert out["stopped_notebooks"][0]["name"] == "old" and out["stopped_notebooks"][0]["usd_per_hour"] == 0.0
    assert out["findings"][0]["level"] == "warn" and "big-gpu" in out["findings"][0]["message"]





@pytest.fixture
def tables():
    with mock_aws():
        client = boto3.client("dynamodb", region_name=REGION)
        client.create_table(TableName="orders", BillingMode="PAY_PER_REQUEST",
                            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"},
                                       {"AttributeName": "sk", "KeyType": "RANGE"}],
                            AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"},
                                                  {"AttributeName": "sk", "AttributeType": "S"}])
        for user in range(4):
            for order in range(5):
                total = {"S": "zero"} if (user, order) == (0, 0) else {"N": str(order * 3)}
                client.put_item(TableName="orders", Item={
                    "pk": {"S": f"USER#{user}"}, "sk": {"S": f"ORDER#{order:04d}"}, "total": total,
                    "email": {"S": f"dana{user}@example.com"}})
        yield client


def test_dynamodb_tools_describe_tables_and_sample_their_shape_without_values(tables):
    core = AgentAnalyzer(region=REGION, toolkits=["dynamodb"])
    found = tool(core, "find_tables")()
    assert [t["name"] for t in found["tables"]] == ["orders"] and found["tables"][0]["billing"] == "on-demand"

    details = tool(core, "table_details")("orders")
    assert details["query"] == "query('orders', <pk>, sort=<sk>)" and details["partition_key"] == "pk"
    assert details["findings"][0]["level"] == "warn"

    shape = tool(core, "table_shape")("orders")
    total = next(a for a in shape["attributes"] if a["attribute"] == "total")
    assert total["types"] == {"number": 19, "string": 1} and shape["key_shapes"]["pk"] == {"USER#<number>": 20}
    assert "different types" in shape["findings"][0]["message"]
    text = json.dumps(shape)
    assert "dana0@example.com" not in text and "zero" not in text
    assert core._guard.counts["dynamodb:Scan"] >= 1

    capped = tool(core, "table_shape")("orders", items=50_000)
    assert "capped_at" in capped and capped["items_read"] == 20


def test_a_small_table_is_read_whole_unless_told_how_many(tables):
    client = tables
    for order in range(5, 65):
        client.put_item(TableName="orders", Item={"pk": {"S": f"USER#{order % 4}"}, "sk": {"S": f"ORDER#{order:04d}"},
                                                  "total": {"N": "1"}})
    client.put_item(TableName="orders", Item={"pk": {"S": "USER#9"}, "sk": {"S": "EXPORT"}, "payload": {"S": "x" * 50_000}})
    shape = tool(AgentAnalyzer(region=REGION, toolkits=["dynamodb"]), "table_shape")

    whole = shape("orders")
    assert whole["items_read"] == 81 and not whole["cut_short"] and whole["note"].startswith("Every item was read.")
    assert whole["largest_item_size"] == "48.9 KB"
    asked = shape("orders", items=10)
    assert asked["items_read"] == 10 and asked["cut_short"] and asked["note"].startswith("A sample, not every item")


def test_a_table_over_the_budget_is_sampled(tables, monkeypatch):
    core = AgentAnalyzer(region=REGION, toolkits=["dynamodb"])
    core.toolkit("dynamodb").analyzer.table("orders").size_bytes = 5 * 1024 * 1024
    monkeypatch.setattr("aws_analyzer.agent.toolkits.dynamodb_tools._DEFAULT_SAMPLE", 7)
    assert tool(core, "table_shape")("orders")["items_read"] == 7


def test_find_tables_says_how_each_table_is_protected_and_used(tables):
    tables.update_continuous_backups(TableName="orders",
                                     PointInTimeRecoverySpecification={"PointInTimeRecoveryEnabled": True})
    row = tool(AgentAnalyzer(region=REGION, toolkits=["dynamodb"]), "find_tables")()["tables"][0]
    assert row["point_in_time_recovery"] is True and row["deletion_protection"] is False and row["ttl_attribute"] is None
    assert row["units_used_last_day"] == {"read": 0.0, "write": 0.0}


def test_the_guard_lets_a_dynamodb_scan_through_and_nothing_that_writes(tables):
    core = AgentAnalyzer(region=REGION, toolkits=["dynamodb"])
    client = core.toolkit("dynamodb").analyzer.client
    client.scan(TableName="orders", Limit=1)
    with pytest.raises(ReadOnlyError, match="dynamodb:PutItem isn't a read"):
        client.put_item(TableName="orders", Item={"pk": {"S": "x"}, "sk": {"S": "y"}})
    with pytest.raises(ReadOnlyError, match="dynamodb:ExecuteStatement isn't a read"):
        client.execute_statement(Statement="DELETE FROM orders WHERE pk='x'")


def test_a_table_that_isnt_there_names_the_close_ones(tables):
    out = tool(AgentAnalyzer(region=REGION, toolkits=["dynamodb"]), "table_details")("order")
    assert out["close_names"] == ["orders"] and out["complete"] is False


def test_the_dynamodb_budget_is_in_the_tools_report(tables, capsys):
    view = AgentView(AgentAnalyzer(region=REGION, toolkits=["dynamodb"], budget={"dynamodb_items": 50}),
                     mode="text", progress="off")
    view.tools()
    out = capsys.readouterr().out
    assert "DynamoDB items" in out and "table_shape samples no more in one scan" in out





@pytest.fixture
def opensearch():
    with mock_aws():
        make_domain(boto3.client("opensearch", region_name=REGION))
        core = OpenSearchAnalyzer(region=REGION, http=cluster(), clients={
            "opensearchserverless": serverless(), "cloudwatch": os_cloudwatch(), "sts": sts(),
            "bedrock-runtime": bedrock()})
        yield AgentAnalyzer(region=REGION, toolkits=["opensearch"], cores={"opensearch": core})


def test_opensearch_tools_explain_vector_indexes_and_check_their_vectors(opensearch):
    found = tool(opensearch, "find_vector_stores")()
    assert found["stores"][0]["name"] == "vectors-prod" and found["stores"][0]["kind"] == "domain"

    indexes = tool(opensearch, "store_indexes")("vectors-prod")
    assert indexes["indexes"][0]["name"] == "docs" and indexes["vector_indexes"] == 1
    assert indexes["indexes"][0]["documents_with_vector_pct"] == 96.7

    docs = tool(opensearch, "index_details")("vectors-prod/docs")
    vector = docs["vector_fields"][0]
    assert (vector["field"], vector["dimension"], vector["similarity"]) == ("embedding", 16, "Cosine")
    assert docs["findings"][0]["level"] == "warn" and "have no 'embedding'" in docs["findings"][0]["message"]

    checked = tool(opensearch, "check_vectors")("vectors-prod/docs")
    field = checked["fields"][0]
    assert field["documents_without_one"] == 2 and field["normalized"] is True and field["repeated_vectors"] == 1
    assert "text" not in {k for row in checked["fields"] for k in row}

    nameless = tool(opensearch, "index_details")("vectors-prod")
    assert nameless["complete"] is False and "store_indexes('vectors-prod')" in nameless["message"]


def test_the_failures_tool_says_what_changed_just_before():
    from aws_analyzer.agent.toolkits.stepfunctions_tools import summarize_failures

    now = datetime.now(timezone.utc).replace(microsecond=0)
    sfn = StepFunctionsAnalyzer(region=REGION, clients=sfn_clients(now))
    sfn.max_workers = 1
    summary = summarize_failures(sfn.failures("order-pipeline"), now)
    top = summary["groups"][0]
    assert top["changed_just_before"]["what"] == "orders-etl version 2 was published"
    assert top["changed_just_before"]["minutes_before_first_failure"] == 4 and top["first_failure"] < now
    assert "changed_just_before" not in summary["groups"][1]
    assert top["would_a_retry_help"] == {"answer": False, "says": "no: fix the cause", "error_kind": "permanent"}
    charge = next(g for g in summary["groups"] if g["state"] == "ChargeCard")
    assert charge["would_a_retry_help"]["answer"] is True
    assert any("4 minutes after orders-etl version 2" in f["message"] for f in summary["findings"])
    json.dumps(summary, default=str)


@pytest.fixture
def messaging():
    """
    An agent on acme's queues, topics and rules in moto, with the Lambda toolkit beside them.
    """
    with mock_aws():
        seed_messaging()
        yield AgentAnalyzer(region=REGION, toolkits=["lambda", "messaging"],
                            cores={"messaging": MessagingAnalyzer(region=REGION)})


def test_messaging_health_puts_what_needs_attention_first(messaging):
    out = tool(messaging, "messaging_health")()
    assert out["complete"] and out["counts"] == {"queues": 9, "topics": 3, "rules": 4}
    assert out["totals"] == {"messages_waiting": 135, "messages_in_dead_letter_queues": 42,
                             "failed_topic_deliveries": 2310, "failed_rule_deliveries": 410}
    warnings = [row["warnings"] for row in out["queues"]]
    assert warnings == sorted(warnings, reverse=True) and warnings[0] > 0
    queues = {row["name"]: row for row in out["queues"]}
    assert queues["email-jobs"]["waiting"] == 120 and "no Lambda function" in queues["email-jobs"]["read_by"]
    assert queues["orders"]["read_by"][0]["lambda_function"] == "orders-etl" and "read_by" not in queues["orders-dlq"]
    assert {fix["receiver"] for fix in out["let_them_in"]} == {"partner-webhooks", "audit-events"}
    narrowed = tool(messaging, "messaging_health")(match="orders*")
    assert {row["name"] for row in narrowed["queues"]} == {"orders", "orders-dlq"} and narrowed["rules"] == []
    assert narrowed["counts"]["queues"] == 9


def test_a_message_is_followed_to_where_it_gets_lost(messaging):
    out = tool(messaging, "follow_message")("orders-events")
    hops = {(hop["from"], hop["to"]): hop for hop in out["hops"]}
    assert hops[("orders-events", "partner-webhooks")]["problem"] == "its policy keeps the topic out"
    assert ("shipping-updates", "shipping-notifier") in hops and out["start"]["kind"] == "SNS topic"
    assert "shipping-notifier" in out["lambda_functions"]
    command = next(f["command"] for f in out["let_them_in"] if f["receiver"] == "partner-webhooks")
    assert command.startswith("aws sqs set-queue-attributes") and "partner-webhooks" in command
    upstream = tool(messaging, "follow_message")("audit-events")
    assert {hop["name"] for hop in upstream["sent_to_it_by"]} >= {"orders-events", "shop/order-placed"}


def test_dead_letters_say_whose_errors_to_read_and_when_they_go(messaging):
    out = tool(messaging, "dead_letters")()
    orders = out["dead_letter_queues"][0]
    assert (out["messages"], orders["name"], orders["messages"]) == (42, "orders-dlq", 42)
    assert orders["oldest_deleted_in"] == "1.5 days" and orders["failing_lambda_functions"] == ["orders-etl"]
    assert "start-message-move-task" in orders["move_back_command"]
    assert "move_back_command" not in out["dead_letter_queues"][1], "nothing to move back from an empty one"
    assert "function_errors(function)" in messaging.instructions()
    alone = AgentAnalyzer(region=REGION, toolkits=["messaging"])
    assert "function_errors" not in alone.instructions()


def test_one_command_lets_every_blocked_sender_into_a_queue(messaging):
    out = tool(messaging, "queue_details")("audit-events")
    assert [f["allowed_by_policy"] for f in out["sent_to_it_by"]] == [False, False]
    [fix] = out["let_them_in"]
    assert "Allow-orders-events" in fix["command"] and "Allow-shop-order-placed" in fix["command"]
    assert "alias/aws/sqs" in fix["note"]


def test_topic_and_rule_details(messaging):
    topic = tool(messaging, "topic_details")("orders-events")
    assert (topic["failed_deliveries"], topic["failed_pct"], len(topic["by_day"])) == (2310, 4.3, 7)
    rows = {row["to"]: row for row in topic["subscriptions"]}
    assert rows["partner-webhooks"]["allowed_by_policy"] is False and rows["shipping-updates"]["allowed_by_policy"]
    rule = tool(messaging, "rule_details")("shop/refund-requested")
    assert rule["enabled"] is False and any("doesn't exist" in f["message"] for f in rule["findings"])


def test_no_message_is_received_and_no_subscriber_named(messaging):
    results = [tool(messaging, "messaging_health")(), tool(messaging, "follow_message")("orders-events"),
               tool(messaging, "topic_details")("ops-alarms"), tool(messaging, "topic_details")("orders-events")]
    said = json.dumps(results, ensure_ascii=False)
    assert "oncall@" not in said and "\u2026@acme.example" in said
    assert "https://hooks.partner.example/\u2026" in said
    assert not any("ReceiveMessage" in operation for operation in messaging._guard.counts)
    with pytest.raises(ReadOnlyError, match="ReceiveMessage"):
        messaging.toolkit("messaging").analyzer.client.receive_message(QueueUrl="https://sqs/orders")


def test_private_text_keeps_what_commands_need():
    assert private_text("POST https://hooks.slack.example/services/T0/B0/x9") == "POST https://hooks.slack.example/…"
    queue_url = "https://sqs.us-east-1.amazonaws.com/123456789012/orders"
    assert private_text(f"--queue-url {queue_url}") == f"--queue-url {queue_url}"
    assert private_text("sms +14155550123, mail ana@acme.example") == "sms +…23, mail …@acme.example"
    arn = "arn:aws:sqs:us-east-1:123456789012:orders-dlq"
    assert private_text(arn) == arn


def test_a_queue_that_isnt_there_names_the_close_ones(messaging):
    out = tool(messaging, "queue_details")("order")
    assert out["complete"] is False and "'orders'" in out["error"]


def test_a_messaging_section_that_cant_be_read_makes_the_answer_partial(messaging, monkeypatch):
    core = messaging.toolkit("messaging").analyzer
    read = core.overview

    def without_topics(**params):
        overview = read(**params)
        overview.errors["topics"] = "AccessDenied; needs sns:ListTopics"
        return overview

    monkeypatch.setattr(core, "overview", without_topics)
    out = tool(messaging, "messaging_health")()
    assert out["complete"] is False and "sns:ListTopics" in out["errors"]["topics"]
