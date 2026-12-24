---
title: VPC Analyzer Guide
description: "How to find out whether what runs in a VPC can get out: subnets routed to nowhere, Lambda functions behind an internet gateway, subnets running out of addresses, what NAT gateways and endpoints cost, and security groups open to the internet, from a SageMaker notebook or a browser tab with aws-analyzer's vpc module."
---

<p class="eyebrow"><img class="aws-icon" src="images/aws/vpc.svg" alt="" width="32" height="32"> Amazon VPC <code>vpc</code></p>

# Find out why a call from your VPC hangs

See whether each subnet where something runs has a way out to the internet and AWS's APIs, which Lambda functions are stuck behind an internet gateway they can't use, which subnets are running out of addresses, and what the NAT gateways and endpoints cost, without reading route tables by hand.
{ .lede }

<ul class="pills">
  <li>A map of where each subnet's traffic goes</li>
  <li>Read-only: only EC2's Describe calls</li>
  <li>The fix as a command to copy</li>
  <li>A page of its own in the browser tab</li>
  <li>Plain text outside Jupyter</li>
</ul>

The examples use acme's `acme-prod` VPC: two private subnets go out through a NAT gateway, but `private-c` is routed straight to the internet gateway, so `orders-etl` and `report-api` hang about one run in three.
{ .muted }

## Start here { #tour }

<div class="quick" markdown>

Which VPC?
{ .qgroup }

-   [What VPCs are there, and what runs in each?](#vpcs) `ui.vpcs()`

One VPC
{ .qgroup }

-   [Can what runs here get out?](#vpc-info) `ui.vpc_info('acme-prod')`
-   [Which subnets are running out of addresses?](#subnets) `ui.subnets('acme-prod')`
-   [What can reach it from the internet?](#security-groups) `ui.security_groups('acme-prod')`

Rather click?
{ .qgroup }

-   [The VPC's page in the browser tab](#browser) <span class="how">aws-analyzer serve</span>

</div>

## Set up in SageMaker { #setup }

<div class="steps" markdown>

1. **Install it** in a notebook cell:

    ```bash
    %pip install aws-analyzer
    ```

2. **Make the view.** It uses the notebook's IAM role and region, so there's nothing to configure.

    ```python
    from aws_analyzer import VPCView

    ui = VPCView()
    ui.help()             # every command, grouped by task; ui.help("vpc_info") shows one in full
    ```

</div>

## Every VPC in the region { #vpcs }

`vpcs()` lists the region's VPCs, the ones where something runs first, with what's wrong in each.
{ .gist }

Each line has the VPC's range, its subnets and zones, its NAT and internet gateways and what runs there: Lambda functions, OpenSearch domains, SageMaker notebooks, instances, load balancers and databases, found from their network interfaces. `check=False` lists them without reading each one for its warnings.

## Can what runs here get out? { #vpc-info }

`vpc_info('acme-prod')` says in one sentence whether every subnet where something runs has a way out, then what to fix, as commands to copy.
{ .gist }

A subnet's way out is the `0.0.0.0/0` route of its route table (the main one when it has none of its own). Through a NAT gateway, it gets out. Straight to an internet gateway, only what has a public address gets out, and a Lambda function never has one, so its calls wait until their timeout. With no route out, it reaches AWS only through the VPC's endpoints. The report shows each subnet's way, what runs there and what it costs a month: NAT gateway hours and data, interface endpoints and public IPv4 addresses.

!!! tip "Worth knowing"
    Lambda spreads a function's runs over its subnets, so one subnet without a way out makes some runs hang and not others. Without an S3 gateway endpoint, S3 traffic goes through the NAT gateway at $0.045 a GB; the gateway endpoint is free.

## Subnets, routes and endpoints { #subnets }

`subnets()`, `routes()` and `endpoints()` show the parts the verdict reads.
{ .gist }

`subnets('acme-prod')` gives each subnet's zone, range, free addresses (AWS keeps five in each), route table and way out. `routes('acme-prod')` lists every route table, the subnets that use it and every route, a route to something gone marked. `endpoints('acme-prod')` lists the gateway endpoints and the interface endpoints, with whether each answers the service's usual name (private DNS). `inside('acme-prod')` lists everything that runs in it, by subnet.

## Security groups { #security-groups }

`security_groups('acme-prod')` says what each group lets in and out, in words, and marks a rule that lets the whole internet reach SSH, RDP or a database.
{ .gist }

Each marked rule comes with what uses the group and the `aws ec2 revoke-security-group-ingress` command that takes it away.

## In the browser tab { #browser }

`aws-analyzer serve` gives each VPC a page of its own: a verdict, its numbers, a map of where each private subnet's traffic goes, the fixes, numbered, and the NAT traffic, what runs inside and the cost beside them.
{ .gist }

VPC opens on [its list](browser.md#vpcs): every VPC in the region, the ones with a problem first. Click one to open it, or search for its name or ID. A red dotted wire on the map is a subnet that can't get out; a thing running there opens its own page. The Subnets, Routes, Security groups, Endpoints and Inside tabs are the reports above.

<p class="part">Reference</p>

## Permissions { #permissions }

```json title="IAM policy"
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "ec2:DescribeVpcs", "ec2:DescribeSubnets", "ec2:DescribeRouteTables", "ec2:DescribeNatGateways",
      "ec2:DescribeInternetGateways", "ec2:DescribeVpcEndpoints", "ec2:DescribeSecurityGroups",
      "ec2:DescribeNetworkInterfaces", "ec2:DescribeFlowLogs", "cloudwatch:GetMetricData"
    ],
    "Resource": "*"
  }]
}
```

Anything it can't read shows up as a note, and the rest of the report still draws.

## Cost { #cost }

Every command reads EC2's Describe calls, which are free. `vpc_info()` also reads the NAT gateways' traffic from CloudWatch, two metrics per NAT gateway, which GetMetricData bills at $0.01 per 1,000 metrics. The costs it shows are estimates at us-east-1 list prices; data between zones and through interface endpoints is billed too, but can't be counted from here.

## Commands { #commands }

<div class="ref" markdown>

| Command | What it shows |
| :------ | :------------ |
| `vpcs(check=True)` | Every VPC in the region, what runs in each, and its warnings |
| `vpc_info(vpc, days=30)` | Whether what runs there can get out, the fixes, each subnet's way out and the cost |
| `subnets(vpc)` | Each subnet's zone, range, free addresses, route table and way out |
| `routes(vpc)` | Each route table, the subnets that use it and every route |
| `security_groups(vpc)` | What each group lets in and out, the rules open to the internet |
| `endpoints(vpc)` | Gateway and interface endpoints, and whether private DNS is on |
| `inside(vpc)` | Everything running in it, by subnet |

</div>
