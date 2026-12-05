---
order: 1
description: Failed executions grouped by where and why, with the Lambda run behind a failed step.
title: Why did it fail?
toolkits: stepfunctions
target: optional
---
## With a target

Why do executions of $TARGET fail? Use state_machine_failures: group them by state and error, read the newest of each (execution_details) and the Lambda run behind a failed step, and say the fix.

## Without one

Which state machines failed recently, at which state, and why?
