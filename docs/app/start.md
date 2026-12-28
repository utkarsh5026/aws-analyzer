---
title: "Get started"
description: "How to open aws-analyzer in your browser: on your own machine with uvx, on a made-up demo account, or from a SageMaker notebook, and what the link it prints is made of."
---

<p class="eyebrow plain">Get started</p>

# Open it in one line

One command starts it on your machine and prints a link. It reads AWS with the sign-in you already have, and there is a made-up account to try it on first.
{ .lede }

<div class="quick" markdown>

Questions it answers
{ .qgroup }

-   [How do I open it?](#setup) `aws-analyzer serve`
-   [Can I try it without an AWS account?](#demo) `aws-analyzer demo`
-   [Why is the link so long?](#link) <span class="how">the token and the proxy</span>

</div>

## On your own machine { #laptop }

One line, with the AWS sign-in you already have.
{ .gist }

```bash
uvx aws-analyzer serve
```

Open the link it prints. It reads as the AWS CLI does: your environment variables, the default profile, or the one you name with `--profile acme-dev`. `--region eu-west-1` picks the region; without one, the page asks.

When the sign-in doesn't work, the page says so before anything else, with the command to copy:

- **No sign-in on this machine:** how to set one up, or the profiles you have, to pick one with a click.
- **It ran out:** the `aws sso login` for your profile. Run it in a terminal, then press *Try again*: no restart.
- **AWS refuses the key:** what's wrong with it, and where it's kept.

![The page before it can read anything: Which AWS profile should it read with? Nothing says which of the profiles on this machine to use. Three to pick: acme-dev and acme-prod, IAM Identity Center in eu-west-1, and personal, access keys](../images/browser-sign-in-light.webp#only-light){ width="1280" height="720" loading=lazy }
![The page before it can read anything: Which AWS profile should it read with? Nothing says which of the profiles on this machine to use. Three to pick: acme-dev and acme-prod, IAM Identity Center in eu-west-1, and personal, access keys](../images/browser-sign-in-dark.webp#only-dark){ width="1280" height="720" loading=lazy }

Profiles come from your `~/.aws` files. No key ever reaches the page.
{ .muted }

??? more "What it checks, and what it leaves alone"

    It asks AWS who you are (`sts:GetCallerIdentity`, which needs no permission) when the page opens. If AWS can't be reached, or is only busy, nothing stands in your way. A profile that asks for an MFA code isn't tried, because the code would have to be typed in the terminal. Once it's signed in, changing the profile takes a restart.

## Try it without an AWS account { #demo }

The whole page on a made-up account, on any machine with Python 3.11 or newer.
{ .gist }

```bash
uvx "aws-analyzer[demo]" demo
```

`uvx` comes with [uv](https://docs.astral.sh/uv/getting-started/installation/) and leaves your own Python alone. With pip: `pip install "aws-analyzer[demo]"`, then `aws-analyzer demo`.

It takes about 20 seconds to make the account, then prints the address to open. Start with the Lambda function `orders-etl`, which began failing a few minutes ago, or press *Watch* on a few things and see them move together.

Nothing reaches AWS: your credentials aren't read, every request that would leave your machine is refused, and nothing costs anything. So press whatever you like: invoke a function, start an execution, upload a file. It's all in the server's memory and gone when you stop it with Ctrl+C. A *Demo data* mark stays at the top of the page.

The agent there is a script that knows one question, "Which Lambda failed last night?". On your own account you pick a real model.

## Set up in SageMaker { #setup }

It runs in JupyterLab's terminal, on the same machine as your notebook, with the same AWS role.
{ .gist }

<div class="steps" markdown>

1. **Install aws-analyzer** in the Python environment the terminal uses. On a notebook instance the terminal starts in conda's `base`, while notebooks usually run in `python3`, so activate that one first (Studio's terminal and kernels share one).

    ```bash
    source activate python3          # notebook instances only
    pip install -U aws-analyzer
    ```

2. **Start it** in a terminal (**File → New → Terminal**):

    ```bash
    aws-analyzer serve
    ```

    It prints the address to open:

    ```text
    aws-analyzer <version> is serving its reports for your browser.

      Open: https://churn-nb.notebook.eu-west-1.sagemaker.aws/proxy/8765/?token=3f9c…
            (through Jupyter's proxy on notebook instance churn-nb: the same sign-in as your notebook)
      On this machine: http://127.0.0.1:8765/?token=3f9c…

      Reads AWS in eu-west-1, read-only, as the notebook does.
      Keep the link to yourself: its token is what lets a browser in.
      Lost it under the log? `aws-analyzer url` in another terminal prints it again.

    Ctrl+C stops it.
    ```

    Lost the link under the log of requests? Open another terminal and run `aws-analyzer url`: it prints the link of each server running on this machine (`--port 8765` for one, `--plain` for only the link).

3. **Open the link** in a new browser tab. Bookmark pages as you go: the address says which command is open and with what (`#/lambda_functions/@function/orders-etl?tab=errors`), so a bookmark or a reload opens it again.

</div>

The page needs to know which region to read. On SageMaker it's the notebook's own. Anywhere else, when neither `--region` nor your AWS settings name one, the page asks first, and reads the one you pick until the server stops.

??? more "Options, and running it without the command on PATH"

    | Option | What it does |
    |---|---|
    | `--port 8800` | The port to listen on (8765 by default; the next free one when it's taken, and it says so) |
    | `--region eu-west-1` | The region to read (the notebook's own by default; with none set, the page asks) |
    | `--profile dev` | An AWS profile from `~/.aws/config` |
    | `--max-rows 200` | The most rows a table shows (100 by default) |
    | `--host 0.0.0.0` | Listen beyond this machine (it warns you); SageMaker's proxy only needs the default, `127.0.0.1` |
    | `--quiet` | Don't write a line for each request and AWS call (see below) |

    While it runs, the terminal shows a line for each request the browser sends (method, status, path, time) and, under it, each AWS call the server made for it (`aws s3.ListObjectsV2 us-east-1 Bucket=acme-raw  ✓  42 ms`, or `✗ AccessDenied (403)` in red). Failures are red, the browser's mistakes yellow and anything over a second slow-coloured, so a page that broke or dragged is easy to trace. The link's token is never written. Colours follow the terminal; `NO_COLOR=1` turns them off.

    `serve` writes its link down while it runs, so `aws-analyzer url` can print it again: one small file per server in `~/.cache/aws-analyzer/servers/`, readable by you only, removed when the server stops (and by `url` when a server it names is gone). `AWS_ANALYZER_SERVERS=off` turns that off.

    `python -m aws_analyzer serve` is the same command, for when the environment's scripts folder isn't on PATH. Outside SageMaker (your laptop, an EC2 machine), it prints `http://127.0.0.1:8765/?token=...`; over SSH, forward the port with `ssh -L 8765:127.0.0.1:8765 ...`.

!!! tip "Worth knowing"

    **It keeps running until you stop it**, even when you close the terminal's tab or the browser: press Ctrl+C in that terminal, or shut the terminal down from JupyterLab's running sessions. **An auto-stop script may not see it:** many notebook instances stop after an hour without kernel activity, and the page isn't a kernel, so keep a notebook busy (or the instance stops while you read).

## Why the link looks the way it does { #link }

The server listens on this machine only; JupyterLab's proxy lets your browser in through the notebook's own address and sign-in, and the token keeps everyone else out.
{ .gist }

A browser on your laptop can't reach `127.0.0.1:8765` on a SageMaker machine: that address means "this machine" to whoever uses it. What it can reach is JupyterLab, at the notebook's address. JupyterLab's server proxy (jupyter-server-proxy, which SageMaker installs; it's how TensorBoard opens there too) forwards anything under `<notebook address>/proxy/8765/` to port 8765 on the machine, and only for someone already signed in to that notebook. `aws-analyzer serve` reads SageMaker's metadata file (`/opt/ml/metadata/resource-metadata.json`) to work out that address:

| Where it runs | The link |
|---|---|
| Notebook instance | `https://<instance address>.notebook.<region>.sagemaker.aws/proxy/8765/` |
| Studio, JupyterLab space | `https://<domain id>.studio.<region>.sagemaker.aws/jupyterlab/default/proxy/8765/` |
| Studio, Code Editor | `https://<domain id>.studio.<region>.sagemaker.aws/codeeditor/default/proxy/8765/` |
| Studio Classic | `https://<domain id>.studio.<region>.sagemaker.aws/jupyter/default/proxy/8765/` |
| Anywhere else | `http://127.0.0.1:8765/` |

A notebook instance's address isn't always its name: newer ones carry a few letters after it (`test2-kbmv.notebook...` for an instance called `test2`). Only SageMaker knows them, so the command asks it (`sagemaker:DescribeNotebookInstance`, which most notebook roles have). When it can't, it guesses from the name and says so under the link.

The `?token=...` on the end is a random key made each time the server starts. The page needs it once (it keeps it in a cookie for that address after that), and every request the page sends carries it, so another website open in the same browser can't use the server to read your AWS account.
