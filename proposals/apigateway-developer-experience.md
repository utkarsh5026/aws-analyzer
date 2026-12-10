# API Gateway: making a developer's day easier

**Status:** proposal, for discussion. Nothing here is built yet.
**Scope:** what `aws_analyzer.apigateway` reads and works out. Changes to the notebook reports, the explorer window
or the web page are out of scope; every idea below lands in the core (`analysis/`, `analyzer.py`) first, so each
front end can draw it later.

## Summary

Today the API Gateway analyzer tells you *what* happened: which APIs exist, which calls failed, how slow they were and
the Lambda run behind a failed call. It stops short of the questions a developer spends the most time on:

1. **Why did API Gateway itself fail the request?** A 500, 502 or 504 with no error in the Lambda function's logs is a
   dead end today.
2. **What changed?** Errors that start after a deployment, or a stage that behaves differently from another, can't be
   seen.
3. **How do I reproduce it?** Only a `curl` command is offered; there is no event to test the function with, and no
   spec to generate a client from.
4. **Which setting is in the way?** Throttling, CORS, custom domains and usage plans aren't read at all.

The proposal below fills those gaps in four groups, ordered by how much debugging time each saves. The first group
alone turns "a 502 happened" into "this is why, and this is the command that fixes it".

Every addition stays **read-only**: new reads are `Get*` / `FilterLogEvents` calls, and fixes are shown as commands to
copy, never run.

## Where it stands today

| Area | What's read | Where |
|---|---|---|
| APIs | REST (`apigateway`) and HTTP / WebSocket (`apigatewayv2`) in one model | `analysis/parsing.py`, `models.py` |
| Routes | methods, paths, authorizers, integrations, API keys, validators | `analyzer.py` `api()` |
| Stages | throttling, logging levels, access log format, tracing, cache, WAF, variables | `parse_*_stage` |
| Numbers | CloudWatch `AWS/ApiGateway`, per route only with detailed metrics | `numbers()`, `route_numbers()` |
| Calls | the stage's **access log** lines, read in any format the stage uses | `analysis/access_log.py` |
| Failures | errors grouped by route and status, the Lambda run behind a call | `errors()`, `lambda_run()` |
| Trying it | `curl` / `wscat` with credentials as placeholders | `analysis/try_it.py` |
| Findings | open routes, idle APIs, stage settings, missing log fields, slow or failing routes, backend timeouts over 29 s, cost | `analysis/findings.py` |

What it never reads: execution logs, deployments, the function's resource policy, usage plans and API keys, custom
domains, CORS settings, exports.

## Group 1: explain failures API Gateway causes itself  ⭐ do first

### 1.1 Read the execution logs

**Problem.** Most 5xx errors that don't come from the function are written only to the stage's *execution* log,
`API-Gateway-Execution-Logs_{apiId}/{stage}` (REST and WebSocket, when the stage's logging level is `ERROR` or
`INFO`). Lines such as:

- `Execution failed due to configuration error: Invalid permissions on Lambda function`
- `Execution failed due to configuration error: Malformed Lambda proxy response`
- `Endpoint request timed out`
- `Execution failed due to configuration error: Unable to transform request` (a mapping template)
- `Lambda invocation failed with status: 429` (the function was throttled)

are exactly the answer, and the analyzer never looks there.

**Proposal.**

- `analysis/execution_log.py` (pure): `parse_execution_line` keeps the request ID (each line starts with
  `(<request-id>)`), and `KNOWN_EXECUTION_FAILURES` maps the messages above to a kind, what it means and the fix, the
  way `athena/analysis/failures.py`'s `KNOWN_FAILURES` does.
- `APIGatewayAnalyzer.execution_lines(api, stage, request_ids=..., since=...)`: one `FilterLogEvents` per batch of
  request IDs, `# read-only:` on the call line.
- `errors()` attaches the execution lines to each `ErrorGroup`, and a finding quotes the reason with its fix.
- When execution logging is off on a stage that is failing, a finding says so, with the
  `aws apigateway update-stage ... op=replace,path=/*/*/logging/loglevel,value=ERROR` command.

**New permission:** none (`logs:FilterLogEvents` is already listed).

### 1.2 Check that API Gateway may call the function

**Problem.** A Lambda integration without a matching `lambda:InvokeFunction` statement for
`apigateway.amazonaws.com`, or one whose `AWS:SourceArn` doesn't cover the route
(`arn:aws:execute-api:<region>:<account>:<api-id>/<stage>/<METHOD>/<path>`), fails every call with a 500. It's one of
the most common causes, and it's easy to get wrong after renaming a route or moving a stage.

**Proposal.**

- Read each integrated function's resource policy through the existing Lambda companion (`_lambda_module()`;
  `LambdaAnalyzer` already reads it with `GetPolicy`, and `parse_policy` already parses it).
- `analysis/permissions.py` (pure): `route_source_arn(api, stage, route)` and `allows_route(policy, source_arn)`,
  matching wildcards the way IAM does.
- A finding per route that isn't allowed, with the `aws lambda add-permission --function-name ... --principal
  apigateway.amazonaws.com --source-arn ...` command filled in.
- The same check covers Lambda authorizers.

**New permission:** `lambda:GetPolicy`.

### 1.3 Explain a malformed proxy response

**Problem.** A 502 where the Lambda run *succeeded* means the function returned something API Gateway can't use: no
`statusCode`, a `body` that isn't a string, a `headers` value that isn't a string, or `isBase64Encoded` set wrong.

**Proposal.** When the execution log says "Malformed Lambda proxy response" (or for an HTTP API, a 500 whose run ended
cleanly), `analysis/proxy_response.py` (pure) checks the returned value against the payload version's shape (1.0 or
2.0, which the integration already records) and says which key is wrong and how to fix it in Python. The returned
value is only known when the function logs it; otherwise the finding lists the rules to check.

### 1.4 Look up one call by its request ID

**Problem.** A developer usually starts from a request ID: a client's error, an `x-amzn-RequestId` header, a support
ticket. Today they have to find the right window in `calls()` first.

**Proposal.** `APIGatewayAnalyzer.call(api, request_id, stage=...)` returns a `CallStory`: the access log line, the
execution log lines, the Lambda run, the time split (`latency_split`) and the findings above, in one object. The View
command and the agent tool come for free on top of it.

## Group 2: what changed?

### 2.1 Deployment history

**Problem.** "It broke this afternoon" is usually "someone deployed this afternoon".

**Proposal.**

- Read `GetDeployments` (REST) and `GetDeployments` (apigatewayv2), parsed into a `Deployment` (id, when,
  description, which stages point at it).
- `errors()` and `performance()` carry the deployments in their window, so a chart can mark them, and a pure
  `deploy_findings` says "5xx began 3 minutes after deployment abc123 (`Fix order route`)".

**New permission:** none (`apigateway:GET`).

### 2.2 Compare two stages

**Problem.** "Works in dev, not in prod" is very often a stage variable, a different Lambda alias, a throttle or a
logging setting.

**Proposal.** `analysis/compare.py` (pure): `compare_stages(api, a, b)` lists each difference (deployment, variables,
throttling per route, logging, cache, WAF, tracing, and which function alias each integration resolves to once stage
variables are filled in), each said in words. An `APIGatewayAnalyzer.compare_stages(name, "dev", "prod")` returns it.

### 2.3 Changes that were never deployed

**Problem.** A route edited in the console isn't live until it's deployed, so the developer tests something that
isn't running.

**Proposal.** For REST APIs, compare the routes and integrations (what `GetResources` returns) with the stage's
deployment (`GetDeployment` with `embed=apisummary`), and say what's newer than the deployment. HTTP APIs with
`AutoDeploy` on are skipped.

## Group 3: reproduce and test a call

### 3.1 The Lambda event for a route

**Problem.** To reproduce a call locally or with `LambdaView.invoke()`, a developer needs the exact event the function
receives, which differs between REST (payload 1.0) and HTTP APIs (1.0 or 2.0), and includes the authorizer context.

**Proposal.** `analysis/events.py` (pure): `route_event(api, route, stage, *, path=..., query=..., body=...,
claims=...)` builds it, with path parameters filled in from the route's template. When a call's access log carries
enough fields, `event_from_call(call)` rebuilds the event that call sent. Lambda's `invoke()` and its Invoke tab's
"events to start from" can offer them.

### 3.2 Snippets beyond curl

`analysis/try_it.py` grows:

- Python `requests` and JavaScript `fetch` for every route,
- a SigV4-signed call (`botocore.auth.SigV4Auth`) for `AWS_IAM` routes, which `curl` can't do simply,
- a placeholder for a Cognito / JWT token that names the authorizer's issuer and scopes, and for an API key the
  header it goes in.

### 3.3 Export the spec

`GetExport` (REST, OpenAPI 3 or Swagger, with or without API Gateway extensions) and `ExportApi` (HTTP) give the spec
to generate a client from, import into Postman, or diff against the one in the repository. `APIGatewayAnalyzer.spec(name,
stage=...)` returns it as a dict; saving it to a file follows the `to_excel()` rules (a `.part` file then renamed,
never replacing one without being asked).

**New permission:** none (`apigateway:GET`).

## Group 4: settings developers miss

### 4.1 Throttling and 429s

Read usage plans (`GetUsagePlans`, `GetUsagePlanKeys`) and the account's limits (`GetAccount`), and work out *which*
limit the 429s hit: account, stage, route (method settings) or a usage plan's per-key rate or quota. The finding names
the limit and the command that raises it.

### 4.2 CORS

Check an HTTP API's `CorsConfiguration`, and a REST API's `OPTIONS` methods and their response headers, against the
`Origin` and request headers the access log shows (when its format records them). Say "preflight fails for the
`Authorization` header from `https://app.example.com`" with the setting to change.

### 4.3 Custom domains

Read `GetDomainNames` and `GetBasePathMappings` (REST) / `GetApiMappings` (apigatewayv2): which domain and path reach
which API and stage, mappings to stages that no longer exist, and the certificate's expiry (`DescribeCertificate`).

**New permission:** `acm:DescribeCertificate`.

### 4.4 Private integrations

For integrations through a VPC link, read its status (`GetVpcLink` / `GetVpcLinks`) and say when it isn't
`AVAILABLE`, which fails every call with a 500.

## Group 5: notebooks and the agent

- `calls()` as data gains every `$context` field the format records (user agent, source IP, authorizer claims,
  integration status), so traffic can be sliced in pandas.
- Agent tools on the new reads: `api_call(request_id)` (1.4) and `api_permissions` (1.2), so "why does POST /orders
  return 502?" is answered end to end.

## Proposed order

| Step | What | Why first | New IAM |
|---|---|---|---|
| 1 | 1.1 execution logs + 1.4 call by request ID | the largest gap; reuses the log reads that exist | none |
| 2 | 1.2 invoke permission check | the most common 500, a one-command fix | `lambda:GetPolicy` |
| 3 | 2.1 deployment history | "what changed" for every error report | none |
| 4 | 3.1 the Lambda event + 3.2 snippets | reproduce, then fix | none |
| 5 | 1.3 proxy response, 2.2 / 2.3 stage diffs | finish the failure story | none |
| 6 | Group 4, then Group 5 | settings and the agent | `acm:DescribeCertificate` |

Each step is one pull request with its pure functions tested without moto, the reads tested on
`tests/fake_apigateway.py` (moto doesn't write execution logs, so the fake seeds them), README's permission line
updated and a CHANGELOG entry.

## Constraints every step keeps

- **Read-only.** Only `Get*`, `List*` and `FilterLogEvents` (marked `# read-only:`); fixes are commands to copy.
  `rules.py` checks it.
- **No imports between analyzers.** Lambda is reached only through `_lambda_module()`, as `lambda_run()` does now,
  and only through Lambda's public names.
- **Pure analysis.** Parsing logs, matching policies, building events and comparing stages need no AWS and live in
  `analysis/`.
- **Honest about limits.** Execution logs only exist when the stage logs them; a finding that depends on them says so
  when they're off, instead of saying nothing was wrong.
- **No secrets.** Execution logs at `INFO` with data tracing can hold request bodies and headers; only the lines'
  messages that match a known failure are shown, and `Authorization` / API key values are hidden.

## Open questions

1. Execution logs at `INFO` are large. Should `errors()` read them only for the failed calls' request IDs (cheap,
   proposed), or also offer a full read for a window?
2. HTTP APIs have no execution log. Is the access log's `$context.integrationErrorMessage` enough there, or should
   the suggested access log format add more fields?
3. Should `spec()` (3.3) diff against a local file, or leave diffing to the developer's own tools?
4. Should 2.2's comparison also cover two APIs (a v1 and a v2 of the same service), or only two stages?
