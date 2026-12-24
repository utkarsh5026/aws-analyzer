"""
sagemaker_env.py - SageMaker toolkit for SageMaker / Jupyter notebooks: the notebook you're running in, what fills
its disk, its Python environments, everything else in SageMaker that's running and billing, and what you launch
from it: training jobs (why one failed, and its log), endpoints (which are idle, and what each costs) and pipelines
(where a run broke).

Part of aws-analyzer: ``pip install aws-analyzer``, then ``from aws_analyzer import SageMakerView``. It isn't called
sagemaker.py, so it's never mixed up with the SageMaker Python SDK (``import sagemaker``).

Requirements: boto3 (required). pandas only for DataFrames, IPython only for rich
HTML output. All are preinstalled on SageMaker.

The file has two layers:

    SageMakerAnalyzer  Pure logic. Reads this machine (SageMaker's metadata file, memory,
                       disks, GPUs) and talks to AWS, and returns plain Python data
                       (dataclasses, dicts, lists, DataFrames). Never prints.
    SageMakerView      Notebook UI. Calls SageMakerAnalyzer and renders readable
                       cards and tables (HTML in Jupyter, plain text in a terminal).

Nothing in this file changes AWS: it never stops a notebook or deletes an app or an endpoint,
and it never removes a file. Where one of those would help, it shows the command to run. The
one thing it makes is what new_env() is asked for: a Python environment, in a folder that's
kept when the notebook stops, and its Jupyter kernel.

Quick start
-----------
    ui = SageMakerView()                              # or SageMakerView(SageMakerAnalyzer(region="eu-west-1"))
    ui.help()                                         # list every command
    ui.instance()                                     # this notebook: type, cost, idle shutdown, CPU / memory / disk / GPU
    ui.instance("team-notebook")                      # another notebook instance, or a Studio space by name
    ui.disk()                                         # what fills the disk, and caches or trash you can clear
    ui.disk("~/SageMaker/data")                       # one folder
    ui.envs()                                         # the Python environments and Jupyter kernels here
    ui.new_env("3.11")                                # a Python 3.11 environment with its own kernel, kept when it stops
    ui.running()                                      # everything running and billing in the region, and what looks forgotten
    ui.access()                                       # who opened, started or stopped notebooks in the last 30 days
    ui.training_jobs()                                # the training jobs of the last 7 days, and why any failed
    ui.training_job("train-0517")                     # one job: why it failed, what to change, and its log
    ui.endpoints()                                    # every endpoint: requests in 30 days, $/month, the idle ones
    ui.pipelines()                                    # the pipelines and how their latest runs went
    ui.pipeline_run("churn-pipeline")                 # its latest run: the step that broke, as a graph and a waterfall

    sm = ui.core                                      # same analyzer, raw data
    report = sm.instance()                            # InstanceReport: .notebook (settings), .machine (right now)
    df = sm.running().to_df()                         # one row per notebook, app, endpoint and job
    logins = sm.access(days=30).to_df()               # one row per sign-in, start and stop, from CloudTrail
    folders = sm.disk().to_df()                       # folder sizes
    envs = sm.environments().to_df()                  # one row per Python environment
    jobs = sm.training_jobs(since="30d").to_df()      # one row per training job
    detail = sm.training_job("train-0517")            # TrainingDetail: .job, .hosts (each instance's log lines)
    idle = sm.endpoints(days=30).to_df()              # one row per endpoint, with its requests and $/month
    run = sm.pipeline_run("churn-pipeline")           # PipelineRun: .steps, each with its status and job
"""

from __future__ import annotations

from .._kit.fmt import HOURS_PER_MONTH, human_age, human_money, human_size
from .prices import INSTANCE_TYPES, SAGEMAKER_PRICES
from .helpers import (
    GB, KB, MB, TB, app_label, describe_instance, env_name, hourly_price, human_runtime, instance_spec, kernel_label,
    lifecycle_idle, new_env_call, parse_python_version, parse_pyvenv_cfg, shell_path,
)
from .models import (
    AccessEvent, AccessReport, PersonAccess, Billable, Clearable, DiskEntry, DiskReport, EnvPlan, EnvReport, EnvResult, EnvStep, Environment, GPUInfo,
    InstanceReport, JupyterSessions, KernelSession, KernelSpec, Machine, NotebookInfo, ProcessInfo, PythonEnv, RunningReport, Volume,
    EndpointReport, EndpointUse, HostLine, HostLog, PipelineInfo, PipelineRun, PipelineRunSummary, PipelinesReport,
    PipelineStep, StatusChange, TrainingDetail, TrainingJob, TrainingList, FileHit, FileSearch, FileText, LineHit,
)
from .analysis.training import (
    LOG_LINES, MOST_HOSTS, TRAINING_LOG_GROUP, failure_kind, find_error, host_log, host_of, parse_training_detail,
    parse_training_summary, short_reason, training_findings, training_list_findings, why_it_failed,
)
from .analysis.endpoints import (
    LOW_TRAFFIC_PER_DAY, SERVER_ERROR_SHARE, STALE_DAYS, endpoint_findings, endpoint_monthly, is_idle, is_stale,
)
from .analysis.pipelines import (
    StepBar, StepEdge, StepLayout, StepNode, failed_steps, merge_steps, parse_definition, parse_pipeline_step,
    parse_run_summary, pipeline_findings, pipeline_layout, pipelines_findings, run_reason, step_next, step_waterfall,
)
from .jobs import PIPELINE_RUNS, TRAINING_LIMIT
from .analysis.machine import (
    busy_share, kernel_id_of, parse_gpus, parse_loadavg, parse_meminfo, parse_metadata, parse_proc_stat, parse_process,
    parse_process_ticks, parse_sessions,
)
from .analysis.overview import (
    MachineProblem, MachineVerdict, machine_findings, machine_passing, machine_problems, machine_verdict,
    running_seconds,
)
from .jupyter import RUNTIME_FOLDER
from .analysis.common import FULL, TabVerdict
from .analysis.access import (
    EVENT_ACTIONS, HISTORY_DAYS, LOOKUP_LIMIT, access_by_person, access_findings, for_notebook, is_public_ip,
    parse_access_event,
)
from .analysis.notebooks import (
    AUTOSTOP_SAMPLE, apply_studio_settings, idle_shutdown_commands, instance_findings, notebook_costs, parse_app,
    parse_notebook_instance, smaller_type, stop_command, studio_idle,
)
from .analysis.disk import clear_command, clearable_kind, disk_findings, folder_tree
from .analysis.running import LONG_RUNNING, parse_endpoint, parse_processing_job, parse_training_job, running_findings
from .analysis.envs import (
    CHANNEL, KERNELS_FOLDER, LIFECYCLE_NAME, LOW_DISK, TOOLS, env_failure, env_findings, env_steps,
    kernels_lifecycle, lost_envs, on_start_script, output_tail, package_list, parse_conda_history, plan_findings,
    step_command,
)
from .analysis.search import (
    FILE_KINDS, FileQuery, close_words, file_kind, hit_score, is_environment, is_secret_file, is_skipped_folder,
    match_file, near_misses, notebook_rows, parse_file_query, rank_hits, text_rows, wants_file,
)
from .analysis.settings import idle_label, settings_rows
from .analysis.access_story import (
    AccessLane, AccessMoment, AccessStory, AccessTotals, access_lanes, access_moment, access_story, access_verdict,
)
from .analysis.billing_story import BilledThing, BillingStory, BillingTotals, StoppedDisk, billed_thing, billing_story
from .analysis.disk_story import (
    BigFile, BiggerDisk, DiskStory, DiskTile, bigger_disk, disk_story, disk_tiles, disk_verdict,
)
from .analysis.endpoint_story import (
    DayCount, EndpointLine, EndpointStory, EndpointTotals, endpoint_line, endpoint_story,
)
from .analysis.env_story import EnvFix, EnvPair, EnvStory, PairEnv, PairKernel, env_fixes, env_pairs, env_story
from .analysis.pipeline_story import (
    PipelineLine, RunMark, RunStory, StepBox, pipeline_line, pipelines_verdict, run_mark, run_story,
)
from .analysis.training_story import (
    BrokeAt, HostStory, JobLine, JobPhase, JobStory, LogRow, TrainingTotals, fixes_for, host_story, job_line,
    job_phases, job_story, job_verdict, kind_label, own_frame, problems_first, training_totals, training_verdict,
)
from .files import MOST_HITS
from .machine import METADATA_FILE
from .analyzer import SageMakerAnalyzer
from .view import SageMakerView

__all__ = [
    "idle_label",
    "settings_rows",
    "AccessMoment",
    "AccessLane",
    "AccessTotals",
    "AccessStory",
    "access_moment",
    "access_lanes",
    "access_verdict",
    "access_story",
    "BilledThing",
    "StoppedDisk",
    "BillingTotals",
    "BillingStory",
    "billed_thing",
    "billing_story",
    "DiskTile",
    "BigFile",
    "BiggerDisk",
    "DiskStory",
    "disk_tiles",
    "bigger_disk",
    "disk_verdict",
    "disk_story",
    "DayCount",
    "EndpointLine",
    "EndpointTotals",
    "EndpointStory",
    "endpoint_line",
    "endpoint_story",
    "PairKernel",
    "PairEnv",
    "EnvPair",
    "EnvFix",
    "EnvStory",
    "env_pairs",
    "env_fixes",
    "env_story",
    "RunMark",
    "PipelineLine",
    "StepBox",
    "RunStory",
    "run_mark",
    "pipeline_line",
    "pipelines_verdict",
    "run_story",
    "JobLine",
    "TrainingTotals",
    "JobPhase",
    "LogRow",
    "HostStory",
    "BrokeAt",
    "JobStory",
    "kind_label",
    "fixes_for",
    "job_line",
    "problems_first",
    "training_totals",
    "training_verdict",
    "own_frame",
    "host_story",
    "job_phases",
    "job_verdict",
    "job_story",
    "TabVerdict",
    "JupyterSessions",
    "KernelSession",
    "busy_share",
    "kernel_id_of",
    "parse_proc_stat",
    "parse_process_ticks",
    "parse_sessions",
    "MachineProblem",
    "MachineVerdict",
    "machine_findings",
    "machine_passing",
    "machine_problems",
    "machine_verdict",
    "running_seconds",
    "RUNTIME_FOLDER",
    "EndpointReport",
    "EndpointUse",
    "HostLine",
    "HostLog",
    "PipelineInfo",
    "PipelineRun",
    "PipelineRunSummary",
    "PipelinesReport",
    "PipelineStep",
    "StatusChange",
    "TrainingDetail",
    "TrainingJob",
    "TrainingList",
    "LOG_LINES",
    "MOST_HOSTS",
    "TRAINING_LOG_GROUP",
    "failure_kind",
    "find_error",
    "host_log",
    "host_of",
    "parse_training_detail",
    "parse_training_summary",
    "short_reason",
    "training_findings",
    "training_list_findings",
    "why_it_failed",
    "LOW_TRAFFIC_PER_DAY",
    "SERVER_ERROR_SHARE",
    "STALE_DAYS",
    "endpoint_findings",
    "endpoint_monthly",
    "is_idle",
    "is_stale",
    "StepBar",
    "StepEdge",
    "StepLayout",
    "StepNode",
    "failed_steps",
    "merge_steps",
    "parse_definition",
    "parse_pipeline_step",
    "parse_run_summary",
    "pipeline_findings",
    "pipeline_layout",
    "pipelines_findings",
    "step_next",
    "run_reason",
    "step_waterfall",
    "PIPELINE_RUNS",
    "TRAINING_LIMIT",
    "AUTOSTOP_SAMPLE",
    "AccessEvent",
    "AccessReport",
    "EVENT_ACTIONS",
    "HISTORY_DAYS",
    "LOOKUP_LIMIT",
    "PersonAccess",
    "access_by_person",
    "access_findings",
    "for_notebook",
    "is_public_ip",
    "parse_access_event",
    "CHANNEL",
    "FULL",
    "GB",
    "HOURS_PER_MONTH",
    "INSTANCE_TYPES",
    "KB",
    "KERNELS_FOLDER",
    "LIFECYCLE_NAME",
    "LONG_RUNNING",
    "LOW_DISK",
    "MB",
    "METADATA_FILE",
    "SAGEMAKER_PRICES",
    "TB",
    "TOOLS",
    "Billable",
    "Clearable",
    "DiskEntry",
    "DiskReport",
    "EnvPlan",
    "EnvReport",
    "EnvResult",
    "EnvStep",
    "Environment",
    "GPUInfo",
    "InstanceReport",
    "KernelSpec",
    "Machine",
    "NotebookInfo",
    "ProcessInfo",
    "PythonEnv",
    "RunningReport",
    "SageMakerAnalyzer",
    "SageMakerView",
    "Volume",
    "app_label",
    "apply_studio_settings",
    "clear_command",
    "clearable_kind",
    "describe_instance",
    "disk_findings",
    "env_failure",
    "env_findings",
    "env_name",
    "env_steps",
    "folder_tree",
    "hourly_price",
    "human_age",
    "human_money",
    "human_runtime",
    "human_size",
    "idle_shutdown_commands",
    "instance_findings",
    "instance_spec",
    "kernel_label",
    "kernels_lifecycle",
    "lifecycle_idle",
    "lost_envs",
    "new_env_call",
    "notebook_costs",
    "on_start_script",
    "output_tail",
    "package_list",
    "parse_app",
    "parse_conda_history",
    "parse_endpoint",
    "parse_gpus",
    "parse_loadavg",
    "parse_meminfo",
    "parse_metadata",
    "parse_notebook_instance",
    "parse_process",
    "parse_processing_job",
    "parse_python_version",
    "parse_pyvenv_cfg",
    "parse_training_job",
    "plan_findings",
    "running_findings",
    "shell_path",
    "smaller_type",
    "step_command",
    "stop_command",
    "studio_idle",
    "FileHit",
    "FileSearch",
    "FileText",
    "LineHit",
    "FILE_KINDS",
    "FileQuery",
    "MOST_HITS",
    "close_words",
    "file_kind",
    "hit_score",
    "is_environment",
    "is_secret_file",
    "is_skipped_folder",
    "match_file",
    "near_misses",
    "notebook_rows",
    "parse_file_query",
    "rank_hits",
    "text_rows",
    "wants_file",
]
