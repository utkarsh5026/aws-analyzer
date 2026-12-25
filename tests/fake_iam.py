"""
An in-memory AWS IAM for the tests and the web page's demo: acme's roles, one in each state the pages know (open to any
GitHub repository, able to make itself an administrator, code that is one, far too wide, unused for months, trusting
somebody deleted, shared with another account, an AWS service's own, and plain healthy ones), the policies on them, the
services each has used, and a small policy simulator. Every request and answer is checked against the service model, as
fake_stepfunctions' are. moto has roles, but no last use, no service-last-accessed report that ends and no simulator.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from fnmatch import fnmatchcase
from typing import Any

from botocore.exceptions import ClientError

from fake_stepfunctions import ACCOUNT, REGION, _Checked

ETL, CHECKOUT, EXECUTION = "acme-lambda-role", "checkout-api", "ecsTaskExecutionRole"
DEPLOY, PLATFORM, REPORTS = "github-deploy", "platform-automation", "report-api"
GLUE, LEGACY, VENDOR, GONE = "glue-etl", "legacy-exports", "vendor-monitoring", "analyst-shared"
ADMINS, SCIENTIST, LINKED = "OrgAdmin", "DataScientist", "AWSServiceRoleForECS"
SAGEMAKER, KB = "AmazonSageMaker-ExecutionRole-20240611", "AmazonBedrockExecutionRoleForKnowledgeBase_support"
MACHINES, STARTER = "sfn-order-fulfilment", "orders-starter"
GONE_ID = "AROAEXAMPLE4QJ7XKZ2PL"
_AWS = "arn:aws:iam::aws:policy"
_GITHUB = f"arn:aws:iam::{ACCOUNT}:oidc-provider/token.actions.githubusercontent.com"
_ARN = f"arn:aws:{{}}:{REGION}:{ACCOUNT}:"
SERVICE_NAMES = {
    "s3": "Amazon S3", "dynamodb": "Amazon DynamoDB", "logs": "Amazon CloudWatch Logs", "sqs": "Amazon SQS",
    "lambda": "AWS Lambda", "glue": "AWS Glue", "ecs": "Amazon Elastic Container Service", "iam": "AWS IAM",
    "secretsmanager": "AWS Secrets Manager", "bedrock": "Amazon Bedrock", "sagemaker": "Amazon SageMaker",
    "ecr": "Amazon Elastic Container Registry", "athena": "Amazon Athena", "states": "AWS Step Functions",
    "cloudwatch": "Amazon CloudWatch", "aoss": "Amazon OpenSearch Serverless", "ec2": "Amazon EC2",
    "sns": "Amazon SNS", "xray": "AWS X-Ray", "kms": "AWS Key Management Service", "rds": "Amazon RDS",
    "cloudformation": "AWS CloudFormation", "events": "Amazon EventBridge", "sts": "AWS Security Token Service",
}


def allow(actions: Any, resources: Any = "*", **more: Any) -> dict[str, Any]:
    """
    One Allow statement.
    """
    return {"Effect": "Allow", "Action": actions, "Resource": resources, **more}


def document(*statements: dict[str, Any]) -> dict[str, Any]:
    """
    A policy of these statements.
    """
    return {"Version": "2012-10-17", "Statement": list(statements)}


def trusts(principal: Any, action: str = "sts:AssumeRole", **more: Any) -> dict[str, Any]:
    """
    A trust policy that lets one principal in: 'lambda' for a service, else the Principal as IAM writes it.
    """
    who = {"Service": f"{principal}.amazonaws.com"} if isinstance(principal, str) and principal != "*" else principal
    return document({"Effect": "Allow", "Principal": who, "Action": action, **more})


def _key(principal: str) -> dict[str, str]:
    return {"AWS": principal}


MANAGED = {
    f"{_AWS}/AdministratorAccess": document(allow("*")),
    f"{_AWS}/service-role/AWSLambdaBasicExecutionRole": document(
        allow(["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"])),
    f"{_AWS}/service-role/AmazonECSTaskExecutionRolePolicy": document(allow(
        ["ecr:GetAuthorizationToken", "ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer",
         "ecr:BatchGetImage", "logs:CreateLogStream", "logs:PutLogEvents"])),
    f"{_AWS}/service-role/AWSGlueServiceRole": document(
        allow(["glue:*", "s3:GetBucketLocation", "s3:ListBucket", "s3:ListAllMyBuckets", "cloudwatch:PutMetricData"]),
        allow(["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], "arn:aws:s3:::aws-glue-*/*"),
        allow(["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"], "arn:aws:logs:*:*:/aws-glue/*")),
    f"{_AWS}/AmazonS3FullAccess": document(allow(["s3:*", "s3-object-lambda:*"])),
    f"{_AWS}/AmazonDynamoDBFullAccess": document(allow(["dynamodb:*", "cloudwatch:GetMetricData"])),
    f"{_AWS}/AmazonSageMakerFullAccess": document(
        allow(["sagemaker:*"]), allow(["ecr:GetAuthorizationToken", "ecr:BatchGetImage", "logs:CreateLogStream",
                                       "logs:PutLogEvents", "cloudwatch:PutMetricData", "athena:StartQueryExecution"]),
        allow("s3:GetObject", "arn:aws:s3:::*sagemaker*")),
    f"{_AWS}/ReadOnlyAccess": document(
        allow(["s3:Get*", "s3:List*", "dynamodb:Describe*", "dynamodb:Query", "lambda:Get*", "lambda:List*",
               "logs:Get*", "logs:FilterLogEvents", "athena:Get*", "glue:Get*", "cloudwatch:Get*"])),
    f"{_AWS}/aws-service-role/AmazonECSServiceRolePolicy": document(allow(["ec2:Describe*", "ecs:StartTask"])),
    f"arn:aws:iam::{ACCOUNT}:policy/acme-read-raw": document(
        allow(["s3:GetObject", "s3:ListBucket"], ["arn:aws:s3:::acme-raw", "arn:aws:s3:::acme-raw/*"])),
}


@dataclass
class World:
    """
    What the fake IAM holds: each role as IAM gives it with its policies beside it (`inline`: name -> document,
    `attached`: ARNs), and when each last used a service (`uses`: role -> prefix -> moment, None for never).
    """

    now: datetime
    roles: dict[str, dict[str, Any]] = field(default_factory=dict)
    inline: dict[str, dict[str, Any]] = field(default_factory=dict)
    attached: dict[str, list[str]] = field(default_factory=dict)
    uses: dict[str, dict[str, datetime | None]] = field(default_factory=dict)
    managed: dict[str, dict[str, Any]] = field(default_factory=lambda: dict(MANAGED))

    def add(self, name: str, trust: dict[str, Any], *, attached: tuple[str, ...] = (),  # noqa: PLR0913
            inline: dict[str, Any] | None = None, used: float | None = 0.1, age: float = 400, path: str = "/",
            uses: dict[str, float | None] | None = None, **more: Any) -> None:
        """
        A role made `age` days ago and last used `used` days ago; `uses` is days ago by service prefix.
        """
        number = sum(ord(letter) * place for place, letter in enumerate(name, 1))
        self.roles[name] = {
            "RoleName": name, "RoleId": f"AROAACME{number:013d}", "Path": path,
            "Arn": f"arn:aws:iam::{ACCOUNT}:role{path}{name}", "CreateDate": self.now - timedelta(days=age),
            "AssumeRolePolicyDocument": trust, "MaxSessionDuration": 3600, **more}
        if used is not None:
            self.roles[name]["RoleLastUsed"] = {"LastUsedDate": self.now - timedelta(days=used), "Region": REGION}
        self.inline[name] = dict(inline or {})
        self.attached[name] = [arn if arn.startswith("arn:") else f"{_AWS}/{arn}" for arn in attached]
        self.uses[name] = {prefix: None if days is None else self.now - timedelta(days=days)
                           for prefix, days in (uses or {}).items()}


def _working_roles(world: World) -> None:
    """
    The healthy ones: each trusts one service and may do what its code does.
    """
    logs = "service-role/AWSLambdaBasicExecutionRole"
    orders = _ARN.format("dynamodb") + "table/orders"
    world.add(ETL, trusts("lambda"), attached=(logs, f"arn:aws:iam::{ACCOUNT}:policy/acme-read-raw"),
              inline={"OrdersTable": document(allow(["dynamodb:BatchWriteItem", "dynamodb:GetItem"], orders)),
                      "OldQueue": document(allow(["sqs:SendMessage", "sqs:GetQueueUrl"],
                                                 _ARN.format("sqs") + "orders-v1"))},
              Description="Runs acme's Lambda functions", uses={"logs": 0, "s3": 0, "dynamodb": 0.1, "sqs": None})
    world.add(CHECKOUT, trusts("ecs-tasks", Condition={"StringEquals": {"aws:SourceAccount": ACCOUNT}}),
              inline={"Checkout": document(
                  allow(["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"], [orders, f"{orders}/index/*"]),
                  allow("sqs:SendMessage", _ARN.format("sqs") + "email-jobs"),
                  allow("secretsmanager:GetSecretValue", _ARN.format("secretsmanager") + "secret:checkout/stripe-??????"),
                  {"Effect": "Deny", "Action": "dynamodb:DeleteTable", "Resource": "*"})},
              uses={"dynamodb": 0, "sqs": 0, "secretsmanager": 2})
    world.add(EXECUTION, trusts("ecs-tasks"), attached=("service-role/AmazonECSTaskExecutionRolePolicy",),
              uses={"ecr": 0.4, "logs": 0})
    world.add(MACHINES, trusts("states"), inline={"Steps": document(
        allow("lambda:InvokeFunction", [_ARN.format("lambda") + "function:orders-*"]),
        allow("sns:Publish", _ARN.format("sns") + "order-events"))}, uses={"lambda": 0, "sns": 0.2})
    world.add(KB, trusts("bedrock"), path="/service-role/", age=180, inline={"KnowledgeBase": document(
        allow("bedrock:InvokeModel", f"arn:aws:bedrock:{REGION}::foundation-model/amazon.titan-embed-text-v2:0"),
        allow("aoss:APIAccessAll", _ARN.format("aoss") + "collection/kb7x2"),
        allow(["s3:GetObject", "s3:ListBucket"], ["arn:aws:s3:::acme-support-docs", "arn:aws:s3:::acme-support-docs/*"]))},
        uses={"bedrock": 0.3, "aoss": 0.3, "s3": 0.6})
    world.add(SCIENTIST, trusts({"Federated": f"arn:aws:iam::{ACCOUNT}:saml-provider/AcmeSSO"},
                                "sts:AssumeRoleWithSAML",
                                Condition={"StringEquals": {"SAML:aud": "https://signin.aws.amazon.com/saml"}}),
              attached=("ReadOnlyAccess",), MaxSessionDuration=28800, uses={
                  "s3": 0.1, "athena": 0.1, "glue": 1, "logs": 3, "cloudwatch": 9, "lambda": None, "dynamodb": 45})


def _wide_roles(world: World) -> None:
    """
    The ones to look at: too open, or able to do far more than their code does.
    """
    world.add(DEPLOY, trusts({"Federated": _GITHUB}, "sts:AssumeRoleWithWebIdentity", Condition={
        "StringEquals": {"token.actions.githubusercontent.com:aud": "sts.amazonaws.com"}}), age=210,
        inline={"Deploy": document(allow(["lambda:UpdateFunctionCode", "lambda:PublishVersion"]),
                                   allow(["s3:PutObject", "s3:GetObject"], "arn:aws:s3:::acme-artifacts/*"))},
        used=1.2, uses={"lambda": 1.2, "s3": 1.2})
    world.add(PLATFORM, trusts("codebuild"), used=6, inline={"Automation": document(
        allow(["iam:AttachRolePolicy", "iam:CreateRole", "iam:PassRole"]),
        allow(["cloudformation:CreateStack", "cloudformation:DescribeStacks", "cloudformation:UpdateStack"]))},
        uses={"cloudformation": 6, "iam": 20})
    world.add(REPORTS, trusts("lambda"), attached=("AdministratorAccess",), age=95, uses={
        **dict.fromkeys(SERVICE_NAMES, None), "s3": 0, "athena": 0, "logs": 0, "glue": 0.2})
    world.add(GLUE, trusts("glue"), attached=("service-role/AWSGlueServiceRole", "AmazonS3FullAccess",
                                              "AmazonDynamoDBFullAccess"), used=0.2,
              uses={"glue": 0.2, "s3": 0.2, "logs": 0.2, "cloudwatch": 0.2, "dynamodb": None})
    world.add(SAGEMAKER, trusts("sagemaker"), path="/service-role/", attached=("AmazonSageMakerFullAccess",),
              uses={"sagemaker": 0, "s3": 0, "ecr": 4, "logs": 0, "cloudwatch": 1, "athena": None})
    world.add(STARTER, trusts("lambda"), inline={"Start": document(
        allow(["lambda:CreateFunction", "iam:PassRole"]), allow("states:StartExecution"))}, used=12,
        uses={"states": 12, "lambda": None, "iam": None})


def _forgotten_roles(world: World) -> None:
    """
    The ones nobody uses, or that name somebody who left, and those other people look after.
    """
    world.add(LEGACY, trusts("ec2"), attached=(f"arn:aws:iam::{ACCOUNT}:policy/acme-read-raw",), age=1130, used=214,
              uses={"s3": 214})
    world.add(GONE, trusts(_key(GONE_ID)), age=800, used=None, uses={"s3": None}, inline={
        "Read": document(allow(["s3:GetObject"], "arn:aws:s3:::acme-exports/*"))})
    world.add(VENDOR, trusts(_key("arn:aws:iam::464622532012:root")), age=320, used=0, inline={"Watch": document(
        allow(["cloudwatch:GetMetricData", "cloudwatch:ListMetrics", "ec2:DescribeInstances", "tag:GetResources"]))},
        uses={"cloudwatch": 0, "ec2": 0})
    world.add(ADMINS, trusts(_key(f"arn:aws:iam::{ACCOUNT}:root"),
                             Condition={"Bool": {"aws:MultiFactorAuthPresent": "true"}}),
              attached=("AdministratorAccess",), age=1400, used=3, uses={"iam": 3, "s3": 3, "ec2": 11})
    world.add(LINKED, trusts("ecs"), path="/aws-service-role/ecs.amazonaws.com/", used=0,
              attached=("aws-service-role/AmazonECSServiceRolePolicy",), uses={"ec2": 0})


def acme(now: datetime | None = None) -> World:
    """
    acme's roles, as of `now`.
    """
    world = World((now or datetime.now(timezone.utc)).replace(microsecond=0))
    for add in (_working_roles, _wide_roles, _forgotten_roles):
        add(world)
    return world


def _covers(statement: dict[str, Any], key: str, value: str) -> bool:
    written = statement.get(key, [])
    patterns = [written] if isinstance(written, str) else written
    return any(fnmatchcase(value.lower(), pattern.lower()) for pattern in patterns)


class FakeIAM(_Checked):
    """
    IAM's read operations about roles, over a World. `checking` is how many looks a last-used report takes to be written;
    `page` how many services one page of it holds.
    """

    service = "iam"

    def __init__(self, world: World, region: str = REGION):
        super().__init__(region)
        self.world = world
        self.checking = 1
        self.page = 100
        self._looks: dict[str, int] = {}
        self._asked: dict[str, str] = {}

    def _call(self, name: str, params: dict[str, Any]) -> dict[str, Any]:
        """
        A policy goes out as a dict, as boto3 hands it over, though the service model calls it a string.
        """
        answer = super()._call(name, params)
        return self._parsed(answer)

    def _parsed(self, value: Any) -> Any:
        if isinstance(value, list):
            return [self._parsed(each) for each in value]
        if isinstance(value, _Written):
            return value.document
        return {key: self._parsed(each) for key, each in value.items()} if isinstance(value, dict) else value

    def _missing(self, what: str, operation: str) -> ClientError:
        words = f"The {what} cannot be found."
        return ClientError({"Error": {"Code": "NoSuchEntity", "Message": words}}, operation)

    def _known(self, name: str, operation: str) -> dict[str, Any]:
        if name not in self.world.roles:
            raise self._missing(f"role with name {name}", operation)
        role = self.world.roles[name]
        return {**role, "AssumeRolePolicyDocument": _Written(role["AssumeRolePolicyDocument"])}

    def _attached(self, name: str) -> list[dict[str, str]]:
        return [{"PolicyName": arn.rsplit("/", 1)[-1], "PolicyArn": arn} for arn in self.world.attached[name]]

    def _list_roles(self, **params: Any) -> dict[str, Any]:
        names = sorted(self.world.roles)
        return {"Roles": [{key: value for key, value in self._known(name, "ListRoles").items() if key != "RoleLastUsed"}
                          for name in names], "IsTruncated": False}

    def _get_role(self, RoleName: str) -> dict[str, Any]:
        return {"Role": self._known(RoleName, "GetRole")}

    def _get_account_authorization_details(self, **params: Any) -> dict[str, Any]:
        roles = []
        for name in sorted(self.world.roles):
            role = {key: value for key, value in self._known(name, "GetAccountAuthorizationDetails").items()
                    if key not in ("Description", "MaxSessionDuration")}
            written = [{"PolicyName": policy, "PolicyDocument": _Written(text)}
                       for policy, text in self.world.inline[name].items()]
            roles.append({**role, "RolePolicyList": written, "AttachedManagedPolicies": self._attached(name)})
        own = [{"PolicyName": arn.rsplit("/", 1)[-1], "Arn": arn, "DefaultVersionId": "v1", "PolicyVersionList": [
            {"Document": _Written(text), "VersionId": "v1", "IsDefaultVersion": True}]}
            for arn, text in self.world.managed.items() if ACCOUNT in arn]
        return {"RoleDetailList": roles, "Policies": own, "IsTruncated": False}

    def _list_attached_role_policies(self, RoleName: str, **params: Any) -> dict[str, Any]:
        return {"AttachedPolicies": self._attached(RoleName), "IsTruncated": False}

    def _list_role_policies(self, RoleName: str, **params: Any) -> dict[str, Any]:
        return {"PolicyNames": list(self.world.inline[RoleName]), "IsTruncated": False}

    def _get_role_policy(self, RoleName: str, PolicyName: str) -> dict[str, Any]:
        return {"RoleName": RoleName, "PolicyName": PolicyName,
                "PolicyDocument": _Written(self.world.inline[RoleName][PolicyName])}

    def _get_policy(self, PolicyArn: str) -> dict[str, Any]:
        if PolicyArn not in self.world.managed:
            raise self._missing(f"policy {PolicyArn}", "GetPolicy")
        return {"Policy": {"PolicyName": PolicyArn.rsplit("/", 1)[-1], "Arn": PolicyArn, "DefaultVersionId": "v1"}}

    def _get_policy_version(self, PolicyArn: str, VersionId: str) -> dict[str, Any]:
        return {"PolicyVersion": {"Document": _Written(self.world.managed[PolicyArn]), "VersionId": VersionId}}

    def _generate_service_last_accessed_details(self, Arn: str, **params: Any) -> dict[str, Any]:
        job = f"job-for-{Arn.rsplit('/', 1)[-1]}".ljust(36, "-")[:36]
        self._looks[job] = 0
        self._asked[job] = Arn.rsplit("/", 1)[-1]
        return {"JobId": job}

    def _get_service_last_accessed_details(self, JobId: str, Marker: str = "0", **params: Any) -> dict[str, Any]:
        self._looks[JobId] += 1
        answer: dict[str, Any] = {"JobStatus": "IN_PROGRESS", "JobCreationDate": self.world.now,
                                  "ServicesLastAccessed": [], "JobCompletionDate": self.world.now}
        if self._looks[JobId] <= self.checking:
            return answer
        services = []
        for prefix, used in self.world.uses[self._asked[JobId]].items():
            use: dict[str, Any] = {"ServiceName": SERVICE_NAMES[prefix], "ServiceNamespace": prefix}
            if used is not None:
                use.update(LastAuthenticated=used, LastAuthenticatedRegion=REGION)
            services.append(use)
        start = int(Marker)
        answer.update(JobStatus="COMPLETED", ServicesLastAccessed=services[start:start + self.page])
        if start + self.page < len(services):
            answer.update(IsTruncated=True, Marker=str(start + self.page))
        return answer

    def _simulate_principal_policy(self, PolicySourceArn: str, ActionNames: list[str],
                                   ResourceArns: list[str], **params: Any) -> dict[str, Any]:
        name = PolicySourceArn.rsplit("/", 1)[-1]
        self._known(name, "SimulatePrincipalPolicy")
        return {"EvaluationResults": [self._evaluated(name, action, ResourceArns[0]) for action in ActionNames]}

    def _evaluated(self, name: str, action: str, resource: str) -> dict[str, Any]:
        written = {f"role_{name}_{policy}": text for policy, text in self.world.inline[name].items()}
        written.update({arn.rsplit("/", 1)[-1]: self.world.managed[arn] for arn in self.world.attached[name]})
        found = [(source, each["Effect"]) for source, text in written.items() for each in text["Statement"]
                 if _covers(each, "Action", action) and _covers(each, "Resource", resource)]
        denied = [source for source, effect in found if effect == "Deny"]
        matched = denied or [source for source, _ in found]
        decision = "explicitDeny" if denied else "allowed" if matched else "implicitDeny"
        return {"EvalActionName": action, "EvalResourceName": resource, "EvalDecision": decision,
                "MatchedStatements": [{"SourcePolicyId": source} for source in matched], "MissingContextValues": []}


class _Written(str):
    """
    A policy's text for the service model's check, which hands over the document it was written from.
    """

    document: dict[str, Any]

    def __new__(cls, text: dict[str, Any]) -> _Written:
        made = super().__new__(cls, "{}")
        made.document = text
        return made


def clients(world: World) -> dict[str, Any]:
    """
    The client IAMAnalyzer reads through, over a World.
    """
    return {"iam": FakeIAM(world)}
