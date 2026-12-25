"""
Small helpers for reading Glue's names and settings: its versions as numbers, its schedules in words, which of a job's
arguments are Glue's own, and which look like a secret.
"""

from __future__ import annotations

import re

SPARK, STREAMING, PYTHON_SHELL, RAY = "glueetl", "gluestreaming", "pythonshell", "glueray"
KIND_WORDS = {SPARK: "Spark", STREAMING: "Spark streaming", PYTHON_SHELL: "Python shell", RAY: "Ray"}

SHOWN_ARGUMENTS = frozenset({
    "--additional-python-modules", "--auto-scale-within-microbatch", "--class", "--continuous-log-logGroup",
    "--continuous-log-logStreamPrefix", "--custom-logGroup-prefix", "--custom-logStream-prefix", "--datalake-formats",
    "--disable-proxy-v2", "--enable-auto-scaling", "--enable-continuous-cloudwatch-log",
    "--enable-continuous-log-filter", "--enable-glue-datacatalog", "--enable-job-insights",
    "--enable-lakeformation-fine-grained-access", "--enable-metrics", "--enable-observability-metrics",
    "--enable-rename-algorithm-v2", "--enable-s3-parquet-optimized-committer", "--enable-spark-ui",
    "--executor-cores", "--extra-files", "--extra-jars", "--extra-py-files", "--job-bookmark-from",
    "--job-bookmark-option", "--job-bookmark-to", "--job-language", "--library-set", "--python-virtual-env",
    "--scaling-profile", "--scriptLocation", "--spark-event-logs-path", "--TempDir",
    "--use-postgres-driver", "--user-jars-first", "--write-shuffle-files-to-s3", "--write-shuffle-spills-to-s3",
})
"""
Glue's own arguments whose values are settings, not data. Any other argument is shown by its name alone.
"""

_SECRET_RE = re.compile(r"(pass(word|wd)?|secret|token|api[-_]?key|private[-_]?key|credential)", re.IGNORECASE)
_REFERENCE_RE = re.compile(r"(arn|name|id|path|uri|region)$", re.IGNORECASE)
_CRON_RE = re.compile(r"^cron\((\S+) (\S+) (\S+) (\S+) (\S+) (\S+)\)$")
_HOUR_STEP_RE = re.compile(r"^(?:\*|0)/(\d+)$")
_ANY = ("*", "?")
_DAY_WORDS = {"MON-FRI": "on weekdays", "2-6": "on weekdays", "SUN": "every Sunday", "MON": "every Monday",
              "TUE": "every Tuesday", "WED": "every Wednesday", "THU": "every Thursday", "FRI": "every Friday",
              "SAT": "every Saturday", "1": "every Sunday", "2": "every Monday", "3": "every Tuesday",
              "4": "every Wednesday", "5": "every Thursday", "6": "every Friday", "7": "every Saturday"}


def version_number(version: str) -> float | None:
    """
    '5.1' -> 5.1; None for a version that isn't a number.
    """
    try:
        return float(version)
    except ValueError:
        return None


def looks_secret(name: str) -> bool:
    """
    Whether an argument is named like a password or key, and not like the name of a secret kept elsewhere.
    """
    return bool(_SECRET_RE.search(name)) and not _REFERENCE_RE.search(name)


def _clock(hour: str, minute: str) -> str:
    return f"{int(hour):02d}:{int(minute):02d} UTC"


def schedule_words(schedule: str) -> str:
    """
    'cron(15 2 * * ? *)' -> 'every day at 02:15 UTC' (Glue's schedules are in UTC); one it can't say in words comes back
    as it is.
    """
    match = _CRON_RE.match(schedule.strip())
    if not match:
        return schedule
    minute, hour, day, month, weekday, _ = match.groups()
    if not minute.isdigit() or month not in _ANY:
        return schedule
    is_daily = day in _ANY and weekday in _ANY
    step = _HOUR_STEP_RE.match(hour)
    if is_daily and hour == "*":
        return "every hour"
    if is_daily and step:
        return f"every {step.group(1)} hours"
    if not hour.isdigit():
        return schedule
    if is_daily:
        return f"every day at {_clock(hour, minute)}"
    if day in _ANY and weekday.upper() in _DAY_WORDS:
        return f"{_DAY_WORDS[weekday.upper()]} at {_clock(hour, minute)}"
    if day.isdigit() and weekday in _ANY:
        return f"on day {int(day)} of each month at {_clock(hour, minute)}"
    return schedule
