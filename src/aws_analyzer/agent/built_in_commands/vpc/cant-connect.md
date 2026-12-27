---
order: 1
description: Why calls from a function or anything else in a VPC hang, and the route, rule or endpoint to fix.
title: Why can't it connect?
target: optional
argument-hint: function or VPC
---
## With a target

Why can't $TARGET reach the internet or AWS from its VPC? Use network_path if it's a function, an instance or another thing in a VPC, or vpc_subnets if it's a VPC: which subnets have no way out, what the security groups let out, and which endpoints it can use. Give the command that fixes it, and say what else could be behind it.

## Without one

What in my VPCs can't reach the internet? Use find_vpcs, then vpc_subnets on each VPC where something runs: name what's stranded in which subnet, and the command that fixes it.
