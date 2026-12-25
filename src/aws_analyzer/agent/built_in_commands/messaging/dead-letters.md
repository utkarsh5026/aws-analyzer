---
order: 2
description: What failed for good, why, how long it's kept, and how to move it back.
title: Failed messages
target: optional
---
## With a target

What's in the dead-letter queue of $TARGET, and why did those messages fail? Use queue_details, then the errors of the Lambda function that reads it. Say when the oldest is deleted, and give the command that moves them back for once the cause is fixed.

## Without one

Which dead-letter queues hold messages, and why did those messages fail? Use dead_letters, then the errors of the Lambda functions it names. Worst first: say when the oldest is deleted, and give the command that moves them back for once the cause is fixed.
