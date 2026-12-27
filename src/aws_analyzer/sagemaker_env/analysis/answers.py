"""
Answers to what someone asks next on SageMaker's tabs, pure: what to delete when the disk fills, what stopping a
forgotten thing leaves behind, what a failed training job lost, and whether an endpoint can go. A sentence that answers
the question, then the facts it rests on. A tab with nothing wrong has none.
"""

from __future__ import annotations

from collections import Counter
from datetime import date

from ..._kit.answers import SERIOUS, QuickAnswer
from ..._kit.days import over_days
from ..._kit.fmt import human_money, human_size
from ..models import DiskReport, TrainingJob
from .billing_story import BilledThing, BillingStory
from .common import _full
from .disk_story import WORTH_CLEARING, DiskStory
from .endpoint_story import EndpointLine, EndpointStory
from .training_story import JobLine, JobStory, _did_not_finish

CLEARING = "What can I delete safely?"
FILLING = "What happens when it fills?"
STOPPING = "Is it safe to stop them?"
DELETING = "Can I delete the idle ones?"
FIRST = "What do I do first?"
LOSING = "Did I lose the work?"
_SHOWN = 3
_A_CENT = 0.01


def clearing_answer(report: DiskReport, story: DiskStory) -> QuickAnswer | None:
    """
    What can go from the disk without losing anything, largest first, then the old files worth moving to S3.
    """
    items = sorted((item for item in report.clearable if item.size), key=lambda item: -item.size)
    if story.clearable < WORTH_CLEARING:
        return None
    points = [f"{item.what}, {human_size(item.size)}: {item.why}{f' To clear it: {item.command}' if item.command else ''}"
              for item in items[:_SHOWN]]
    if story.stale:
        points.append(f"Not safe to just delete, but worth moving to S3: {human_size(story.stale_size)} in large files "
                      "nobody changed lately.")
    return QuickAnswer(CLEARING, f"{human_size(story.clearable)} that's only caches and trash.", points, "ok")


def filling_answer(report: DiskReport, story: DiskStory) -> QuickAnswer | None:
    """
    What a full disk does to a notebook, for one that nearly is.
    """
    volume = report.volume
    if volume is None or volume.elastic or not _full(volume.share):
        return None
    points = ["The notebook keeps running in memory, so it looks fine until you close it. What you changed since the "
              "last save is then gone.", f"{human_size(volume.free)} is left. pip and conda fail first, since they "
                                         "unpack before they install."]
    if story.bigger:
        points.append(f"A disk of {story.bigger.size_gb} GB costs {human_money(story.bigger.extra_month)} more a month, "
                      "and it can't be made smaller again.")
    return QuickAnswer(FILLING, "Saving fails, and Jupyter doesn't always make that plain.", points, "warn")


def disk_answers(report: DiskReport, story: DiskStory) -> list[QuickAnswer | None]:
    """
    What Nim can say on the Disk tab.
    """
    return [clearing_answer(report, story), filling_answer(report, story)]


def _left_behind(thing: BilledThing) -> str:
    command = f" {thing.stop}" if thing.stop else ""
    return f"{thing.title}: {thing.after or 'nothing of it is kept by SageMaker.'}{command}"


def stopping_answer(story: BillingStory) -> QuickAnswer | None:
    """
    What stays once the things nobody seems to use are stopped, and what doesn't: a notebook's memory.
    """
    forgotten = [thing for thing in story.running if thing.is_forgotten and not thing.is_this]
    if not forgotten:
        return None
    points = [_left_behind(thing) for thing in forgotten[:_SHOWN]]
    if any(thing.kind != "endpoint" for thing in forgotten):
        points.append("What a notebook holds in memory goes: its variables, and a cell that's still running. Ask whoever "
                      "owns it first, since AWS can't see whether one is.")
    return QuickAnswer(STOPPING, "Yes for what's saved, no for what's only in memory."
                       if any(thing.kind != "endpoint" for thing in forgotten) else
                       "Yes, if nobody is about to call it: it can be made again.", points, "ok")


def _checkpoint_answer(job: TrainingJob, story: JobStory) -> QuickAnswer:
    if story.line.never_started:
        return QuickAnswer(LOSING, "No: it never started, so there was nothing to lose.",
                           ["Nothing was billed either."], "ok")
    cost = f"The run cost about {human_money(story.line.cost)}." if (story.line.cost or 0) >= _A_CENT else ""
    if job.checkpoints:
        return QuickAnswer(LOSING, "Not what it had saved: it wrote checkpoints.",
                           [f"They're in {job.checkpoints}. A new job with the same checkpoint_s3_uri finds them, if the "
                            "script loads the newest one when it starts.", *filter(None, [cost])], "ok")
    return QuickAnswer(LOSING, "Yes: it kept no checkpoints, so the next run starts from the beginning.",
                       [*filter(None, [cost]), "Set checkpoint_s3_uri in the estimator and save to /opt/ml/checkpoints: "
                                               "SageMaker copies what's there to S3 while it trains."], "warn")


def job_answers(job: TrainingJob, story: JobStory) -> list[QuickAnswer | None]:
    """
    What Nim can say about a training job that didn't finish.
    """
    if not _did_not_finish(job):
        return []
    first = None
    if story.steps:
        link = "Then" if story.steps_note == "in this order" else "Or"
        others = [f"{link} {step[:1].lower()}{step[1:]}." for step in
                  (step.removeprefix("Or ") for step in story.steps[1:])]
        first = QuickAnswer(FIRST, f"{story.steps[0]}.", others, "bad")
    return [first, _checkpoint_answer(job, story)]


def training_answer(lines: list[JobLine]) -> QuickAnswer | None:
    """
    Which failure to fix first among a window's jobs: the kind that stopped the most of them.
    """
    failed = [line for line in lines if line.status == "Failed"]
    kinds = Counter(line.kind for line in failed if line.kind and line.advice)
    if not kinds:
        return None
    costs = {kind: sum(line.cost or 0 for line in failed if line.kind == kind) for kind in kinds}
    kind = max(kinds, key=lambda name: (kinds[name], costs[name]))
    count = kinds[kind]
    mine = [line for line in failed if line.kind == kind]
    points = [f"{kind} stopped {count} of the {len(failed)} that failed: {', '.join(line.name for line in mine[:_SHOWN])}."]
    cost = sum(line.cost or 0 for line in failed)
    if cost:
        points.append(f"The failed jobs cost about {human_money(cost)}, so try the fix on a small part of the data first.")
    points.append("Each job's page has the lines of its log where it broke.")
    return QuickAnswer(FIRST, f"{mine[0].advice}.", points, "bad")


def _deleting_answer(idle: list[EndpointLine], days: int) -> QuickAnswer:
    points = []
    for line in idle[:_SHOWN]:
        back = f" To bring it back: {line.bring_back}" if line.bring_back else ""
        points.append(f"{line.name}: {line.delete}.{back}" if back else f"{line.name}: {line.delete}")
    points.append(f"I only see the last {days} days. Something that calls it once a quarter would fail, so ask before "
                  "you delete it.")
    return QuickAnswer(DELETING, "Yes: the model and its configuration stay, so it can be made again in minutes.", points,
                       "ok")


def endpoint_answers(story: EndpointStory, days: int, until: date | None = None) -> list[QuickAnswer | None]:
    """
    What Nim can say on the Endpoints tab: whether failing requests are serious, and whether idle endpoints can go.
    """
    idle = [line for line in story.endpoints if line.can_go]
    failing = [line for line in story.endpoints if line.tone == "bad"]
    found: list[QuickAnswer | None] = []
    if failing:
        worst = max(failing, key=lambda line: line.failed_share)
        found.append(QuickAnswer(
            SERIOUS, f"Yes, for {worst.failed_share:.1%} of the requests to {worst.name}: each got an error, not an answer.",
            [f"{worst.failed or 0:,.0f} of {worst.requests or 0:,.0f} in {over_days(days, until)}. A 5xx is the "
             "container's own fault, not the caller's.",
             "SageMaker doesn't try a request again by itself. Whether it was answered in the end depends on the "
             "caller."], "bad"))
    if idle:
        found.append(_deleting_answer(idle, days))
    return found
