"""
Asks many questions at once and keeps every answer: plan() turns cases, wordings, repeats and models into Jobs, run_jobs()
runs them over processes (moto's fake AWS is one per process, so threads would share it), and ResultsFile saves after
each answer, so an evaluation that stops can be resumed.
"""

from __future__ import annotations

import json
import multiprocessing
import os
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from bank.case import EvalCase
from grading import CaseResult
from world import FAKE_AWS, ModelChoice, load_demo, pick_model, run_case

Key = tuple[str, str, str, int]


@dataclass(frozen=True)
class Job:
    """
    One question to ask one model once. `spec` is the model as --model names it, `label` as the report does.
    """

    case: EvalCase
    spec: str
    label: str
    wording: int = 0
    run: int = 1
    all_tools: bool = False

    @property
    def question(self) -> str:
        """
        The wording this job asks.
        """
        return self.case.wordings()[self.wording]

    @property
    def key(self) -> Key:
        """
        What tells this job's result from another's, in a results file.
        """
        return self.case.name, self.question, self.label, self.run


@dataclass(frozen=True)
class ModelSetup:
    """
    What a worker needs to make the models: their specs, a Bedrock model's profile and region, and prices given for
    models whose list price isn't known ({name: ($ per 1M input tokens, $ per 1M output tokens)}).
    """

    specs: tuple[str, ...]
    profile: str | None = None
    region: str | None = None
    prices: dict[str, tuple[float, float]] = field(default_factory=dict)

    def pick(self) -> dict[str, ModelChoice]:
        """
        Each spec's model, made with the environment's real credentials.
        """
        choices = {}
        for spec in self.specs:
            choices[spec] = pick_model(spec, profile=self.profile, region=self.region)
            if self.prices:
                choices[spec].settings["model_prices"] = self.prices
        return choices


def _spread(cases: list[EvalCase]) -> list[EvalCase]:
    """
    The cases with their areas taken in turn, so an evaluation stopped early has asked about every service.
    """
    seen: Counter[str] = Counter()
    places = []
    for case in cases:
        places.append(seen[case.area])
        seen[case.area] += 1
    return [case for _, case in sorted(zip(places, cases, strict=True), key=lambda placed: placed[0])]


def plan(cases: list[EvalCase], models: dict[str, str], *, repeat: int = 1, every_wording: bool = False,
         all_tools: bool = False) -> list[Job]:
    """
    Every question to ask, each case once with each model (`models`: spec -> label) before any is asked again.
    """
    jobs = []
    for run in range(1, repeat + 1):
        for case in _spread(cases):
            wordings = range(len(case.wordings())) if every_wording else range(1)
            jobs += [Job(case, spec, label, wording, run, all_tools)
                     for wording in wordings for spec, label in models.items()]
    return sorted(jobs, key=lambda job: (job.run, job.wording))


class _Worker:
    """
    What one process keeps between questions: its models and the demo data's module.
    """

    models: dict[str, ModelChoice] = {}
    demo: Any = None


def _start_worker(setup: ModelSetup) -> None:
    """
    Makes the models with the real credentials, then hides those credentials, so nothing but a Bedrock model's own
    client can reach AWS.
    """
    _Worker.models = setup.pick()
    os.environ.update(FAKE_AWS)
    os.environ.pop("AWS_PROFILE", None)
    _Worker.demo = load_demo()


def _run_job(job: Job) -> CaseResult:
    result = run_case(job.case, _Worker.models[job.spec], _Worker.demo, wording=job.wording, all_tools=job.all_tools)
    result.run = job.run
    return result


def _result_of(future: Future[CaseResult], job: Job) -> CaseResult:
    """
    The job's result, or, when the harness itself failed, a failed one that says so, so one crash doesn't end the rest.
    """
    crash = future.exception()
    if crash is None:
        return future.result()
    return CaseResult(job.case.name, job.case.kind, job.run, 0, len(job.case.must), area=job.case.area,
                      model=job.label, wording=job.wording, question=job.question,
                      error=f"{type(crash).__name__}: {crash}")


def _never() -> bool:
    return False


def run_jobs(jobs: list[Job], setup: ModelSetup, *, workers: int = 1,
             should_stop: Callable[[], bool] = _never) -> Iterator[CaseResult]:
    """
    Each job's result as it comes, `workers` questions at a time, a process each. Once should_stop() says so no new
    question is asked; the ones already asked still come back, since they're paid for.
    """
    waiting = iter(jobs)
    running: dict[Future[CaseResult], Job] = {}
    context = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(min(workers, max(len(jobs), 1)), mp_context=context, initializer=_start_worker,
                             initargs=(setup,)) as pool:
        while True:
            while len(running) < workers and not should_stop():
                job = next(waiting, None)
                if job is None:
                    break
                running[pool.submit(_run_job, job)] = job
            if not running:
                return
            finished, _ = wait(running, return_when=FIRST_COMPLETED)
            for future in finished:
                yield _result_of(future, running.pop(future))


def load_results(path: Path) -> tuple[dict[str, Any], list[CaseResult]]:
    """
    A results file the run command wrote: its header (model, when, commit) and its runs. A file from before results
    named their model gives each run its header's.
    """
    record = json.loads(path.read_text(encoding="utf-8"))
    results = [CaseResult(**result) for result in record.pop("results", [])]
    for result in results:
        result.model = result.model or record.get("model", "")
    return record, results


@dataclass
class ResultsFile:
    """
    An evaluation's results on disk, written whole after each answer (to a .part file, then renamed).
    """

    path: Path
    header: dict[str, Any]
    results: list[CaseResult] = field(default_factory=list)

    def resume(self) -> int:
        """
        Takes up the finished runs the file already holds, leaving out those that ended in an error so they're asked
        again. Returns how many it kept.
        """
        header, results = load_results(self.path)
        if bool(header.get("all_tools")) != bool(self.header["all_tools"]):
            raise ValueError(f"{self.path} was run {'with' if header.get('all_tools') else 'without'} --all-tools: "
                             "resume it the same way, or start another file")
        self.results = [result for result in results if not result.error]
        return len(self.results)

    def finished(self) -> set[Key]:
        """
        The keys of the jobs that needn't be asked again.
        """
        return {(r.case, r.question, r.model, r.run) for r in self.results}

    def add(self, result: CaseResult) -> None:
        """
        Keeps a result and saves the file.
        """
        self.results.append(result)
        self.save()

    def save(self) -> None:
        """
        Writes the header and every result.
        """
        self.path.parent.mkdir(parents=True, exist_ok=True)
        part = self.path.with_name(f"{self.path.name}.part")
        part.write_text(json.dumps({**self.header, "results": [asdict(r) for r in self.results]}, indent=1),
                        encoding="utf-8")
        part.replace(self.path)
