"""
What an answer leaves on the user's disk, when they ask: save_charts() writes its charts and save_files() the files the
agent made. _Saving is a mixin of AgentAnalyzer; a file that's there already is never replaced.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import TYPE_CHECKING

from .._kit.errors import _Hint
from .made_files import FILES_FOLDER, write_files
from .workspace.charts import CHARTS_FOLDER, write_charts

if TYPE_CHECKING:
    from .answers import AgentAnswer


class _Saving:
    """
    save_charts() and save_files(), over the answers in `history`.
    """

    history: list[AgentAnswer]

    def _answer_at(self, answer: int, nothing_yet: str) -> AgentAnswer:
        """
        The answer at a place in history. _Hint when there's none there (`nothing_yet` when nothing was asked).
        """
        if not self.history:
            raise _Hint(nothing_yet)
        try:
            return self.history[answer]
        except IndexError:
            raise _Hint(f"There's no answer {answer}: {len(self.history)} so far (answer=-1 is the last)") from None

    def save_charts(self, folder: str | os.PathLike = CHARTS_FOLDER, *, answer: int = -1) -> list[Path]:
        """
        Saves the charts of an answer (the last one; answer= picks another from history) as files in `folder`
        ('agent-charts', beside the notebook; made when it isn't there), each named after its title, and returns
        their paths. A file that's there already is never replaced: the new one gets a number.
        """
        picked = self._answer_at(answer, "Nothing asked yet: ask a question that needs a chart first, like ask('Chart "
                                         "the errors per day of each function this week').")
        if not picked.charts:
            raise _Hint(f"The answer to {picked.question!r} has no charts. Ask for one (it needs a Python workspace: "
                        "AgentView(python='local')).")
        return write_charts(picked.charts, folder)

    def save_files(self, folder: str | os.PathLike = FILES_FOLDER, *, answer: int = -1) -> list[Path]:
        """
        Saves the files the agent made for an answer (the last one; answer= picks another from history) in `folder`
        ('agent-files', beside the notebook; made when it isn't there) and returns their paths. A file that's there
        already is never replaced: the new one gets a number.
        """
        picked = self._answer_at(answer, "Nothing asked yet: ask for a file first, like ask('Give me a CSV of the "
                                         "functions that failed today').")
        if not picked.files:
            raise _Hint(f"The answer to {picked.question!r} has no files. Ask for one: ask('Give me that as a CSV').")
        return write_files(picked.files, folder)
