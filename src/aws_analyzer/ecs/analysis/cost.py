"""
What a service's tasks cost a month on Fargate, pure: the vCPUs, memory and extra storage each asks for, times the tasks
it means to keep, at an hour's price. Tasks on EC2 have no price of their own. `smaller_size` finds the smallest Fargate
size that would still have held the busiest hour read, with room to spare.
"""

from __future__ import annotations

from dataclasses import dataclass

from ..._kit.fmt import HOURS_PER_MONTH, _plural
from ..helpers import memory_words, size_words, vcpu_words
from ..models import ServiceFacts, TaskDefinition
from ..prices import CPU_UNITS, FARGATE_SIZES, FREE_STORAGE_GB, MB_PER_GB

_ROOM_TO_SPARE = 1.4
_PERCENT = 100
FEWEST_HOURS = 24


@dataclass
class CostPart:
    """
    One part of the bill a month in USD, and how it was worked out.
    """

    label: str
    monthly: float
    basis: str


@dataclass
class SmallerSize:
    """
    A smaller Fargate size that would have done, and what it saves a month.
    """

    cpu: int
    memory: int
    saves: float

    @property
    def words(self) -> str:
        return size_words(self.cpu, self.memory)


def _task_hour(cpu: int, memory: int, arch: str, prices: dict[str, float]) -> tuple[float, float]:
    arm = "arm_" if arch == "ARM64" else ""
    return cpu / CPU_UNITS * prices[f"{arm}vcpu_hour"], memory / MB_PER_GB * prices[f"{arm}gb_hour"]


def _is_priced(facts: ServiceFacts) -> bool:
    definition = facts.definition
    if definition is None or not facts.service.is_fargate:
        return False
    return bool(definition.cpu and definition.memory) and not definition.system.startswith("WINDOWS")


def service_cost(facts: ServiceFacts, prices: dict[str, float]) -> list[CostPart]:
    """
    The bill by part, largest first; [] when there's no price for it (EC2, Windows, a size that isn't known).
    """
    definition, tasks = facts.definition, facts.service.desired
    if not _is_priced(facts) or not tasks:
        return []
    cpu, memory = _task_hour(definition.cpu, definition.memory, definition.arch, prices)
    extra = max(definition.storage_gb - FREE_STORAGE_GB, 0)
    counted = f"{_plural(tasks, 'task')} x"
    parts = [CostPart("vCPU", cpu * tasks * HOURS_PER_MONTH, f"{counted} {vcpu_words(definition.cpu)}, all month"),
             CostPart("Memory", memory * tasks * HOURS_PER_MONTH, f"{counted} {memory_words(definition.memory)}, "
                                                                  "all month")]
    if extra:
        parts.append(CostPart("Extra storage", extra * prices["storage_gb_hour"] * tasks * HOURS_PER_MONTH,
                              f"{counted} {extra} GB past the {FREE_STORAGE_GB} GB that's free"))
    return sorted(parts, key=lambda part: -part.monthly)


def monthly_cost(facts: ServiceFacts, prices: dict[str, float]) -> float | None:
    """
    What the service costs a month; 0.0 when it's meant to run nothing, None when there's no price for it.
    """
    if not facts.service.desired:
        return 0.0
    return sum(part.monthly for part in service_cost(facts, prices)) if _is_priced(facts) else None


def peak(facts: ServiceFacts, name: str) -> float | None:
    """
    The highest 'cpu_most' or 'memory_most' of any hour read, in percent, None with none.
    """
    values = [value for value in (getattr(point, name) for point in facts.usage) if value is not None]
    return max(values, default=None)


def _sizes_that_hold(definition: TaskDefinition, cpu_peak: float, memory_peak: float) -> list[tuple[int, int]]:
    cpu_needed = definition.cpu * cpu_peak / _PERCENT * _ROOM_TO_SPARE
    memory_needed = definition.memory * memory_peak / _PERCENT * _ROOM_TO_SPARE
    return [(cpu, memory) for cpu, choices in FARGATE_SIZES.items() for memory in choices
            if cpu >= cpu_needed and memory >= memory_needed and cpu <= definition.cpu and memory <= definition.memory]


def smaller_size(facts: ServiceFacts, prices: dict[str, float]) -> SmallerSize | None:
    """
    The cheapest smaller size that holds the busiest hour read with 40% to spare; None when the size is right, there
    isn't a day of numbers, or the service has no price.
    """
    cpu_peak, memory_peak = peak(facts, "cpu_most"), peak(facts, "memory_most")
    if not _is_priced(facts) or cpu_peak is None or memory_peak is None or len(facts.usage) < FEWEST_HOURS:
        return None
    definition, tasks = facts.definition, facts.service.desired

    def monthly(size: tuple[int, int]) -> float:
        return sum(_task_hour(size[0], size[1], definition.arch, prices)) * tasks * HOURS_PER_MONTH

    now = (definition.cpu, definition.memory)
    cheapest = min(_sizes_that_hold(definition, cpu_peak, memory_peak), key=monthly, default=now)
    if cheapest == now or not tasks:
        return None
    return SmallerSize(cheapest[0], cheapest[1], monthly(now) - monthly(cheapest))
