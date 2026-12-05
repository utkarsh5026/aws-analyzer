---
order: 3
description: Whether the bucket's notifications reach their functions, and what broke the link if not.
title: Did my upload start the function?
toolkits: s3 lambda
target: optional
runbook: s3-trigger-not-firing
---
## With a target

Do uploads to $TARGET start the functions they should? Use s3_triggers: each notification, the files it covered in the last 24 hours, whether the function ran and what broke the link.

## Without one

Which bucket notifications invoke Lambda functions, and is any of them broken?
