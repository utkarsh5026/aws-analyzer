---
title: "Amazon SageMaker in the browser"
description: "How to see what SageMaker is billing in aws-analyzer, why a training job or pipeline failed, and how the notebook machine is doing live."
---

<p class="eyebrow"><img class="aws-icon" src="../images/aws/sagemaker.svg" alt="" width="32" height="32"> Amazon SageMaker</p>

# See what is billing, and why a job failed

Notebooks, endpoints, training jobs and pipelines in one place, and the machine you are on, live.
{ .lede }

## SageMaker: what's billing, and what broke { #sagemaker }

One page for SageMaker, with a tab per question: three about the notebook you're on, five about the whole account.
{ .gist }

![The Running now tab: the verdict that 3 things nobody seems to use cost $588.38 a month; how many are running, what they cost an hour and a month; and a bar per notebook, endpoint and job by what it costs an hour, old-experiment picked with the command that stops it and its settings](../images/browser-sagemaker-running-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The Running now tab: the verdict that 3 things nobody seems to use cost $588.38 a month; how many are running, what they cost an hour and a month; and a bar per notebook, endpoint and job by what it costs an hour, old-experiment picked with the command that stops it and its settings](../images/browser-sagemaker-running-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

*Running now* on demo data: what costs most is the longest bar, and amber looks forgotten.
{ .muted }

- **This machine** watches the notebook live ([below](#machine)). **Disk** draws what fills it; click a folder to look inside.
- **Environments** puts each kernel beside the Python environment it starts, and says which ones go when the notebook stops.
- **Running now** lists everything billed by the hour, and the stopped notebooks whose disks still cost money.
- **Endpoints** shows requests a day, and which endpoint nobody calls.
- **Who got in** has a line per person: when they opened a notebook, and who was refused.

### Why a training job failed { #training-job }

*Training jobs* gives each failure its cause. Open one for the line of your script that broke, what to change, and its log.

![The page of the training job bert-finetune-0516: the verdict that the GPU ran out of memory 13 minutes into training; a bar of its phases, starting, downloading, training and failed; the traceback with finetune.py and line 88 marked; and what to change, first to lower the batch size](../images/browser-sagemaker-job-light.webp#only-light){ width="1280" height="800" loading=lazy }
![The page of the training job bert-finetune-0516: the verdict that the GPU ran out of memory 13 minutes into training; a bar of its phases, starting, downloading, training and failed; the traceback with finetune.py and line 88 marked; and what to change, first to lower the batch size](../images/browser-sagemaker-job-dark.webp#only-dark){ width="1280" height="800" loading=lazy }

A job that ran out of GPU memory: what it went through, where it broke, and what to try.
{ .muted }

*Pipelines* draws a run as its steps, the failed one in red, and links to the training job behind it. It has the command that carries on from the failed step.

![The Pipelines tab: the verdict that churn-pipeline failed twice in a row at TrainModel; the three pipelines with their last runs as squares; the run drawn as a graph of steps, TrainModel red and the four after it never run; and beside it the error, a link to its log and the retry command](../images/browser-sagemaker-pipelines-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![The Pipelines tab: the verdict that churn-pipeline failed twice in a row at TrainModel; the three pipelines with their last runs as squares; the run drawn as a graph of steps, TrainModel red and the four after it never run; and beside it the error, a link to its log and the retry command](../images/browser-sagemaker-pipelines-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

`churn-pipeline` stopped at `TrainModel`, so four steps never ran.
{ .muted }

!!! tip "Worth knowing"
    Nothing here is stopped or deleted for you. Each fix is a command to copy.

??? more "What it reads"
    Only what [SageMaker's permissions](../sagemaker_env.md#permissions) list. *Who got in* comes from CloudTrail, which keeps 90 days. Costs are estimates from us-east-1 list prices.

## This machine, live { #machine }

On SageMaker, *This machine* watches the notebook the page runs on, so you see what's slow, full or forgotten while it happens.
{ .gist }

![This machine, the first tab of SageMaker's page: the verdict that the disk is 88% full and the GPU paid $1.52 an hour for is idle, with Free 6.3 GB and See the cheaper instance; a strip of CPU, memory, GPU, disk, three kernels and the cost so far; the last 10 minutes as a chart; and beside it what fills the disk](../images/browser-machine-light.webp#only-light){ width="1280" height="1000" loading=lazy }
![This machine, the first tab of SageMaker's page: the verdict that the disk is 88% full and the GPU paid $1.52 an hour for is idle, with Free 6.3 GB and See the cheaper instance; a strip of CPU, memory, GPU, disk, three kernels and the cost so far; the last 10 minutes as a chart; and beside it what fills the disk](../images/browser-machine-dark.webp#only-dark){ width="1280" height="1000" loading=lazy }

*This machine* on demo data: a Studio space with a nearly full disk, an idle GPU and a kernel nobody has touched in three hours.
{ .muted }

It's the first tab of SageMaker's page. The verdict says what to deal with first, and its buttons take you to the part of the page that does it. The strip and the chart move with every reading, every 5 seconds; the chart starts full, because `serve` reads the machine from the moment it starts on SageMaker and keeps the last 10 minutes.

*What's running* lists the processes holding the most memory. A kernel shows the notebook it runs and what it's doing: running a cell and for how long, idle, or idle for over an hour while holding 500 MB or more, which is a kernel you can shut down. Point at its line for `kill <pid>` to copy. Beside the fixes, *What fills the disk* is one bar of its biggest folders, and *Safe to clear* gives the command for each cache and the trash, with what clearing them all frees.

??? more "How it's read"

    - **CPU and processes**: two readings of `/proc`, five seconds apart. A process's share is of one vCPU, as `top` shows it.
    - **Which notebook a kernel runs**: the notebook's own Jupyter server, asked for its sessions with the token in its runtime file. If it can't be asked, the line under the table says why and the rest still shows.
    - **Disk, cost and settings**: read once when the page opens, again with *Read again*.
    - Pause stops following the readings. Nothing on the page stops a kernel or deletes a file: the commands are there to copy.
