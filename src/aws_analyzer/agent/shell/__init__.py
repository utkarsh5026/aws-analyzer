"""
The agent's shell: command lines like Unix's, over what the agent can read, run by this package's own Python. No process
is started and nothing can be written: a command line is parsed here, its commands are the functions of this package, and
its files are what a Tree serves (functions' code, their logs, what earlier checks returned). So the model chains
commands the way it knows ("grep -rn _TABLE . | cut -d: -f1 | sort | uniq -c") without a shell to escape from.

- reading: a command line into pipelines of words, with quotes, globs, `;`, `&&` and `||` (parse_line).
- patterns: grep's, sed's and awk's regular expressions as Python's, without the ones that could run for hours.
- options: a command's flags (read_flags).
- tree: the places files come from (ShellFolder, FileSet) and the paths through them, in any case (Tree).
- session: what a command line runs with: its tree, folder, notes, problems and limits (Session, Meter).
- searching (ls, find, grep, rg), text (cat, head, sort, uniq, cut, ...), sed, awk and jq: the commands.
- running: run_line(), which runs a command line on a tree.

It's all pure: what reads AWS is behind the places (toolkits/shell_places.py).
"""

from __future__ import annotations

from .reading import ShellError, parse_line
from .running import COMMAND_NAMES, ShellAnswer, run_line
from .session import Meter
from .tree import FileInfo, FileSet, ShellFolder, Tree

__all__ = ["COMMAND_NAMES", "FileInfo", "FileSet", "Meter", "ShellFolder", "ShellAnswer", "ShellError", "Tree", "parse_line",
           "run_line"]
