"""
Commands written in markdown: the agent's /name commands, one .md file each, the way a coding agent's slash commands
are written (`.claude/commands/<name>.md`). The built-in ones are files too, in BUILT_IN (`built_in_commands/` beside
this module: `global/` for the ones every service has, and a folder per service, `lambda/`, `s3/`, ... for its own),
and yours are read the same way, in a folder of their own or in folders like those. A command in a folder named for a
service is that service's unless its front matter says otherwise. The file's name is the command's name (`hot-keys.md` is /hot-keys),
its front matter says what it's for, and its body is the request the model is sent:

    ---
    description: Partition keys that take most of a table's traffic, and what to change.
    toolkits: dynamodb
    target: required
    argument-hint: table
    ---
    Find the hot partition keys of the table $TARGET with table_shape and table_details ...

Front matter keys, all but description optional: `description` (what you get, one line), `title` (else the name in
words), `toolkits` (the toolkits it needs, 'dynamodb' or 's3 lambda': an agent without them doesn't offer it; none
for any agent), `target` ('required', 'optional' or 'none': whether the first word typed after the name is the thing
it's about; else 'optional' when the body says $TARGET, 'none' when it doesn't), `argument-hint` (what a target is,
'table', for how it's typed: /hot-keys table), `runbook` (one to read first) and `services` (a command one name runs on
several services, worded for each: 'lambda s3'; `toolkits` then names only what it needs besides). In the body,
$TARGET is the target (or "every table" when none was typed), $ARGUMENTS every word typed after the name, $KIND what a
target is and $SERVICE the service in words. The command keeps the rules every command keeps: it only reads, and
answers first.

The body may be split by `##` headings this module reads (any other heading is part of the request): `## With a
target` is the request when a target was typed and `## Without one` when none was, text above them coming first in
both; `## On lambda` (one per service in `services`) says what to look at on that service, sent with the request on
that service, or every one's when it runs on none.

The files come from COMMANDS_FOLDER in aws-analyzer's cache folder (AWS_ANALYZER_COMMANDS's path, which 'off' turns
off), or the folders or files commands= gives. A command of yours with a built-in one's name replaces it, and a later
folder's replaces an earlier one's. They're read each time the agent is asked, so an edited file counts at once. A
file that can't be read is a CommandProblem saying what to fix, never an exception. Everything here is pure but for
the reads of the files (load_commands).
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable

from .runbooks import MAX_DESCRIPTION_CHARACTERS, MAX_NAME_CHARACTERS, parse_front_matter

BUILT_IN = Path(__file__).parent / "built_in_commands"
BUILT_IN_SOURCE = "built-in"
UNORDERED = 1000
COMMANDS_FOLDER = Path("~/.cache/aws-analyzer/agent/commands")
COMMANDS_ENV = "AWS_ANALYZER_COMMANDS"
COMMAND_SUFFIX = ".md"
MAX_COMMAND_BYTES = 64 * 1024
TARGET_WORD = "$TARGET"
TARGET_CHOICES = {"required": "required", "optional": "optional", "none": "", "": ""}
_OFF_WORDS = frozenset({"off", "0", "false", "no", "none"})
_NOT_COMMANDS = frozenset({"readme.md"})
GLOBAL_FOLDER = "global"
_LIST_SEPARATORS = re.compile(r"[\s,]+")
_SECTION_HEADING = re.compile(r"^##\s+(.+?)\s*$")
ONE_HEADING = "with a target"
ALL_HEADING = "without one"
ON_HEADING = "on "

TARGET_KINDS: dict[str, str] = {
    "lambda": "function",
    "s3": "bucket",
    "bedrock_kb": "knowledge base",
    "stepfunctions": "state machine",
    "apigateway": "API",
    "sagemaker": "job or endpoint",
    "dynamodb": "table",
    "opensearch": "index",
    "messaging": "queue, topic or rule",
    "vpc": "VPC",
}
SERVICE_WORDS: dict[str, str] = {
    "lambda": "Lambda functions",
    "s3": "S3 buckets",
    "bedrock_kb": "Bedrock knowledge bases",
    "stepfunctions": "Step Functions state machines",
    "apigateway": "API Gateway APIs",
    "sagemaker": "SageMaker (the notebook, training jobs, endpoints and pipelines)",
    "dynamodb": "DynamoDB tables",
    "opensearch": "OpenSearch vector indexes",
    "messaging": "SQS queues, SNS topics and EventBridge rules",
    "vpc": "VPCs, their subnets, routes and security groups",
}


@dataclass(frozen=True)
class AgentCommand:
    """
    One command: its `name` (typed as /name), `title` and `about` (what you get, one line), the toolkits it needs
    (`toolkits`), whether it's about one thing (`target`: '' takes none; 'optional' or 'required', the kind named by
    the service's TARGET_KINDS, or `kind`, its argument-hint), the runbook it follows, and its request: `body` (the
    text above any section), `body_one` (## With a target) and `body_all` (## Without one). A command one name runs
    on several services has them in `services`, with what to look at on each in `focus` (## On <service>). `source`
    is where it came from (BUILT_IN_SOURCE for the built-in ones) and `path` its file. `order` places it among its
    group's commands in the list (front matter's order:, smallest first; UNORDERED after the rest, by name).
    """

    name: str
    title: str
    about: str
    toolkits: tuple[str, ...] = ()
    target: str = ""
    runbook: str = ""
    body: str = field(default="", repr=False)
    body_one: str = field(default="", repr=False)
    body_all: str = field(default="", repr=False)
    services: tuple[str, ...] = ()
    focus: tuple[tuple[str, str], ...] = field(default=(), repr=False)
    source: str = ""
    path: str = ""
    kind: str = ""
    order: int = UNORDERED

    @property
    def is_shared(self) -> bool:
        """
        Whether one name runs on several services (/health), worded for each.
        """
        return bool(self.services)

    @property
    def is_general(self) -> bool:
        """
        Whether it needs no service at all (a recap of the conversation), which every agent offers everywhere.
        """
        return not self.toolkits and not self.services

    @property
    def is_built_in(self) -> bool:
        return self.source == BUILT_IN_SOURCE

    @property
    def needs_target(self) -> bool:
        return self.target == "required"

    def focus_on(self, service: str) -> str:
        """
        What the command looks at on `service` (its ## On section), '' when it says nothing.
        """
        return dict(self.focus).get(service, "")

    def request(self, *, has_target: bool) -> str:
        """
        The request before its words are filled in: the text above the sections, then the section for a target or
        for none (the other one when it has only one).
        """
        chosen = self.body_one if has_target and self.body_one else self.body_all or self.body_one
        return "\n\n".join(part for part in (self.body, chosen) if part)


@dataclass(frozen=True)
class CommandSource:
    """
    Where commands are read from: `path`, a folder of .md files or one .md file, and `label`, how reports name it.
    `default` is the cache folder, which isn't a problem when it isn't there.
    """

    label: str
    path: Path
    default: bool = False


@dataclass(frozen=True)
class CommandProblem:
    """
    Why a command file, or a folder of them, couldn't be read: where (`path`) and what to fix (`message`).
    """

    path: str
    message: str


@dataclass
class CommandShelf:
    """
    What load_commands() found: the `commands` in the order they were read (a later one replacing an earlier one of
    the same name), the `sources` read, and the `problems`.
    """

    commands: list[AgentCommand] = field(default_factory=list)
    sources: list[CommandSource] = field(default_factory=list)
    problems: list[CommandProblem] = field(default_factory=list)

    def add(self, command: AgentCommand) -> None:
        self.commands = [each for each in self.commands if each.name != command.name]
        self.commands.append(command)


def command_sources(commands: Any) -> list[CommandSource]:
    """
    The places commands= means: True for COMMANDS_FOLDER (or AWS_ANALYZER_COMMANDS's path; 'off' for none), False or
    None for none, or a folder or .md file (or a list of them). '~' is the home folder.
    """
    if commands is False or commands is None:
        return []
    if commands is True:
        chosen = os.environ.get(COMMANDS_ENV, "").strip()
        if chosen.lower() in _OFF_WORDS:
            return []
        path = Path(chosen or COMMANDS_FOLDER).expanduser()
        return [CommandSource(path.name or str(path), path, default=not chosen)]
    given = [commands] if isinstance(commands, (str, os.PathLike)) else list(commands)
    return [CommandSource(Path(each).expanduser().name or str(each), Path(each).expanduser()) for each in given]


def _words_of(value: Any) -> tuple[str, ...]:
    """
    A list in front matter ('s3 lambda', 's3, lambda' or [s3, lambda]) as lowercase words.
    """
    items = value if isinstance(value, list) else _LIST_SEPARATORS.split(str(value or ""))
    return tuple(item.strip().lower() for item in items if item.strip())


def _target_of(meta: dict[str, Any], body: str) -> str:
    """
    Whether the command takes a target: front matter's target: ('required', 'optional', 'none'), else 'optional'
    when the body says $TARGET or has a ## With a target section. ValueError for another value.
    """
    if "target" not in meta:
        takes_one = TARGET_WORD in body or bool(split_sections(body).one)
        return "optional" if takes_one else ""
    said = str(meta.get("target") or "").strip().lower()
    if said not in TARGET_CHOICES:
        raise ValueError(f"its target: is {said!r}: write required, optional or none")
    return TARGET_CHOICES[said]


@dataclass
class _Sections:
    """
    A command body cut at the headings this module reads.
    """

    lead: list[str] = field(default_factory=list)
    one: list[str] = field(default_factory=list)
    all: list[str] = field(default_factory=list)
    focus: dict[str, list[str]] = field(default_factory=dict)


def _section_lines(sections: _Sections, heading: str) -> list[str] | None:
    """
    The list a `## heading` line starts, or None when it isn't one of the sections this module reads.
    """
    said = heading.lower()
    if said == ONE_HEADING:
        return sections.one
    if said == ALL_HEADING:
        return sections.all
    if said.startswith(ON_HEADING):
        return sections.focus.setdefault(said[len(ON_HEADING):].strip(), [])
    return None


def split_sections(body: str) -> _Sections:
    """
    A command's body cut at its ## With a target, ## Without one and ## On <service> headings.
    """
    sections = _Sections()
    current = sections.lead
    for line in body.splitlines():
        heading = _SECTION_HEADING.match(line)
        started = _section_lines(sections, heading.group(1)) if heading else None
        if started is None:
            current.append(line)
        else:
            current = started
    return sections


def _section_text(lines: list[str]) -> str:
    return "\n".join(lines).strip()


def _services_of(meta: dict[str, Any], sections: _Sections) -> tuple[str, ...]:
    """
    The services a command runs on: front matter's services:, else its ## On sections'. ValueError for a name that
    isn't one.
    """
    services = _words_of(meta.get("services")) or tuple(sections.focus)
    unknown = [each for each in (*services, *sections.focus) if each not in TARGET_KINDS]
    if unknown:
        raise ValueError(f"{unknown[0]!r} isn't a service it can run on: use {', '.join(TARGET_KINDS)}")
    return services


def check_command_name(name: str) -> str | None:
    """
    What's wrong with a command's name (its file's name without .md), or None when it's fine.
    """
    is_named_well = name[:1].isalpha() and all(each.isalnum() or each == "-" for each in name)
    if len(name) > MAX_NAME_CHARACTERS or not is_named_well or name != name.lower():
        return (f"its name {name!r} can't be typed as a command: name the file with lowercase letters, digits and "
                f"hyphens, starting with a letter ('hot-keys.md')")
    return None


def _order_of(meta: dict) -> int:
    """
    Front matter's order: as a whole number, UNORDERED when it has none; ValueError when it isn't one.
    """
    written = str(meta.get("order") or "").strip()
    if not written:
        return UNORDERED
    if not written.isdigit():
        raise ValueError(f"its order is '{written}': write a whole number (order: 1 lists it first)")
    return int(written)


def _needed_toolkits(meta: dict[str, Any], folder: str) -> tuple[str, ...]:
    """
    The toolkits a command needs: front matter's toolkits:, else the service its folder is named for ('lambda/'),
    unless it says services: (a shared command needs no toolkit besides them).
    """
    written = _words_of(meta.get("toolkits"))
    if written or meta.get("services") or folder not in TARGET_KINDS:
        return written
    return (folder,)


def command_from_text(text: str, *, name: str, source: str, path: str = "", folder: str = "") -> AgentCommand:
    """
    An AgentCommand from a command file's text; ValueError saying what to fix when it isn't right. `folder` is the
    folder it sits in below its source ('lambda'), which gives a command without toolkits: that service's.
    """
    wrong = check_command_name(name)
    if wrong:
        raise ValueError(wrong)
    if not text.lstrip("\ufeff").startswith("---"):
        raise ValueError("it doesn't start with front matter: a '---' line, then description: and one line saying "
                         "what the command gives, then '---', then the request")
    meta, body = parse_front_matter(text)
    description = " ".join(str(meta.get("description") or "").split())
    if not description:
        raise ValueError("it has no description: add description: and one line saying what the command gives")
    if len(description) > MAX_DESCRIPTION_CHARACTERS:
        raise ValueError(f"its description is {len(description):,} characters: keep it under "
                         f"{MAX_DESCRIPTION_CHARACTERS:,}")
    sections = split_sections(body)
    lead, one, every = _section_text(sections.lead), _section_text(sections.one), _section_text(sections.all)
    if not (lead or one or every):
        raise ValueError("it has no request: write what the agent should do below the front matter")
    title = " ".join(str(meta.get("title") or "").split()) or name.replace("-", " ").capitalize()
    focus = tuple((service, _section_text(lines)) for service, lines in sections.focus.items())
    return AgentCommand(name, title, description, toolkits=_needed_toolkits(meta, folder),
                        target=_target_of(meta, body), runbook=str(meta.get("runbook") or "").strip(),
                        body=lead, body_one=one, body_all=every, services=_services_of(meta, sections),
                        focus=focus, source=source, path=path,
                        kind=" ".join(str(meta.get("argument-hint") or "").split()), order=_order_of(meta))


def _read_command(file: Path, source: CommandSource, shelf: CommandShelf) -> None:
    """
    Adds one command file to the shelf, or a problem saying why it couldn't be.
    """
    try:
        if file.stat().st_size > MAX_COMMAND_BYTES:
            raise ValueError(f"it's over {MAX_COMMAND_BYTES // 1024} KB: a command is a request, not a document")
        text = file.read_text(encoding="utf-8")
        folder = file.parent.name if file.parent != source.path else ""
        shelf.add(command_from_text(text, name=file.stem, source=source.label, path=str(file), folder=folder))
    except (OSError, UnicodeDecodeError, ValueError) as exc:
        shelf.problems.append(CommandProblem(str(file), str(exc)))


def _command_files(source: CommandSource) -> list[Path] | CommandProblem | None:
    """
    The .md files a source holds, by name, those in its folders ('global/', 'lambda/', one level down) too; None for
    the default folder when it isn't there; a problem otherwise.
    """
    path = source.path
    if path.is_file():
        return [path] if path.suffix == COMMAND_SUFFIX else CommandProblem(
            str(path), "it isn't a .md file: a command is a markdown file named for it ('hot-keys.md')")
    if not path.is_dir():
        return None if source.default else CommandProblem(
            str(path), "there's no folder or file there: check the path given to commands=")
    found = [*path.glob(f"*{COMMAND_SUFFIX}"), *path.glob(f"*/*{COMMAND_SUFFIX}")]
    files = [each for each in found if each.is_file() and not each.is_symlink()]
    return sorted(each for each in files if each.name.lower() not in _NOT_COMMANDS)


def load_commands(sources: Iterable[CommandSource]) -> CommandShelf:
    """
    The commands the sources hold, a later one replacing an earlier one of the same name, and the problems.
    """
    shelf = CommandShelf(sources=list(sources))
    for source in shelf.sources:
        files = _command_files(source)
        if isinstance(files, CommandProblem):
            shelf.problems.append(files)
            continue
        for file in files or []:
            _read_command(file, source, shelf)
    return shelf


def _built_in_place(command: AgentCommand) -> tuple[int, int, str]:
    """
    Where a built-in command is listed: the shared ones first, then each service's in TARGET_KINDS' order, each
    group by its files' order: (then by name).
    """
    services = list(TARGET_KINDS)
    home = "" if command.is_shared or not command.toolkits else command.toolkits[0]
    return (services.index(home) + 1 if home in services else 0, command.order, command.name)


def load_built_in() -> tuple[AgentCommand, ...]:
    """
    The built-in commands, read from BUILT_IN's files. ValueError naming the file when one can't be read: they ship
    with the package, so it's a bug, which the tests catch.
    """
    shelf = load_commands([CommandSource(BUILT_IN_SOURCE, BUILT_IN)])
    if shelf.problems:
        problem = shelf.problems[0]
        raise ValueError(f"The built-in command {problem.path} isn't one: {problem.message}")
    return tuple(sorted(shelf.commands, key=_built_in_place))


def _needs_text(command: AgentCommand) -> str:
    """
    What a command needs that an agent may not have, in words: 'the dynamodb toolkit'.
    """
    noun = "toolkit" if len(command.toolkits) == 1 else "toolkits"
    needs = f"the {' and '.join(command.toolkits)} {noun}" if command.toolkits else ""
    if not command.is_shared:
        return needs
    services = f"one of the {', '.join(command.services)} toolkits"
    return f"{needs} and {services}" if needs else services


def command_findings(shelf: CommandShelf, offered: Iterable[AgentCommand],
                     built_in: Iterable[AgentCommand]) -> list[tuple[str, str]]:
    """
    What the commands() report says about the files: each that couldn't be read and why, built-in commands a file
    replaces, and file commands this agent doesn't offer for want of a toolkit.
    """
    findings = [("warn", f"{problem.path} isn't a command: {problem.message}.") for problem in shelf.problems]
    built_names = {command.name for command in built_in}
    offered_names = {command.name for command in offered}
    for command in shelf.commands:
        if command.name in built_names:
            findings.append(("info", f"/{command.name} is yours: {command.path} replaces the built-in one."))
        if command.name not in offered_names:
            findings.append(("info", f"/{command.name} isn't offered: it needs {_needs_text(command)}, which this "
                                     f"agent hasn't got (AgentView(toolkits=[...]) adds it)."))
    return findings


BUILT_IN_COMMANDS = load_built_in()
