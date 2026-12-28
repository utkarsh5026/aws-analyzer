---
title: "Amazon VPC in the browser"
description: "How to see every VPC in aws-analyzer: which subnets have no way out, what runs in each, and what the NAT gateways cost."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/vpc.svg" alt="" width="32" height="32"> Amazon VPC</p>

# Every VPC, at a glance { #vpcs }

VPC opens on one list of every VPC in the region, the ones where something can't get out first, with what runs in each and what it costs.
{ .lede }

![The VPC list in the browser: 4 VPCs, 1 worth a look, about $59.31 a month; a banner saying that in acme-prod, private-c has no way out for orders-etl and report-api, with Open acme-prod; a search box and the views All, Can't get out, Worth a look, Has a NAT gateway and Empty; a line per VPC with its range, status, what runs inside, its subnets as squares by zone, its NAT traffic a day and its cost a month: acme-prod can't get out from 1 of 3 private subnets, the others are empty](../images/browser-vpcs-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The VPC list in the browser: 4 VPCs, 1 worth a look, about $59.31 a month; a banner saying that in acme-prod, private-c has no way out for orders-etl and report-api, with Open acme-prod; a search box and the views All, Can't get out, Worth a look, Has a NAT gateway and Empty; a line per VPC with its range, status, what runs inside, its subnets as squares by zone, its NAT traffic a day and its cost a month: acme-prod can't get out from 1 of 3 private subnets, the others are empty](../images/browser-vpcs-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

The VPC list on demo data, acme-prod first.
{ .muted }

A line per VPC: its name and range, its status in a word or two (Can't get out, Open to the internet, Low on addresses, Idle NAT gateway, Worth fixing, Empty or Healthy), what runs inside by kind, and a square per subnet, grouped by zone: green gets out through a NAT gateway, red has no way out, grey is public or reaches only endpoints, and an outline means nothing runs there. Then what its NAT gateways carried a day over the last 30 days, and what it costs a month.

The views and the search narrow the list, a column header sorts it, and a click on a line opens the [VPC's page](../vpc.md#browser), with *Subnets*, *Routes*, *Security groups*, *Endpoints* and *Inside* as tabs.

## What's behind a problem: Investigate { #investigate }

**Investigate**, on any problem a VPC's page shows, has the agent look for its cause and tell you what to do, without leaving the page.
{ .gist }

![Investigate on acme-prod: Cause found, private-c uses the route table made for the public subnets; a map from the route table, through the internet gateway that carries only public addresses, to about 1 run in 3 of orders-etl stuck there; then the commands that give it a route table of its own, what was ruled out and what it can't explain](../images/browser-investigate-vpc-light.webp#only-light){ width="1148" height="762" loading=lazy }
![Investigate on acme-prod: Cause found, private-c uses the route table made for the public subnets; a map from the route table, through the internet gateway that carries only public addresses, to about 1 run in 3 of orders-etl stuck there; then the commands that give it a route table of its own, what was ruled out and what it can't explain](../images/browser-investigate-vpc-dark.webp#only-dark){ width="1148" height="762" loading=lazy }

Why orders-etl can't get out of one of its subnets, on demo data.
{ .muted }

It follows the subnet's routes, the security groups and the endpoints, and the errors of a Lambda function stuck there. The button beside the verdict takes every problem together, or reads *Look deeper* when nothing is wrong. It only reads: the commands are yours to run. [What a case shows](lambda.md#investigate) is in Lambda's guide.

It can't see who changed a route or when, nor whether a packet arrived: AWS keeps those in CloudTrail and flow logs, and it says so.
