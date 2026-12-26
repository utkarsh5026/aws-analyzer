"""
The IAM permissions each service's pages read with, so a page AWS refused can offer them all at once: with only the one
that was refused added, the next read is often refused for the one after it. They're the policies in the service
guides, and tests/test_server_permissions.py checks that both name the same ones. What acts (invoking a function,
starting an execution, uploading a file) isn't here: the page asks for that by itself, once it's refused.
"""

from __future__ import annotations

READ_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "s3": (
        "s3:ListAllMyBuckets", "s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketVersions",
        "s3:ListBucketMultipartUploads", "s3:ListMultipartUploadParts", "s3:GetObject", "s3:GetObjectTagging",
        "s3:GetBucketVersioning", "s3:GetEncryptionConfiguration", "s3:GetBucketPublicAccessBlock",
        "s3:GetBucketPolicy", "s3:GetBucketPolicyStatus", "s3:GetBucketOwnershipControls",
        "s3:GetBucketObjectLockConfiguration", "s3:GetLifecycleConfiguration", "s3:GetReplicationConfiguration",
        "s3:GetBucketLogging", "s3:GetBucketTagging", "s3:GetInventoryConfiguration",
        "s3:GetBucketNotification", "s3:GetAccountPublicAccessBlock", "cloudwatch:ListMetrics",
        "cloudwatch:GetMetricData", "cloudtrail:DescribeTrails", "s3:GetBucketRequestPayment",
        "s3:GetObjectAcl", "s3:GetBucketAcl", "iam:SimulatePrincipalPolicy", "iam:GetRole", "kms:GetKeyPolicy",
    ),
    "lambda_functions": (
        "lambda:ListFunctions", "lambda:GetFunction", "lambda:GetPolicy", "lambda:ListEventSourceMappings",
        "lambda:GetFunctionUrlConfig", "lambda:GetFunctionEventInvokeConfig", "lambda:ListVersionsByFunction",
        "lambda:ListAliases", "lambda:ListProvisionedConcurrencyConfigs", "lambda:GetRuntimeManagementConfig",
        "lambda:GetFunctionRecursionConfig", "lambda:GetAccountSettings", "sqs:GetQueueUrl",
        "sqs:GetQueueAttributes", "elasticloadbalancing:DescribeTargetGroups",
        "elasticloadbalancing:DescribeLoadBalancerAttributes", "apigateway:GET", "cloudwatch:GetMetricData",
        "logs:DescribeLogGroups", "logs:DescribeLogStreams", "logs:FilterLogEvents", "ec2:DescribeRegions",
        "ec2:DescribeSubnets", "ec2:DescribeRouteTables", "ec2:DescribeNatGateways", "ec2:DescribeVpcEndpoints",
        "ec2:DescribeSecurityGroups", "compute-optimizer:GetLambdaFunctionRecommendations",
    ),
    "dynamodb": (
        "dynamodb:ListTables", "dynamodb:DescribeTable", "dynamodb:Scan", "dynamodb:Query", "dynamodb:GetItem",
        "dynamodb:PartiQLSelect", "dynamodb:DescribeTimeToLive", "dynamodb:DescribeContinuousBackups",
        "dynamodb:ListTagsOfResource", "cloudwatch:GetMetricData",
    ),
    "stepfunctions": (
        "states:ListStateMachines", "states:DescribeStateMachine", "states:ListExecutions",
        "states:DescribeExecution", "states:GetExecutionHistory", "states:DescribeStateMachineForExecution",
        "cloudwatch:GetMetricData", "lambda:GetFunction", "lambda:ListVersionsByFunction",
        "lambda:GetAccountSettings", "logs:FilterLogEvents",
        "iam:SimulatePrincipalPolicy", "iam:GetRole",
    ),
    "apigateway": (
        "apigateway:GET", "cloudwatch:GetMetricData", "logs:FilterLogEvents", "lambda:GetFunction",
        "lambda:GetPolicy", "lambda:ListVersionsByFunction", "iam:SimulatePrincipalPolicy", "iam:GetRole",
    ),
    "cloudwatch_logs": (
        "logs:DescribeLogGroups", "logs:FilterLogEvents", "logs:GetLogEvents", "cloudwatch:GetMetricData",
    ),
    "ecs": (
        "ecs:ListClusters", "ecs:DescribeClusters", "ecs:ListServices", "ecs:DescribeServices",
        "ecs:DescribeTaskDefinition", "ecs:ListTasks", "ecs:DescribeTasks", "cloudwatch:GetMetricData",
        "logs:GetLogEvents",
    ),
    "glue": (
        "glue:ListJobs", "glue:GetJobs", "glue:GetJob", "glue:GetTriggers", "glue:GetJobRuns", "glue:GetJobRun",
        "cloudwatch:GetMetricData", "logs:DescribeLogStreams", "logs:GetLogEvents",
    ),
    "rds": (
        "rds:DescribeDBInstances", "rds:DescribeDBClusters", "rds:DescribeDBMajorEngineVersions",
        "rds:DescribePendingMaintenanceActions", "rds:DescribeDBParameters", "rds:DescribeDBClusterParameters",
        "rds:DescribeEvents", "cloudwatch:GetMetricData", "pi:DescribeDimensionKeys", "pi:GetResourceMetrics",
    ),
    "redshift": (
        "redshift:DescribeClusters", "redshift:DescribeReservedNodes", "redshift:DescribeLoggingStatus",
        "redshift:DescribeEvents", "redshift:ListRecommendations", "redshift-serverless:ListWorkgroups",
        "redshift-serverless:ListNamespaces", "redshift-serverless:ListUsageLimits", "cloudwatch:GetMetricData",
    ),
    "iam": (
        "iam:GetAccountAuthorizationDetails", "iam:ListRoles", "iam:GetRole", "iam:ListAttachedRolePolicies",
        "iam:ListRolePolicies", "iam:GetRolePolicy", "iam:GetPolicy", "iam:GetPolicyVersion",
        "iam:GenerateServiceLastAccessedDetails", "iam:GetServiceLastAccessedDetails", "iam:SimulatePrincipalPolicy",
    ),
    "messaging": (
        "sqs:ListQueues", "sqs:GetQueueAttributes", "sqs:GetQueueUrl", "sqs:ListDeadLetterSourceQueues",
        "sns:ListTopics", "sns:GetTopicAttributes", "sns:ListSubscriptions", "sns:ListSubscriptionsByTopic",
        "sns:GetSubscriptionAttributes", "events:ListEventBuses", "events:ListRules", "events:DescribeRule",
        "events:ListTargetsByRule", "events:ListRuleNamesByTarget", "events:ListArchives",
        "cloudwatch:GetMetricData", "lambda:ListEventSourceMappings", "lambda:GetFunctionConfiguration",
        "lambda:GetPolicy",
    ),
    "vpc": (
        "ec2:DescribeVpcs", "ec2:DescribeSubnets", "ec2:DescribeRouteTables", "ec2:DescribeNatGateways",
        "ec2:DescribeInternetGateways", "ec2:DescribeVpcEndpoints", "ec2:DescribeSecurityGroups",
        "ec2:DescribeNetworkInterfaces", "ec2:DescribeFlowLogs", "cloudwatch:GetMetricData",
    ),
    "athena": (
        "athena:ListWorkGroups", "athena:GetWorkGroup", "athena:ListQueryExecutions",
        "athena:BatchGetQueryExecution", "athena:GetQueryExecution", "athena:GetQueryRuntimeStatistics",
        "athena:GetQueryResults", "glue:GetDatabases", "glue:GetDatabase", "glue:GetTables", "glue:GetTable",
        "glue:GetPartitions", "glue:GetCrawlers", "glue:GetCrawlerMetrics", "s3:ListBucket", "s3:GetObject",
    ),
    "bedrock_kb": (
        "bedrock:ListKnowledgeBases", "bedrock:GetKnowledgeBase", "bedrock:ListDataSources",
        "bedrock:GetDataSource", "bedrock:ListIngestionJobs", "bedrock:GetIngestionJob",
        "bedrock:ListKnowledgeBaseDocuments", "bedrock:GetKnowledgeBaseDocuments",
        "bedrock:ListTagsForResource", "bedrock:Retrieve", "bedrock:RetrieveAndGenerate", "bedrock:ListAgents",
        "bedrock:GetAgent", "bedrock:ListAgentKnowledgeBases", "bedrock:ListAgentActionGroups",
        "bedrock:GetAgentActionGroup", "iam:SimulatePrincipalPolicy", "iam:GetRole",
        "bedrock:ListFoundationModels",
        "bedrock:ListInferenceProfiles", "bedrock:InvokeModel", "s3:ListBucket", "s3:GetObject",
    ),
    "opensearch": (
        "es:ListDomainNames", "es:DescribeDomains", "es:DescribeDomain", "es:ESHttpGet", "es:ESHttpPost",
        "aoss:ListCollections", "aoss:BatchGetCollection", "aoss:ListSecurityPolicies",
        "aoss:GetSecurityPolicy", "aoss:GetAccountSettings", "aoss:APIAccessAll", "cloudwatch:GetMetricData",
        "bedrock:InvokeModel",
    ),
    "sagemaker_env": (
        "sagemaker:ListNotebookInstances", "sagemaker:DescribeNotebookInstance",
        "sagemaker:DescribeNotebookInstanceLifecycleConfig", "sagemaker:ListDomains",
        "sagemaker:DescribeDomain", "sagemaker:DescribeUserProfile", "sagemaker:ListSpaces",
        "sagemaker:DescribeSpace", "sagemaker:ListApps", "sagemaker:DescribeApp", "sagemaker:ListEndpoints",
        "sagemaker:DescribeEndpoint", "sagemaker:DescribeEndpointConfig", "sagemaker:ListTrainingJobs",
        "sagemaker:DescribeTrainingJob", "sagemaker:ListProcessingJobs", "sagemaker:DescribeProcessingJob",
        "logs:DescribeLogStreams", "logs:GetLogEvents", "sagemaker:ListPipelines",
        "sagemaker:ListPipelineExecutions", "sagemaker:DescribePipelineExecution",
        "sagemaker:DescribePipelineDefinitionForExecution", "sagemaker:ListPipelineExecutionSteps",
        "cloudwatch:GetMetricData", "cloudtrail:LookupEvents",
    ),
}
READ_PERMISSIONS["bedrock_chat"] = READ_PERMISSIONS["bedrock_kb"]


def read_permissions(service: str) -> tuple[str, ...]:
    """
    'vpc' -> ('ec2:DescribeVpcs', ...): what a service's pages read with, or () for one that isn't listed.
    """
    return READ_PERMISSIONS.get(service, ())
