---
title: "IAM roles in the browser"
description: "How to see which IAM roles are too open or can do too much in aws-analyzer, what each never uses, and why a call was denied."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/iam.svg" alt="" width="32" height="32"> IAM roles</p>

# IAM roles: who can get in, and what they can do { #iam }

Every role in the account on one map, the ones to close first in the top right corner.
{ .lede }

![IAM roles in the browser: a sentence saying to close github-deploy first, since any GitHub repository can use it; a map with who can get in from left to right (AWS services, people here, another account, anyone) and how much they can do from bottom to top, github-deploy alone in the red Anyone column; then the list of roles, what's worth a look first, each with an icon per service it reaches](../images/browser-iam-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![IAM roles in the browser: a sentence saying to close github-deploy first, since any GitHub repository can use it; a map with who can get in from left to right (AWS services, people here, another account, anyone) and how much they can do from bottom to top, github-deploy alone in the red Anyone column; then the list of roles, what's worth a look first, each with an icon per service it reaches](../images/browser-iam-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

The roles of an account, on demo data.
{ .muted }

A **role** is a key that AWS services, people and other accounts can pick up. Two things are written on it: a *trust policy* says who may pick it up, and its *permissions* say what it opens. A powerful role is often fine, and so is one many can use. Trouble is both at once, and that's what the map shows.

- **Left to right** is who can get in: AWS services running your code, people here, another account, anyone at all.
- **Bottom to top** is how much they can do then: read or run, change things, everything in a service, anything.
- A name opens the role. A cell's number shows only its roles in the list below.
- In the list, each icon is a service the role reaches, and the four steps under it are how much: read, use, change, everything.

Roles that AWS's services look after are in *AWS's own*: there's nothing in them to change.

## A role's page { #iam-role }

Who holds this key, what it opens, and what to take off it.
{ .gist }

![The page of the IAM role acme-lambda-role: the verdict that with it Lambda can change DynamoDB, use SQS and read S3; the services it uses out of those it may; then Lambda joined to the role and the role to a tile per service, with how much it may do in each and when it last did, the SQS tile dashed because it was never used](../images/browser-iam-role-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The page of the IAM role acme-lambda-role: the verdict that with it Lambda can change DynamoDB, use SQS and read S3; the services it uses out of those it may; then Lambda joined to the role and the role to a tile per service, with how much it may do in each and when it last did, the SQS tile dashed because it was never used](../images/browser-iam-role-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A role one part of which is never used, on demo data.
{ .muted }

The verdict says whether the role is all right. The picture under it reads from left to right: who can use it, with what each has to prove, then a tile per service it opens. A dashed tile is allowed and hasn't been used in 90 days, so it can go.

- **What it can do** has a line per service, with when it was last used. Click one for its exact actions, the things they're on and the policy that gives them.
- **Who can use it** puts the trust policy in words beside the policy itself.
- **Policies** shows each one as written.

The roles named on a Lambda function's, an ECS service's, a Glue job's and a knowledge base's page open here too.

## Can it do this? { #iam-check }

Paste an AccessDenied error, and see what stops the call and the policy that would allow it.
{ .gist }

![The Can it do this? tab of acme-lambda-role: asked about s3:PutObject on a file in acme-raw, it answers that no, it may not, since none of its policies allows it, and shows the policy that would allow only that, with the AWS CLI command that adds it](../images/browser-iam-check-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Can it do this? tab of acme-lambda-role: asked about s3:PutObject on a file in acme-raw, it answers that no, it may not, since none of its policies allows it, and shows the policy that would allow only that, with the AWS CLI command that adds it](../images/browser-iam-check-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

A write the role isn't allowed, on demo data.
{ .muted }

The answer comes from IAM's own policy simulator, so it counts denials, the role's boundary and your organization's rules. Nothing is tried for real. An error about another role gets a link to that one.

!!! tip "Worth knowing"

    The simulator reads the role's side only. A bucket, queue or key with a policy of its own can still refuse it. For S3, [Why 403?](s3.md#why403) reads the bucket's side as well.

??? more "What it reads, and what it costs"

    IAM is free, and the same in every region. The list reads every role with its policies in a request or two, then the text of AWS's own policies, each once. A role's page also asks IAM for its last-accessed report, which takes a few seconds and can be about 4 hours behind.

    How much a role may do is worked out from the names of its actions (Get, List and Describe read). *Can it do this?* is the exact answer for one action.

    It only reads: nothing here changes a role or a policy. Fixes are commands to copy. In a script, `GET /api/iam/roles?step=policies` answers the list, `GET /api/iam/role?name=acme-lambda-role` a role's page, and `GET /api/iam/check?name=acme-lambda-role&actions=s3:PutObject` a check.
