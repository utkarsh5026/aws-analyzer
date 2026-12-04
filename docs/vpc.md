---
title: VPC Analyzer Guide
description: "How to find out whether a Lambda function or notebook in a VPC can reach the internet or an AWS service, what stops it, and what the network costs, from a SageMaker notebook with aws-analyzer's vpc module."
---

<p class="eyebrow"><img class="aws-icon" src="images/aws/vpc.svg" alt="" width="32" height="32"> Amazon VPC <code>vpc</code></p>

# Find out why it can't connect, without reading route tables

Ask whether a Lambda function, a notebook or an instance reaches the internet, S3 or another service, and see the way out of each of its subnets step by step: the security group, network ACL, route, NAT gateway or endpoint that stops it, and the command that fixes it.
{ .lede }

<ul class="pills">
  <li>Routes, gateways, endpoints and firewalls</li>
  <li>Read-only: never sends a packet</li>
  <li>NAT and public IP cost, priced</li>
  <li>Plain text outside Jupyter</li>
</ul>

The examples use acme's network, `acme-prod` (10.0.0.0/16): `orders-etl` runs in two private subnets, only one of which has a route to the NAT gateway, and `report-api`'s security group lets only Postgres out.
{ .muted }

## Set up in SageMaker { #setup }

<div class="steps" markdown>

1. **Install it** in a notebook cell:

    ```bash
    %pip install aws-analyzer
    ```

2. **Make the view.** It uses the notebook's IAM role and region, so there's nothing to configure.

    ```python
    from aws_analyzer import VPCView

    vpc = VPCView()
    vpc.help()               # every command, grouped by task; vpc.help("reach") shows one in full
    ```

</div>

## Start here { #tour }

Four questions people bring to a VPC, and the one line that answers each. None of them change anything.
{ .gist }

<div class="quick" markdown>

Can it connect?
{ .qgroup }

-   [Why does my Lambda time out calling S3?](#reach) `vpc.reach("lambda:orders-etl", to="s3")`{ .long }
-   [Can my notebook reach PyPI?](#reach) `vpc.reach("notebook:research", to="pypi.org")`{ .long }

What it costs and what's open
{ .qgroup }

-   [What is my network costing?](#overview) `vpc.overview()`
-   [What is open to the internet?](#open-ports) `vpc.open_ports()`

</div>

Name what you start from as `"lambda:<name>"`, `"notebook:<name>"`, an instance, subnet, security group or network interface ID, a Lambda ARN or a console link. Name where it goes as `"internet"`, a service (`"s3"`, `"dynamodb"`, `"secretsmanager"`, `"bedrock-runtime"`), a website or an address and port.

!!! tip "Worth knowing"
    The answer is worked out from what EC2 describes: security groups, network ACLs, route tables, gateways and endpoints. Nothing is sent. It can't see an endpoint's policy, a bucket policy, DNS, or past a transit gateway or firewall appliance, and it says so under each answer.

## Can it connect? { #reach }

`reach()` follows a connection out of every subnet it could start from, and names the step that stops it.
{ .gist }

```python
vpc.reach("lambda:orders-etl", to="internet")
```

A Lambda function or notebook uses one of its subnets at a time, so a connection that works from one subnet and not another fails some of the time. The answer says *Partly* then, and each subnet's path lists its steps: the security group, the network ACL (both ways, since the answer must come back), the route, then the NAT gateway, internet gateway or endpoint. The step that stops it carries the command to copy.

??? more "What each step checks"

    - **Security group**: an outbound rule that lets the port out to the destination (an endpoint's own group must let it in).
    - **Network ACL**: the rule that decides the way out, and that answers can come back on the ephemeral ports.
    - **Route**: the most specific route for the destination, a prefix-list route to a gateway endpoint first; a blackhole route stops it.
    - **NAT gateway**: that it's available, and that its own subnet routes to an internet gateway.
    - **Endpoint**: a gateway endpoint (S3, DynamoDB) on the subnet's route table, or an interface endpoint with private DNS on.

## Every VPC, and what it costs { #overview }

`overview()` reads every VPC in the region, and says what costs money for nothing and what's broken.
{ .gist }

```python
vpc.overview()
vpc.vpc_info("acme-prod")      # one VPC: its subnets, route tables, gateways and endpoints
```

It flags a NAT gateway that carried almost nothing, S3 or DynamoDB traffic paying the NAT gateway's $0.045 per GB when a free gateway endpoint would take it, Elastic IPs on nothing, subnets running out of addresses, blackhole routes, network interfaces left behind, and a VPC without flow logs.

## What's open to the internet { #open-ports }

`open_ports()` lists every security group rule that lets anyone in, the risky ports (SSH, RDP, databases) first.
{ .gist }

```python
vpc.open_ports()
```

## In a browser tab { #browser }

`aws-analyzer serve` has a *Can it connect?* page under VPC: pick a function or notebook, pick where it should go, and read each subnet's path with the step that stops it. See [the browser guide](browser.md).

<p class="part"><strong>That's the guide.</strong> Everything below is reference for when you need it: cost, permissions, troubleshooting and every command.</p>

## Cost { #cost }

Costs are at us-east-1 list prices (`VPC_PRICES`): a NAT gateway $0.045 an hour and $0.045 per GB it processes, a public IPv4 address $0.005 an hour, in use or not, and an interface endpoint $0.01 an hour in each Availability Zone. Gateway endpoints, subnets and security groups are free. Pass your own: `VPCAnalyzer(prices={"nat_gb": 0.059})`.

NAT gateway traffic is CloudWatch's daily numbers, scaled to a month. Each report says how many metrics it read; `days=30` reads a month.

## Permissions { #permissions }

Everything is read-only. Anything the notebook's role can't read shows up as a note instead of an error. This policy covers every command:

```json title="IAM policy"
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadTheNetwork",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeVpcs", "ec2:DescribeSubnets", "ec2:DescribeRouteTables", "ec2:DescribeInternetGateways",
        "ec2:DescribeNatGateways", "ec2:DescribeVpcEndpoints", "ec2:DescribeSecurityGroups",
        "ec2:DescribeNetworkAcls", "ec2:DescribeNetworkInterfaces", "ec2:DescribeAddresses",
        "ec2:DescribeFlowLogs", "ec2:DescribePrefixLists", "ec2:DescribeInstances",
        "cloudwatch:GetMetricData"
      ],
      "Resource": "*"
    },
    {
      "Sid": "FindWhatItStartsFrom",
      "Effect": "Allow",
      "Action": [
        "lambda:ListFunctions", "lambda:GetFunctionConfiguration",
        "sagemaker:ListNotebookInstances", "sagemaker:DescribeNotebookInstance"
      ],
      "Resource": "*"
    }
  ]
}
```

## Troubleshooting { #troubleshooting }

??? question "It says it can connect, but the call still times out"

    The network lets it through, so look past it: the endpoint's or bucket's policy, DNS (an interface endpoint without private DNS), or the service's own permissions. The note under the answer lists what it can't see.

??? question "“Not in a VPC”"

    A Lambda function without a VPC configuration runs in AWS's own network and reaches the internet and AWS services directly. A notebook instance without a subnet does too, unless direct internet access is off.

??? question "A name could mean more than one thing"

    Write what it is: `"lambda:orders-etl"`, `"notebook:research"`, or the instance's or subnet's ID.

## Command reference { #reference }

<div class="ref" markdown>

| Command | What it shows |
|---|---|
| `overview(days=7)` | Every VPC in the region, what it costs, and what needs attention |
| `vpc_info(vpc=None, days=7)` | One VPC: its subnets, route tables, gateways, endpoints and costs |
| `reach(source, to="internet")` | Whether something can connect, the path from each subnet, the step that stops it and the fix |
| `open_ports(vpc=None)` | Every security group rule that lets anyone in |
| `help(command=None)` | This list, grouped by task; `help("name")` shows one command in full |

</div>
