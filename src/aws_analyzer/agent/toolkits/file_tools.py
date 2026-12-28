"""
The Files toolkit: save_file, which makes a CSV, TSV, JSON or JSON Lines file the user downloads with the answer. The
model names where the rows are (a check it made, an S3 file, data the user pasted, a file in its Python workspace) and
which to keep; made_files/ copies the values and compares every one with its source. There's no way to hand it a value,
so a file holds no number the model made up.

An S3 file is read whole to be converted (never in part: one past _MOST_SOURCE_BYTES is refused). What it holds goes
into the user's file; the model gets its columns' names and counts, not its values.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any, Callable

import boto3

from ..._kit.fmt import _plural, human_size
from ..budget import Budget, _Refused
from ..harness import FILE_TOOLS
from ..made_files import (
    FILE_FORMATS, AgentFile, FileRecipe, SourceTable, find_table, join_tables, made_file, parse_text, pasted_data,
)
from ..runtime import COMPLETE_KEY, REF_KEY
from ..workspace import clean_path
from .base import Toolkit

if TYPE_CHECKING:
    from ..answers import ToolCall

_MOST_SOURCE_BYTES = 25 * 1024 * 1024
_MOST_SOURCE_ROWS = 500_000
_TEXT_FORMATS = frozenset({"csv", "tsv", "psv", "json", "jsonl"})
_QUESTION = "question"
_WORKSPACE = "workspace:"
_REFS = re.compile(r"\s*\[?\s*\d+\s*\]?(?:\s*,\s*\[?\s*\d+\s*\]?)*\s*")
_COLUMNS_TOLD = 40
_NO_DATA_TOOLS = frozenset({"save_file", "show_page", "show_chart", "run_python", "workspace_files", "read_runbook", "shell",
                            *FILE_TOOLS})
_LEADS = (REF_KEY, COMPLETE_KEY)


def _decoded(data: bytes) -> tuple[str, list[str]]:
    """
    (a text file's text, what to know about it): UTF-8, UTF-16 when it says so, else Windows' own encoding, which older
    spreadsheets write.
    """
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16"), []
    try:
        return data.decode("utf-8"), []
    except UnicodeDecodeError:
        pass
    try:
        return data.decode("cp1252"), ["The file isn't UTF-8, so it was read as Windows-1252: check accented letters."]
    except UnicodeDecodeError:
        raise ValueError("The file's text is in an encoding that can't be told, so it can't be copied exactly") from None


def summarize_made(file: AgentFile) -> dict[str, Any]:
    """
    save_file()'s answer: the file's name, size, rows and columns, where its values are from, what was kept, and what
    the answer must say about it. No values: the model has no need of them.
    """
    out: dict[str, Any] = {
        "file": file.name, "size": file.size, "rows": file.rows, "rows_in_source": file.source_rows,
        "columns": file.columns[:_COLUMNS_TOLD], "from": file.source, "values_checked": file.checked}
    if len(file.columns) > _COLUMNS_TOLD:
        out["column_count"] = len(file.columns)
    if file.steps:
        out["steps"] = file.steps
    if file.notes:
        out["notes"] = file.notes
    if file.partial:
        out.update({"cut_short": True, "stopped_at": f"the rows its source holds: {file.partial}"})
    out["note"] = ("It's under your answer for the user to download: name it, say what it holds in a sentence, and "
                   "don't repeat its rows." + (" Say it's only a part, and why." if file.partial else ""))
    out["_summary"] = f"{file.name}: {_plural(file.rows, 'row')}, {file.checked:,} values checked"
    return out


class FileToolkit(Toolkit):
    """
    save_file, added to every agent unless AgentAnalyzer(files=False). No analyzer of its own: it reads S3 through the
    S3 toolkit's.
    """

    name = "files"
    title = "Files"
    reads = {"save_file": ("s3:GetObject (a file to convert, whole)",)}
    permissions = {"HeadObject": "s3:GetObject", "GetObject": "s3:GetObject"}
    view = "AgentView"

    def make_analyzer(self, session: Any) -> None:
        return None

    @property
    def region(self) -> str:
        """
        The agent's session's region: a file has none of its own.
        """
        session = getattr(self.agent, "session", None) or boto3.session.Session()
        return session.region_name or ""

    @property
    def client(self) -> None:
        return None

    def regions(self, which: Any = None) -> list[str]:
        return [self.region]

    @property
    def privacy(self) -> str:  # type: ignore[override]
        return ("Files the agent makes hold only values that were read, each compared with its source. When it converts "
                "a file from S3, the model sees its columns' names and row count, not its values.")

    def instructions(self, budget: Budget) -> str:
        sources = ["the ref of a check you made ('3', or '3, 4' to put alike results under each other)"]
        if self.peer("s3") is not None:
            sources.append("a file in S3 ('s3://bucket/key': csv, tsv, json, jsonl, parquet, orc, avro, Excel)")
        sources.append("'question' for data the user pasted in their message")
        if self.peer("python") is not None:
            sources.append("'workspace:<path>' for a file your Python code wrote")
        return f"""\
Files
- save_file(name, source, ...) makes a file the user downloads under your answer; the name's ending is its format
  ({', '.join('.' + kind for kind in FILE_FORMATS)}). Use it whenever they ask for a file, an export, a spreadsheet or data converted
  from one format to another. It's the only way to give them one: never type a file's contents in your answer or
  write one with another tool. At most {budget.files} per answer.
- You never write the values: code copies them from the source and compares each one with it, so nothing in a file
  is made up. source is {'; '.join(sources)}.
- To export what a check found, make the check first, asking it for enough rows, then save_file with its ref in a
  later step. Look at the names in its result to choose path= (which list) and columns=.
- A column that isn't in the source can't be added. If they want one no source has, make the file without it and say so.
- Check what comes back: the columns are the ones you meant, and rows is what you expect. If cut_short is true the file
  holds only a part: say so plainly."""

    def tools(self) -> list[Callable[..., dict[str, Any]]]:
        return [self.save_file]

    def save_file(self, name: str, source: str, path: str = "", columns: list[str] | None = None,  # noqa: PLR0913
                  where: list[str] | None = None, sort_by: str = "", descending: bool = False,
                  limit: int = 0) -> dict[str, Any]:
        """
        Makes a file for the user to download, from data that was read: you say where the rows are and which to keep,
        and code copies the values and checks each against its source. name: 'failed-functions.csv' (.csv, .tsv, .json
        or .jsonl). source: the ref of a check in this conversation ('3'; '3, 4' puts their rows under each other), a
        file to convert ('s3://bucket/key'), 'question' for data pasted in the user's message, or 'workspace:<path>'.
        path: the list of rows inside it ('failed', 'items.lines'); leave it out when there's only one. columns: which
        to keep, in order, each a name or 'new name = name'; a nested value is 'usage.max_mb', and a single value beside
        the list (the result's 'function') can be one too. Leave it out for all of them. where: conditions every row must
        meet: 'errors > 10', 'state = Failed', 'name contains etl' (=, !=, >, >=, <, <=, contains). sort_by, descending
        and limit order and shorten it. The same name again replaces the file.
        """
        table, refs = self._source(str(source or "").strip(), str(path or ""))
        recipe = FileRecipe(tuple(columns or ()), tuple(where or ()), str(sort_by or "").strip(), bool(descending),
                        max(0, int(limit or 0)))
        file = made_file(name, table, recipe)
        file.refs = refs
        file.is_computed = source.strip().startswith(_WORKSPACE)
        if file.is_computed:
            file.notes.append("Code the agent wrote worked out these rows: what was checked is that they were copied "
                              "exactly, not the code's sums.")
        self._add_file(file)
        return summarize_made(file)

    def _source(self, source: str, path: str) -> tuple[SourceTable, list[int]]:
        """
        (the rows a source names, the refs of the checks they're from).
        """
        if _REFS.fullmatch(source):
            refs = list(dict.fromkeys(int(ref) for ref in re.findall(r"\d+", source)))
            return join_tables([self._check_table(ref, path) for ref in refs]), refs
        if source.lower() == _QUESTION:
            return self._pasted_table(path), []
        if source.startswith("s3://"):
            return self._s3_table(source, path), []
        if source.startswith(_WORKSPACE):
            return self._workspace_table(source[len(_WORKSPACE):], path), []
        raise ValueError(f"source={source!r} isn't a place data was read from: give a check's ref ('3'), an "
                         "'s3://bucket/key' path or 'question'. The values themselves can't be written by hand")

    def _call(self, ref: int) -> ToolCall | None:
        """
        The call with this ref in the conversation: this question's, else an earlier one's.
        """
        agent = self.agent
        if agent is None:
            return None
        run = agent._run
        calls = list(run.calls) if run is not None else []
        for answer in agent.history:
            if answer.thread == agent.thread:
                calls += answer.calls
        return next((call for call in calls if call.ref == ref), None)

    def _check_table(self, ref: int, path: str) -> SourceTable:
        """
        The rows of what a check returned. ValueError for one that isn't there, didn't work, or holds a model's words
        rather than something read.
        """
        call = self._call(ref)
        if call is None or call.result is None:
            raise ValueError(f"There's no result with ref {ref} yet: make the check first, then save_file in a later step")
        if call.is_own_words or call.name in _NO_DATA_TOOLS:
            raise ValueError(f"Result {ref} ({call.name}) isn't data that was read, so a file can't be made from it: name "
                             "the check that returned the rows")
        if not call.ok or "error" in call.result:
            raise ValueError(f"Check {ref} ({call.name}) didn't work, so it has no rows to put in a file")
        partial = "" if call.result.get(COMPLETE_KEY, True) else f"check [{ref}] didn't read everything"
        data = {key: value for key, value in call.result.items() if key not in _LEADS}
        return find_table(data, f"check [{ref}]", path=path, partial=partial)

    def _pasted_table(self, path: str) -> SourceTable:
        """
        The data in the user's message: this question's, else the newest earlier one in the conversation that has some.
        """
        agent = self.agent
        run = agent._run if agent is not None else None
        messages = [run.question] if run is not None else []
        if agent is not None:
            messages += [answer.question for answer in reversed(agent.history) if answer.thread == agent.thread]
        problem = ""
        for message in messages:
            try:
                pasted = pasted_data(message)
            except ValueError as exc:
                problem = problem or str(exc)
                continue
            if pasted is not None:
                data, notes, is_text = pasted
                return find_table(data, "the data you pasted", path=path, notes=notes, is_text=is_text)
        raise ValueError(problem or "There's no table or JSON in the user's messages: ask them to paste it between ``` marks, or for "
                         "the s3:// path of the file")

    def _s3_table(self, uri: str, path: str) -> SourceTable:
        """
        The rows of a file in S3, read whole.
        """
        kit = self.peer("s3")
        if kit is None:
            raise ValueError("Reading a file from S3 needs the S3 toolkit: AgentView(toolkits=['s3', ...])")
        from ...s3 import detect_format

        core = kit.analyzer
        kind = detect_format(uri)[0] or ""
        if kind not in _TEXT_FORMATS:
            data = core.read_data(uri, max_bytes=_MOST_SOURCE_BYTES, max_rows=_MOST_SOURCE_ROWS)
            return find_table(data, uri, path=path)
        with core.open(uri) as stream:
            content = stream.read(_MOST_SOURCE_BYTES + 1)
        return self._text_table(content, kind, uri, path)

    def _workspace_table(self, place: str, path: str) -> SourceTable:
        """
        The rows of a file in the Python workspace.
        """
        kit = self.peer("python")
        if kit is None:
            raise ValueError("There's no Python workspace here: name a check's ref, an s3:// path or 'question'")
        place = clean_path(place)
        try:
            content = kit.workspace.read(place)
        except FileNotFoundError:
            raise ValueError(f"There's no {place!r} in the workspace: write it with run_python first") from None
        return self._text_table(content, place.rpartition(".")[2].lower(), place, path)

    @staticmethod
    def _text_table(content: bytes, kind: str, origin: str, path: str) -> SourceTable:
        """
        The rows of a text file's bytes, refused when there are more than are read whole.
        """
        if len(content) > _MOST_SOURCE_BYTES:
            raise ValueError(f"{origin} is over {human_size(_MOST_SOURCE_BYTES)}, the most that's read whole: a file "
                             "from part of it would leave rows out")
        text, notes = _decoded(content)
        data, said = parse_text(text, kind)
        return find_table(data, origin, path=path, notes=[*notes, *said], is_text=kind not in ("json", "jsonl"))

    def _add_file(self, file: AgentFile) -> None:
        """
        Adds the file to the question's answer, in place of an earlier one of the same name. _Refused when the answer
        already has the budget's files.
        """
        run = self.agent._run if self.agent is not None else None
        if run is None:
            return
        limit = self.budget.files
        with run.lock:
            for place, made in enumerate(run.files):
                if made.name == file.name:
                    file.id = made.id
                    run.files[place] = file
                    return
            if len(run.files) >= limit:
                raise _Refused("files", f"The answer already has {_plural(limit, 'file')}, as many as the budget "
                                        "allows: answer with those, or save one again with its name to replace it.")
            run.files.append(file)
