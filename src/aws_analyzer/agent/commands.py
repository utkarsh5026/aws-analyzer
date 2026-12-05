"""
Commands: ready-made questions for the agent, typed as /name, the way a chat tool's slash commands work.
`ask("/why-failing orders-etl")` is "why is orders-etl failing", asked the way an expert would ask it: which tools to
start with, what to compare, which runbook to follow, and what the answer must hold. Each one only reads (the agent's
guard refuses any write anyway): where a fix changes something, the answer gives the setting or the AWS CLI command
for you to run.

The commands come from what people most need to know about each service: is it healthy and what needs attention
first, what it is and what it's wired to, what it costs and how to pay less, whether it's exposed, and what changed or
looks unusual. Those five are shared: one name for every service, each worded for the service it's run on (its
`## On <service>` sections), or across every service the agent reads when it's run on none. The rest are a service's own
(`/why-failing` and `/slow` for Lambda, `/where-space-goes` for S3, `/why-wrong-answer` for a knowledge base, ...).

A command may take a target, the thing it's about (a function, a bucket, a knowledge base, ...): the first word after
its name, `/slow orders-etl`, else the one the page passes (`target=`, what you have open). The words after the
target are told to the model as what to look at more closely: `/why-failing orders-etl since yesterday's deploy`.
`-- words` gives only those words, keeping the page's target. Everything here is pure: COMMANDS is the catalog,
`offered_commands` what an agent with given toolkits offers, `parse_command` reads typed text and `expand_command`
turns it into the message the model is sent.

Every command is a markdown file, the built-in ones in `built_in_commands/` (COMMANDS: `global/` for the shared
ones, a folder per service for its own) and yours wherever commands= says: command_files.py reads them into AgentCommands. Yours are passed to these functions as `added`, where
one with a built-in one's name takes its place. A new built-in command is a new file in one of those folders.
"""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field
from typing import Iterable

from .._kit.errors import _Hint
from .command_files import BUILT_IN_COMMANDS, AgentCommand
from .command_files import SERVICE_WORDS as SERVICE_WORDS
from .command_files import TARGET_KINDS as TARGET_KINDS

COMMAND_MARK = "/"
EXTRA_MARK = "--"
_NAME = re.compile(r"^[a-z][a-z0-9-]*$")
_CLOSE_NAMES = 3
_CLOSE_ENOUGH = 0.5

READ_ONLY_RULE = ("This is a read-only review: only read. Where a fix changes a resource, don't do it: give the "
                  "setting to change or the exact AWS CLI command for the user to run, and say what it changes.")
ANSWER_RULE = ("Answer first in one or two sentences, then the evidence (counts, times, names, each cited), then what "
               "to do next, most important first. Say plainly what you couldn't read or what was cut short.")


@dataclass(frozen=True)
class CommandAsked:
    """
    A command as typed and what it becomes: the `command`, the `service` it ran on (a toolkit's name; '' for every
    service), its `target` and `extra` words, the `label` the conversation shows (`/slow orders-etl`) and the
    `prompt` the model is sent.
    """

    command: AgentCommand
    service: str
    target: str
    extra: str
    label: str
    prompt: str = field(repr=False)


COMMANDS: tuple[AgentCommand, ...] = BUILT_IN_COMMANDS
ARGUMENTS_WORD = "$ARGUMENTS"


def _listed_place(command: AgentCommand) -> tuple[int, str]:
    """
    Where an added command is listed among the others added: by its order:, then its name.
    """
    return command.order, command.name


def with_added(added: Iterable[AgentCommand] = ()) -> list[AgentCommand]:
    """
    The built-in commands with the ones added (from files): one of the same name takes the built-in one's place,
    the others follow by their order: and name.
    """
    yours = {command.name: command for command in added}
    merged = [yours.pop(command.name, command) for command in COMMANDS]
    return [*merged, *sorted(yours.values(), key=_listed_place)]


def find_command(name: str, added: Iterable[AgentCommand] = ()) -> AgentCommand | None:
    """
    The command called `name` (with or without its /), or None; `added` are commands from files.
    """
    wanted = name.strip().lstrip(COMMAND_MARK).lower()
    return next((command for command in with_added(added) if command.name == wanted), None)


def _shared_services(command: AgentCommand, toolkits: Iterable[str]) -> list[str]:
    """
    The services among `toolkits` a shared command works on, in TARGET_KINDS' order: none when the agent lacks a
    toolkit it needs besides (its `toolkits`, /unusual's cloudwatch).
    """
    names = set(toolkits)
    if not set(command.toolkits) <= names:
        return []
    return [service for service in TARGET_KINDS if service in names and service in command.services]


def is_offered(command: AgentCommand, toolkits: Iterable[str], service: str = "") -> bool:
    """
    Whether an agent with these toolkits can run the command, on `service` when one is given (a toolkit's name).
    """
    names = set(toolkits)
    if command.is_shared:
        services = _shared_services(command, names)
        return service in services if service else bool(services)
    if command.is_general:
        return True
    if service and command.toolkits[0] != service:
        return False
    return set(command.toolkits) <= names


def offered_commands(toolkits: Iterable[str], service: str = "",
                     added: Iterable[AgentCommand] = ()) -> list[AgentCommand]:
    """
    The commands an agent with these toolkits can run, on `service` when one is given: the shared ones first, then
    the services' own, then the ones `added` from files that replace none.
    """
    names = list(toolkits)
    return [command for command in with_added(added) if is_offered(command, names, service)]


def _home(command: AgentCommand) -> str:
    """
    The service a service's own command runs on (its first toolkit), '' for a shared or general one.
    """
    return command.toolkits[0] if command.toolkits and not command.is_shared else ""


def usage(command: AgentCommand, service: str = "") -> str:
    """
    How the command is typed: '/slow [function]', '/explain-code function', '/running-now'.
    """
    kind = command.kind or TARGET_KINDS.get(service or _home(command), "name")
    if command.needs_target:
        return f"/{command.name} {kind}"
    if command.target:
        return f"/{command.name} [{kind}]"
    return f"/{command.name}"


def _close_names(name: str, offered: list[AgentCommand]) -> str:
    names = [command.name for command in offered]
    close = difflib.get_close_matches(name, names, n=_CLOSE_NAMES, cutoff=_CLOSE_ENOUGH)
    return ", ".join(f"/{each}" for each in (close or names))


def parse_command(text: str) -> tuple[str, str] | None:
    """
    Typed text as a command: '/slow orders-etl after 2pm' -> ('slow', 'orders-etl after 2pm'); the words are split
    into target and extra by `expand_command`, which knows whether the command takes a target. None when the text
    isn't a command (doesn't start with a / and a name).
    """
    stripped = text.strip()
    if not stripped.startswith(COMMAND_MARK):
        return None
    name, _, rest = stripped[len(COMMAND_MARK):].partition(" ")
    if not _NAME.match(name.lower()):
        return None
    return name.lower(), rest.strip()


def _split_words(command: AgentCommand, words: str, target: str) -> tuple[str, str]:
    """
    The target and the extra words a command's typed words give: the first word is the target when the command
    takes one, unless the words start with `--`, which keeps the target given (the page's) and makes them all extra.
    """
    if words.startswith(EXTRA_MARK):
        return target, words[len(EXTRA_MARK):].strip()
    if not command.target or not words:
        return target, words
    first, _, rest = words.partition(" ")
    rest = rest.strip()
    return first, rest[len(EXTRA_MARK):].strip() if rest.startswith(EXTRA_MARK) else rest


def _service_of(command: AgentCommand, service: str, toolkits: list[str]) -> str:
    """
    The service a command runs on: a service command's own, else the one asked for.
    """
    if _home(command):
        return _home(command)
    if command.is_general:
        return service
    if service and service not in _shared_services(command, toolkits):
        words = SERVICE_WORDS.get(service, service)
        raise _Hint(f"/{command.name} can't run on {words} with this agent's tools.")
    return service


def _focus_lines(command: AgentCommand, services: list[str]) -> list[str]:
    """
    What a shared command looks at on each service: one sentence for one service, a line per service for several.
    """
    focus = {each: command.focus_on(each) for each in services if command.focus_on(each)}
    if len(focus) == 1:
        return list(focus.values())
    return [f"- {SERVICE_WORDS[each]}: {said}" for each, said in focus.items()]


def _typed_label(command: AgentCommand, target: str, extra: str) -> str:
    """
    How the conversation shows a command run, typed so it would run the same again: '/slow orders-etl',
    '/health orders-etl -- look at prod', '/running-now idle ones'.
    """
    parts = [f"{COMMAND_MARK}{command.name}"]
    if target:
        parts.append(target)
    if extra:
        parts.append(f"{EXTRA_MARK} {extra}" if command.target else extra)
    return " ".join(parts)


def _filled_body(command: AgentCommand, *, target: str, typed: str, kind: str, service: str) -> str:
    """
    A command's request with its words filled in: $TARGET the target (or 'every table' without one), $ARGUMENTS
    every word typed after the name, $KIND what a target is, $SERVICE the service in words.
    """
    shown_target = f"`{target}`" if target else f"every {kind}"
    filled = command.request(has_target=bool(target)).replace(ARGUMENTS_WORD, typed).replace("$TARGET", shown_target)
    return filled.replace("$KIND", kind).replace("$SERVICE", service)


def _request(command: AgentCommand, service: str, target: str, toolkits: list[str], *, typed: str = "") -> list[str]:
    """
    What the command asks (`typed` being the words after its name), its focus per service (a shared command), and
    the runbook to follow.
    """
    kind = command.kind or TARGET_KINDS.get(service, "resource")
    words = SERVICE_WORDS.get(service, "AWS resources (every service you have tools for)")
    lines = [_filled_body(command, target=target, typed=typed, kind=kind, service=words)]
    if command.is_shared:
        services = [service] if service else _shared_services(command, toolkits)
        lines.extend(_focus_lines(command, services))
    if command.runbook and "runbooks" in toolkits:
        lines.append(f"Read the runbook '{command.runbook}' first (read_runbook) and follow it.")
    return lines


def expand_command(text: str, toolkits: Iterable[str], *, service: str = "", target: str = "",
                   added: Iterable[AgentCommand] = ()) -> CommandAsked | None:
    """
    Typed text as the request the model is sent, when it's a command (None when it isn't): its request with the
    target filled in, its focus for the service, the runbook to follow, the user's extra words, and the rules every
    command keeps (read-only; the answer first). `service` is the toolkit the page is about ('lambda'), `target` the
    thing it has open; a target typed after the name wins; `added` are the commands from files. _Hint for a command the agent doesn't have, or one that
    needs a target and got none, saying what to type.
    """
    parsed = parse_command(text)
    if parsed is None:
        return None
    name, words = parsed
    names = list(toolkits)
    offered = offered_commands(names, added=added)
    command = next((each for each in offered if each.name == name), None)
    if command is None:
        raise _Hint(f"There's no command /{name} for this agent. Try {_close_names(name, offered)}.")
    on = _service_of(command, service, names)
    picked_target, extra = _split_words(command, words, target.strip())
    if command.needs_target and not picked_target:
        kind = command.kind or TARGET_KINDS.get(on, "resource")
        raise _Hint(f"/{command.name} is about one {kind}: type {usage(command, on)}, or run it from that {kind}'s "
                    "page.")
    if not command.target:
        picked_target = ""
    label = _typed_label(command, picked_target, extra)
    lines = [f"Command: {label}", *_request(command, on, picked_target, names,
                                                       typed=words.removeprefix(EXTRA_MARK).strip())]
    if extra and ARGUMENTS_WORD not in command.request(has_target=bool(picked_target)):
        lines.append(f"Look closely at this too: {extra}")
    lines.extend([READ_ONLY_RULE, ANSWER_RULE])
    return CommandAsked(command=command, service=on, target=picked_target, extra=extra, label=label,
                        prompt="\n".join(lines))
