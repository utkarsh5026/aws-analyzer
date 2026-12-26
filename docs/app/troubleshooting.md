---
title: "Troubleshooting"
description: "What to do when the aws-analyzer page does not open, says it needs its link, finds no region, or your AWS sign-in has run out."
---

<p class="eyebrow plain">Troubleshooting</p>

# Troubleshooting { #troubleshooting }

??? question "The page says *This page needs its link*"

    Open the address `aws-analyzer serve` printed, the one ending in `?token=...`. A server started again has a new token, so an old link stops working.

??? question "The link opens a blank page, or not my notebook"

    If the terminal says the address was *guessed from its name*, SageMaker didn't say the notebook's address (the role lacks `sagemaker:DescribeNotebookInstance`). Take the address your notebook is open at, up to `.sagemaker.aws`, and add the `/proxy/8765/?token=...` the terminal printed.

??? question "The link gives *404* or *bad gateway*"

    Check the server is still running in the terminal, and that the port in the link is the one it printed (it moves to the next free port when 8765 is taken). If the address itself is wrong for your setup, take your JupyterLab address up to `/lab` and put `proxy/8765/` in place of `lab`.

??? question "*command not found: aws-analyzer*"

    The terminal's Python environment doesn't have it, or its scripts folder isn't on PATH. Activate the environment you installed it in (`source activate python3` on a notebook instance), or run `python -m aws_analyzer serve`.

??? question "*no region* or *Couldn't start Lambda*"

    boto3 found no region: start it with `--region us-east-1` (or set `AWS_DEFAULT_REGION`). On SageMaker the notebook's own region is found by itself.

??? question "*Your AWS sign-in has run out*, or *This machine isn't signed in to AWS yet*"

    Run the command the page shows in a terminal, then press *Try again*. Credentials in environment variables (`AWS_ACCESS_KEY_ID`, ...) belong to the terminal that started the server, so new ones take a restart. See [On your own machine](start.md#laptop).

??? question "The terminal shows a second link, *Checking the proxy for live updates*"

    It's a page that checks whether your notebook's proxy passes live updates, which a later version of this page needs (progress bars, Lambda runs as they happen). Open it, wait about fifteen seconds, and send the results it shows to the project ([an issue](https://github.com/utkarsh5026/aws-analyzer/issues) will do): it reads nothing from AWS, and the results hold no token or notebook name.
