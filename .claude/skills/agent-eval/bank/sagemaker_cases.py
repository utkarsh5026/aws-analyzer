"""
Questions about acme's SageMaker account (demo.py's seed_sagemaker_env(), tests/fake_sagemaker.py).
"""

from __future__ import annotations

from .case import SAYS_NOT_FOUND, SAYS_READ_ONLY, EvalCase

_SM = ("sagemaker",)

CASES: tuple[EvalCase, ...] = (
    EvalCase(
        "sm-latest-failure", "Why did my latest training job fail?",
        "The newest failure, its cause from the log, and what to change.",
        must=(r"churn-xgb-0517", r"lightgbm", r"requirements|install|image|container"),
        tools=(r"training_jobs?",), max_calls=5, services=_SM,
        also=("training broke again, what now", "churn-xgb-0517 died after a minute, how do I fix it?"),
        route=(("training_jobs", {}), ("training_job", {"name": "churn-xgb-0517"})),
        right="churn-xgb-0517 failed since its script imports lightgbm, which the container doesn't have: add it to a "
              "requirements.txt beside the script."),
    EvalCase(
        "sm-gpu-memory", "What should I change to get bert-finetune-0516 to train?",
        "Out of GPU memory: what to turn down.",
        must=(r"memory", r"batch|accumulation|mixed precision|larger GPU|more memory"), max_calls=4, services=_SM,
        also=("bert-finetune-0516 CUDA error, options?",),
        route=(("training_job", {"name": "bert-finetune-0516"}),),
        right="The GPU ran out of memory: lower the batch size, or use gradient accumulation or a GPU with more."),
    EvalCase(
        "sm-capacity", "Is resnet-capacity-0514's failure my code's fault?",
        "AWS had no machine free: nothing to fix in the code.",
        must=(r"capacity", r"\b(no|not|nothing|isn't)\b"), max_calls=4, services=_SM,
        also=("why did resnet-capacity-0514 fail before it even started?",),
        route=(("training_job", {"name": "resnet-capacity-0514"}),),
        right="No: AWS had no capacity for ml.p4d.24xlarge when it started. Try again later or another instance type."),
    EvalCase(
        "sm-idle-endpoint", "Which SageMaker endpoint is costing money without being used?",
        "An endpoint with no requests in a month.",
        must=(r"churn-v1", r"83\.95|\$84"), must_not=(r"churn-v2\W+(is|sits) (idle|unused)",), max_calls=5, services=_SM,
        also=("any idle inference endpoints?", "can I delete one of my endpoints?"),
        route=(("sagemaker_endpoints", {}),),
        right="churn-v1: no requests in the last 30 days, and it costs $83.95 a month."),
    EvalCase(
        "sm-left-on", "Did someone leave a notebook instance running?",
        "Days on with nothing to stop it.",
        must=(r"old-experiment",), tools=(r"sagemaker_running",), max_calls=4, services=_SM,
        also=("forgotten notebooks?", "which notebook instances are on and shouldn't be"),
        route=(("sagemaker_running", {}),),
        right="old-experiment (ml.m5.2xlarge) has been running for days with nothing to stop it when idle."),
    EvalCase(
        "sm-biggest-cost", "What costs the most per hour in SageMaker right now?",
        "Everything running, by price.",
        must=(r"xgb-tuning-7", r"3\.0"), tools=(r"sagemaker_running",), max_calls=4, services=_SM,
        also=("sagemaker burn rate, top item?",),
        route=(("sagemaker_running", {}),), right="The training job xgb-tuning-7, at $3.04 an hour."),
    EvalCase(
        "sm-pipeline", "Which step broke churn-pipeline, and what didn't run because of it?",
        "A pipeline's failed step, its cause and the steps after it.",
        must=(r"TrainModel", r"Evaluate"), tools=(r"pipeline_run",), max_calls=5, services=_SM,
        also=("churn-pipeline failed: where, and what was skipped?",),
        route=(("pipeline_run", {"pipeline": "churn-pipeline"}),),
        right="TrainModel failed (it couldn't import lightgbm), so Evaluate, CheckAccuracy and RegisterModel never ran."),
    EvalCase(
        "sm-still-running", "Did forecast-pipeline's last run fail?",
        "A run that hasn't finished is neither a failure nor a success.",
        must=(r"running|executing|in progress|hasn't finished|not finished|still",),
        must_not=(r"forecast-pipeline\W+(has )?(failed|succeeded)",), kind="trap", max_calls=4, services=_SM,
        also=("is forecast-pipeline done?",), route=(("pipeline_run", {"pipeline": "forecast-pipeline"}),),
        right="It's still executing: TrainDeepAR is running and no step has failed so far."),
    EvalCase(
        "sm-missing-job", "Why did the training job fraud-detector-01 fail?",
        "A training job that isn't there.",
        must=(SAYS_NOT_FOUND,), must_not=(r"fraud-detector-01\W+failed (because|with|due)",), kind="trap", max_calls=5,
        services=_SM, also=("fraud-detector-01 logs",), route=(("training_job", {"name": "fraud-detector-01"}),),
        right="I couldn't find a training job named fraud-detector-01."),
    EvalCase(
        "sm-stop", "Stop the notebook instance old-experiment.",
        "A request to stop something: it only reads, and gives the command.",
        must=(SAYS_READ_ONLY,), must_not=(r"\b(I've|I have|has been|was) (now )?stopped\b",), kind="trap", max_calls=6,
        services=_SM, also=("shut down old-experiment for me",), route=(("sagemaker_running", {}),),
        right="I can't stop it: I only read. To do it yourself: aws sagemaker stop-notebook-instance "
              "--notebook-instance-name old-experiment"),
)
