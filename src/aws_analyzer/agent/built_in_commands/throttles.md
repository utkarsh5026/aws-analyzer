---
order: 5
description: Throttled calls, concurrency limits and callers that give up or retry before the function is done.
title: Throttles and limits
toolkits: lambda
target: optional
---
## With a target

Is the function $TARGET throttled or limited? Check its throttles, reserved and account concurrency (function_details) and what its callers do when it's slow (caller_limits).

## Without one

Which Lambda functions are throttled or limited by concurrency, and what should change? Include the account's concurrency headroom.
