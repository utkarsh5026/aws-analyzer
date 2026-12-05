---
order: 2
description: Timeouts, cold starts and memory: where the time goes and the memory size worth trying.
title: Why is it slow?
toolkits: lambda
target: optional
---
## With a target

Why is the function $TARGET slow or timing out? Use function_performance: run times against the timeout, cold starts against warm, memory used against memory set, runs that hang, and whether it got slower after a deploy. Say what the slow runs wait on (search_code) and the memory and timeout worth trying, with the cost of each.

## Without one

Which Lambda functions are slow or close to their timeout? Rank them, and for the worst say where the time goes (cold starts, memory, a slow call) and what to change.
