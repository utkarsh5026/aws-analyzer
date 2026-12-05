"""
The AgentView command that lists the agent's /commands: the built-in ones and yours written in markdown
(command_files.py), every one a markdown file, with how each is typed, what it gives, where it's from and why a file didn't load. _SlashCommands
is a mixin of AgentView, kept here because the View's own module is full; it draws with the View's blocks.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from ..._kit.blocks import _Cards, _Findings, _Next, _Note, _Table, _Text, _Title
from ..._kit.fmt import _plural
from ..._kit.view import _friendly_errors
from ..command_files import COMMANDS_FOLDER, CommandShelf, command_findings
from ..commands import COMMANDS, AgentCommand, usage

if TYPE_CHECKING:
    from ..analyzer import AgentAnalyzer

EXAMPLE_COMMAND = """---
description: Partition keys that take most of a table's traffic, and what to change.
toolkits: dynamodb
target: required
argument-hint: table
---
Find the hot partition keys of the table $TARGET: use table_details for its traffic and
throttles, and table_shape for how its keys are spread. Name the hottest keys, the share
of traffic each takes, and a key design that would spread it.
"""


def _command_row(command: AgentCommand) -> list[str]:
    """
    A command's line in the report: how it's typed, what it gives, where it's from, and the toolkits it needs.
    """
    needs = " ".join(command.toolkits) or "any"
    return [usage(command), command.about, command.source, needs]


def _sources_table(shelf: CommandShelf) -> _Table:
    """
    Where commands are read from, and whether each place is there.
    """
    rows = [[source.label, str(source.path), "yes" if source.path.exists() else "not yet"] for source in shelf.sources]
    return _Table(["Source", "Path", "There"], rows, title="Where your commands are read from", path_cols=(1,),
                  collapsed=True, sortable=False)


class _SlashCommands:
    """
    AgentView's commands() report, as a mixin: core and _show are AgentView's.
    """

    core: AgentAnalyzer
    _show: Any

    @_friendly_errors
    def commands(self, service: str = "") -> None:
        """
        The agent's /commands: each one as you type it into ask() or the chat, what it gives, and where it's from,
        the built-in ones first, then yours. Add your own as markdown files, one per command (hot-keys.md is
        /hot-keys), in ~/.cache/aws-analyzer/agent/commands or a folder given as AgentView(commands='...').
        service='lambda' only the commands that run on Lambda.
        """
        shelf = self.core.command_shelf()
        offered = self.core.commands(service)
        yours = [command for command in offered if not command.is_built_in]
        blocks: list[Any] = [
            _Title("Commands", f"{_plural(len(offered), 'command')} the agent can run, typed as ask('/name ...')"),
            _Cards([("Offered", f"{len(offered):,}"), ("Yours", f"{len(yours):,}"),
                    ("Not loaded", f"{len(shelf.problems):,}", *(["warn"] if shelf.problems else []))]),
            _Findings(command_findings(shelf, self.core.commands(), COMMANDS),
                      empty="Every command file loaded, and the agent offers them all."),
            _Table(["Command", "What you get", "From", "Needs"], [_command_row(each) for each in offered]),
        ]
        if shelf.sources:
            blocks.append(_sources_table(shelf))
        blocks.append(_Text(EXAMPLE_COMMAND, title="A command of your own: hot-keys.md", code=True, collapsed=True))
        blocks.append(_Note("A command of yours is a markdown file: its name is the command's, its front matter says "
                            "what it gives (description:) and needs (toolkits:, target:), and below it the request, "
                            "where $TARGET is what's typed after the name and $ARGUMENTS every word. One with a "
                            "built-in name replaces it. Files are read at each question, and a command still only "
                            "reads."))
        nxt = [("ask('/health')", "what needs attention now, on every service it reads")]
        if not yours:
            nxt.append((f"AgentView(commands='{COMMANDS_FOLDER}')", "your commands, from a folder of .md files"))
        nxt.append(("runbooks()", "the step-by-step guides commands follow"))
        blocks.append(_Next(nxt))
        self._show(blocks)
