"""
The AgentView commands that write what an answer holds beside the notebook: save_charts() and save_files(), and how a
report and the chat window show the files the agent made (_files_blocks). _SavingCommands is a mixin of AgentView, kept
here because the View's own module is full.
"""

from __future__ import annotations

import base64
import os
from typing import TYPE_CHECKING, Any

from ..._bedrock.blocks import _Download
from ..._kit.blocks import _Findings, _Table, _Title
from ..._kit.fmt import _plural
from ..._kit.view import _friendly_errors
from ..made_files import FILES_FOLDER, AgentFile
from ..workspace.charts import CHARTS_FOLDER

if TYPE_CHECKING:
    from ..analyzer import AgentAnalyzer
    from ..answers import AgentAnswer

_MOST_LINK_BYTES = 2 * 1024 * 1024


def _file_findings(file: AgentFile) -> list[tuple[str, str]]:
    """
    What to know before using a file: that its source was only a part, then the notes on how it was made.
    """
    partial = [("warn", f"{file.name} holds only a part of what there is: {file.partial}. Ask for a narrower question, "
                        "or raise the limit, to have it all.")] if file.partial else []
    return partial + [("info", f"{file.name}: {note}") for note in file.notes]


def _saving_steps(answer: AgentAnswer) -> list[tuple[str, str]]:
    """
    The calls that write what an answer holds beside the notebook, and what each writes.
    """
    steps = []
    if answer.files:
        steps.append(("save_files()", f"the {_plural(len(answer.files), 'file')} it made, in {FILES_FOLDER}/"))
    if answer.charts:
        steps.append(("save_charts()", f"the {_plural(len(answer.charts), 'chart')} as pictures, in {CHARTS_FOLDER}/"))
    return steps


def _files_blocks(answer: AgentAnswer) -> list[Any]:
    """
    The files an answer has: what each holds, where its values are from and how many were compared with it.
    """
    if not answer.files:
        return []
    rows = [[file.name, f"{file.rows:,}", file.size, file.source, "; ".join(file.steps) or "everything in it",
             f"{file.checked:,} values, all the same"] for file in answer.files]
    findings = [finding for file in answer.files for finding in _file_findings(file)]
    table = _Table(["File", "Rows", "Size", "Copied from", "What was kept", "Compared with it"], rows,
                   title="Files it made: save_files() writes them beside the notebook", sortable=False)
    return [table, *([_Findings(findings)] if findings else [])]


def _file_links(answer: AgentAnswer) -> list[Any]:
    """
    A download link per file for the chat window, holding the file itself (a data: URL); none for one too big for it.
    """
    return [_Download(file.name, f"data:{file.mime};base64,{base64.b64encode(file.data).decode()}")
            for file in answer.files if len(file.data) <= _MOST_LINK_BYTES]


class _SavingCommands:
    """
    save_charts() and save_files().
    """

    core: AgentAnalyzer

    @_friendly_errors
    def save_charts(self, folder: str | os.PathLike = CHARTS_FOLDER, *, answer: int = -1) -> None:
        """
        Saves the charts of the last answer as pictures (SVG, or the PNG the code drew, each named after its title) in a
        folder beside the notebook, agent-charts/ unless you name another, to put in a slide or a report; a Vega-Lite
        chart's spec goes beside it (.vl.json). answer= picks an earlier answer (answer=0 is the first asked). A file
        that's there already is never replaced: the new one gets a number.
        """
        paths = self.core.save_charts(folder, answer=answer)
        rows = [[str(path), chart.title, chart.size] for path, chart in zip(paths, self.core.history[answer].charts)]
        self._show([_Title("Charts saved", f"{_plural(len(paths), 'file')} in {paths[0].parent}"),
                    _Table(["File", "Chart", "Size"], rows, path_cols=(0,), sortable=False)])

    @_friendly_errors
    def save_files(self, folder: str | os.PathLike = FILES_FOLDER, *, answer: int = -1) -> None:
        """
        Saves the files the agent made for the last answer (CSV, TSV, JSON or JSON Lines: ask for one, "give me that as
        a CSV") in a folder beside the notebook, agent-files/ unless you name another. answer= picks an earlier answer
        (answer=0 is the first asked). A file that's there already is never replaced: the new one gets a number.
        """
        paths = self.core.save_files(folder, answer=answer)
        rows = [[str(path), f"{file.rows:,}", file.size, file.source]
                for path, file in zip(paths, self.core.history[answer].files)]
        self._show([_Title("Files saved", f"{_plural(len(paths), 'file')} in {paths[0].parent}"),
                    _Table(["File", "Rows", "Size", "Copied from"], rows, path_cols=(0,), sortable=False)])
