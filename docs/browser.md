---
title: In the browser
description: "The guide to aws-analyzer in the browser is now a page per service."
search:
  exclude: true
hide:
  - navigation
  - toc
---

# This guide is now a page per service

Pick one from the menu, or start here:

- [Get started](app/start.md)
- [Finding your way](app/around.md)
- [Watch](app/watch.md)
- [The agent](app/agent.md)
- [Permissions](app/permissions.md)
- [Troubleshooting](app/troubleshooting.md)

<script>
// This used to be one long page, so an old link to a section goes to the page that has it now.
(function () {
  var pages = {
    "start": "laptop demo setup link tour",
    "around": "search look attention find tabs lists parts jobs next time whats-new",
    "lambda": "run functions live function overview performance cost code code-editor errors",
    "nim": "motion ask-nim mascot",
    "watch": "watch tell-me watch-sets notifications",
    "agent": "agent ask-drawer",
    "s3": "s3 s3-search s3-preview s3-file-tab s3-folder s3-download s3-upload s3-copy s3-share bucket bucket-restore bucket-empty why403",
    "s3_cost": "s3-analytics s3-files s3-duplicates s3-versions s3-rule s3-compare s3-inside",
    "dynamodb": "tables table",
    "stepfunctions": "machines failures execution execution-logs compare-executions start definition",
    "apigateway": "apis api-why",
    "logs": "logs logs-request log-groups",
    "messaging": "messaging messaging-thing",
    "ecs": "ecs ecs-service ecs-tasks",
    "glue": "glue-jobs glue-job glue-run",
    "rds": "rds rds-database rds-queries",
    "redshift": "redshift redshift-warehouse redshift-queries",
    "athena": "athena glue-table",
    "bedrock": "kbs kb-region kb kb-connections kb-follow kb-syncs kb-search kb-chat",
    "bedrock_chat": "chat chat-files chat-document chat-download chat-settings chat-test chat-models",
    "opensearch": "opensearch store",
    "sagemaker": "sagemaker training-job machine",
    "iam": "iam iam-role iam-check",
    "vpc": "vpcs",
    "permissions": "permissions permission-check missing-permission",
    "scripts": "data streams",
    "troubleshooting": "troubleshooting",
  };
  var id = decodeURIComponent(location.hash.slice(1));
  var page = Object.keys(pages).find(function (name) { return pages[name].split(" ").indexOf(id) >= 0; });
  if (page || !id) location.replace("app/" + (page || "start") + ".html" + (id === "tour" ? "" : location.hash));
})();
</script>
