---
title: In a notebook
description: "How to use aws-analyzer in a Jupyter or SageMaker notebook: install it, make a view, read a report, set your time zone and pick a theme."
---

<p class="eyebrow plain">In a notebook</p>

# The same reports, in a cell

Every service is a view with commands that draw a report under the cell. It uses the notebook's own AWS role, so there's nothing to set up.
{ .lede }

<div class="hero-media">
<video class="hero-video" muted playsinline preload="none" poster="images/hero-poster.webp" width="1280" height="960" aria-label="A 30-second demo: AWS's raw JSON turned into plain sentences, a notebook that could cost up to $773.07 a month less, a failed Lambda run and its traceback, an agent saying what to fix first, and a question for each of the eight AWS services. Click to replay.">
<source src="images/hero-demo.mp4" type="video/mp4">
</video>
<div class="nb" role="img" aria-label="A notebook cell running ui.instance(): the space churn-analysis on an ml.g5.2xlarge at $1.52 an hour, with idle shutdown off and the GPU idle, and a finding that an ml.m5.2xlarge without a GPU would cost up to $773.07 a month less">
<div class="nb-bar"><span class="tab">churn-analysis.ipynb</span><span class="kernel">Python 3</span></div>
<div class="nb-in"><span class="prompt">[1]:</span><span class="call" style="--aa-chars:13">ui.instance()</span></div>
<div class="nb-out">
<p class="r-title">JupyterLab space churn-analysis</p>
<p class="r-sub">us-east-1 · the notebook this code runs in · running for 2d 5h</p>
<div class="r-cards">
<div><span>Instance</span><b>ml.g5.2xlarge</b></div>
<div><span>Price</span><b>$1.52/hour</b></div>
<div class="warn"><span>Idle shutdown</span><b>off</b></div>
<div class="warn"><span>GPU</span><b>idle</b></div>
</div>
<p class="r-finding"><strong>This ml.g5.2xlarge costs $1.52/hour, and its GPU is idle right now.</strong> If this notebook doesn't use the GPU, ml.m5.2xlarge has as many vCPUs and as much memory without one: <mark>$1.06/hour less, up to $773.07/month</mark>. Switch when the notebook is stopped.</p>
<p class="r-next">Next <code>disk('/home/sagemaker-user')</code> <code>running()</code></p>
</div>
</div>
</div>

## Your first report { #first }

<div class="steps" markdown>

1. **Install it** in a notebook cell:

    ```bash
    %pip install aws-analyzer
    ```

    `"aws-analyzer[all]"` adds pandas, the PDF and Excel readers and progress bars.

2. **Make a view and ask.** `help()` lists every command, grouped by task.

    ```python
    from aws_analyzer import LambdaView

    ui = LambdaView()
    ui.help()
    ui.functions()             # every function, worst first
    ui.errors("orders-etl")    # one function, errors by cause
    ```

3. **Rather click?** Most services have a window to look through in the notebook:

    ```python
    ui.explore()
    ```

</div>

## Every guide { #guides }

| Service | Start with | Window |
|---|---|---|
| [Amazon S3](s3.md) | `S3View()` | [Explorer](s3_explorer.md) |
| [Amazon DynamoDB](dynamodb.md) | `DynamoDBView()` | [Explorer](dynamodb_explorer.md) |
| [AWS Lambda](lambda_functions.md) | `LambdaView()` | [Explorer](lambda_explorer.md) |
| [AWS Step Functions](stepfunctions.md) | `StepFunctionsView()` | [Explorer](stepfunctions_explorer.md) |
| [Amazon API Gateway](apigateway.md) | `APIGatewayView()` | [Explorer](apigateway_explorer.md) |
| [SQS, SNS and EventBridge](messaging.md) | `MessagingView()` | [Explorer](messaging_explorer.md) |
| [Amazon Athena](athena.md) | `AthenaView()` | [Explorer](athena_explorer.md) |
| [Amazon VPC](vpc.md) | `VPCView()` |  |
| [Bedrock Knowledge Bases](bedrock_kb.md) | `BedrockKBView()` | [Explorer](bedrock_kb_explorer.md) |
| [Bedrock chat](bedrock_chat.md) | `chat()` | a window itself |
| [Amazon OpenSearch](opensearch.md) | `OpenSearchView()` | [Explorer](opensearch_explorer.md) |
| [Amazon SageMaker](sagemaker_env.md) | `SageMakerView()` |  |
| [The agent](agent.md) | `AgentView()` | `chat()` |

## Every report reads the same way { #pattern }

Learn one and you can read them all. Each report puts the answer first and ends with what to do about it.
{ .gist }

<div class="anatomy" markdown>

<div markdown>

1. **The answer**
   Cards with the few numbers that matter, in units you know: sizes, dollars a month, how long ago. A card turns amber when a warning below is about it.
2. **What needs a look**
   Findings, warnings first. Each one says what's wrong, why it matters, what it costs, and what to change.
3. **The detail**
   Tables you can sort, filter and trim, and the raw JSON folded away for when you want it.
4. **What to run next**
   Two or three numbered calls with the arguments already filled in, written as your notebook runs them
   (`ui.errors('orders-etl')`). `ui.next(1)` runs the first; `ui.next()` puts them all in a cell below.

</div>

<figure markdown>
![overview(): a table of four buckets with objects, size, estimated monthly cost, versioning, encryption and public access, and a list of warnings](images/overview-light.webp#only-light){ width="984" height="700" loading=lazy }
![overview(): a table of four buckets with objects, size, estimated monthly cost, versioning, encryption and public access, and a list of warnings](images/overview-dark.webp#only-dark){ width="984" height="700" loading=lazy }
<figcaption><code>ui.overview()</code> in the S3 guide: every bucket, what it costs, and what needs a look.</figcaption>
</figure>

</div>

Every service starts the same way. It uses the notebook's IAM role, so there's nothing to configure:

```python
from aws_analyzer import S3View  # or DynamoDBView, BedrockKBView, SageMakerView, OpenSearchView, LambdaView

ui = S3View()              # uses the notebook's IAM role
ui.help()                  # every command, grouped by task; ui.help("name") shows one in full
s3 = ui.core               # the analyzer behind the view: returns data instead of a report
```

## Times in your time zone { #timezone }

Times are in UTC until you pick a zone. Then every report and window, for every service, shows its times in your zone and says which one (`Last modified (IST)`, `since 2024-05-01 14:02 IST`), and dates you type in (`since="2024-05-01 10:00"`) are read there too:

```python
from aws_analyzer import set_timezone

set_timezone("Asia/Kolkata")   # or its city, "kolkata"; "America/New_York", "+05:30", "UTC" to go back
```

`set_timezone("local")` uses the machine's own zone, which on SageMaker is UTC, so name yours there. The `AWS_ANALYZER_TZ` environment variable picks the zone for every notebook (`AWS_ANALYZER_TZ=Asia/Kolkata`). CloudWatch's daily numbers stay in UTC days, since that's how AWS adds them up, and their columns say so (`Day (UTC)`).

## Pick how reports look { #themes }

Reports come in five themes, each made for a light or a dark notebook. `console` is the default. Pick another and every report from then on uses it, while the ones already in the notebook keep theirs:

```python
from aws_analyzer import set_theme

set_theme("soft")   # "console", "soft", "editorial", "brand" or "classic"; None goes back to the default
```

=== "Console"

    ![The top of a Lambda function's report in the console theme: its title, the cards with its numbers and its findings](images/theme-console-light.webp#only-light){ width="984" height="560" loading=lazy }
    ![The top of a Lambda function's report in the console theme: its title, the cards with its numbers and its findings](images/theme-console-dark.webp#only-dark){ width="984" height="560" loading=lazy }

    The default: boxed panels, WARN and INFO tags, and numbers in a monospace font. Dense, like the AWS console. `set_theme("console")`

=== "Soft"

    ![The top of a Lambda function's report in the soft theme: its title, the cards with its numbers and its findings](images/theme-soft-light.webp#only-light){ width="984" height="560" loading=lazy }
    ![The top of a Lambda function's report in the soft theme: its title, the cards with its numbers and its findings](images/theme-soft-dark.webp#only-dark){ width="984" height="560" loading=lazy }

    Rounded tiles on a light fill, small capitals over the numbers and columns, and the calls to run next as tiles. `set_theme("soft")`

=== "Editorial"

    ![The top of a Lambda function's report in the editorial theme: its title, the cards with its numbers and its findings](images/theme-editorial-light.webp#only-light){ width="984" height="560" loading=lazy }
    ![The top of a Lambda function's report in the editorial theme: its title, the cards with its numbers and its findings](images/theme-editorial-dark.webp#only-dark){ width="984" height="560" loading=lazy }

    Almost no boxes: a serif title, the numbers as a row of large figures, and findings as a list. `set_theme("editorial")`

=== "Brand"

    ![The top of a Lambda function's report in the brand theme: its title, the cards with its numbers and its findings](images/theme-brand-light.webp#only-light){ width="984" height="560" loading=lazy }
    ![The top of a Lambda function's report in the brand theme: its title, the cards with its numbers and its findings](images/theme-brand-dark.webp#only-dark){ width="984" height="560" loading=lazy }

    Navy and indigo, white cards with soft shadows, and an amber highlighter on what needs a look. `set_theme("brand")`

=== "Classic"

    ![The top of a Lambda function's report in the classic theme: its title, the cards with its numbers and its findings](images/theme-classic-light.webp#only-light){ width="984" height="560" loading=lazy }
    ![The top of a Lambda function's report in the classic theme: its title, the cards with its numbers and its findings](images/theme-classic-dark.webp#only-dark){ width="984" height="560" loading=lazy }

    The look before themes: thin borders and tinted boxes. `set_theme("classic")`

The `AWS_ANALYZER_THEME` environment variable picks the theme for every notebook (`AWS_ANALYZER_THEME=editorial`). The explorer windows draw their reports in the theme too (the one set when the window opens). The chat windows keep their own look, and text output reads the same in every theme.
