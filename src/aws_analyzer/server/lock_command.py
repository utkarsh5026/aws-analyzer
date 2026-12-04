"""
`aws-analyzer agent-passphrase`: the agent's passphrase lock from a terminal, where the passphrase is typed without
showing and never lands in a notebook's cells or history. `set` (the default) locks the saved models' file with a
new passphrase, or changes it after asking for the one it has; `remove` takes the lock off (the keys kept as typed
again, the file readable by you only); `status` says whether there's one.

It changes only the file (agent/saved_model.py's model.json, or --file): an agent already running, such as the web
page's, reads the lock from the file again when it changes, so it locks at once. The passphrase is asked for twice when
it's new, and a wrong one is said as it is.
"""

from __future__ import annotations

import argparse
import getpass
from pathlib import Path
from typing import TYPE_CHECKING, Callable

if TYPE_CHECKING:
    from ..agent.saved_model import SavedModels

ACTIONS = ("set", "remove", "status")
_TRIES = 3


def add_command(commands: argparse._SubParsersAction) -> None:
    """
    The agent-passphrase command's line in `aws-analyzer --help`, and its options.
    """
    command = commands.add_parser(
        "agent-passphrase", help="lock the agent's saved model keys with a passphrase (for a shared machine)",
        description="Seal the agent's saved model keys with a passphrase, so nobody asks through the agent (in a "
                    "notebook or on the web page) without typing it. On a SageMaker notebook instance everyone is "
                    "the same user and could read the keys as typed; with a passphrase they're kept sealed.")
    command.add_argument("action", nargs="?", default="set", choices=ACTIONS,
                         help="set (or change) the passphrase, remove it, or say whether there's one (default: set)")
    command.add_argument("--file", help="the saved models' file (default: the agent's, "
                                        "~/.cache/aws-analyzer/agent/model.json, or AWS_ANALYZER_MODEL_FILE)")


def _file(given: str | None) -> Path | None:
    from ..agent.saved_model import saved_model_path

    return saved_model_path(given if given else True)


def _new_passphrase(ask: Callable[[str], str], say: Callable[[str], None]) -> str | None:
    """
    A new passphrase typed twice the same, and long enough; None after a few tries that weren't.
    """
    from ..agent.passphrase import passphrase_problem

    for _ in range(_TRIES):
        first = ask("New passphrase: ")
        problem = passphrase_problem(first)
        if problem:
            say(problem)
            continue
        if ask("The same again: ") != first:
            say("Those weren't the same: try again.")
            continue
        return first
    return None


def _opened(path: Path, ask: Callable[[str], str], say: Callable[[str], None]) -> tuple[SavedModels, bytes] | None:
    """
    The saved models opened with the passphrase they're locked with, and its key; None after a few wrong ones.
    """
    from ..agent.passphrase import WrongPassphrase, open_lock, unseal_shelf
    from ..agent.saved_model import read_saved_models

    shelf, _ = read_saved_models(path)
    for _ in range(_TRIES):
        try:
            key = open_lock(ask("Current passphrase: "), shelf.lock)
            return unseal_shelf(shelf, key), key
        except WrongPassphrase as exc:
            say(str(exc))
    return None


def agent_passphrase(args: argparse.Namespace, *, ask: Callable[[str], str] = getpass.getpass,
                     say: Callable[[str], None] = print) -> int:
    """
    Sets, changes, removes or reports the agent's passphrase lock; the exit code (0 when it did what was asked).
    """
    from ..agent.passphrase import new_lock, seal_shelf, without_lock
    from ..agent.saved_model import home_relative, read_saved_models, write_saved_models

    path = _file(args.file)
    if path is None:
        say("The agent's models aren't saved here (AWS_ANALYZER_MODEL_FILE is off), so there's nothing to lock.")
        return 2
    shelf, problem = read_saved_models(path)
    if problem:
        say(problem)
        return 1
    where = home_relative(path)
    if args.action == "status":
        state = "locked with a passphrase" if shelf.is_locked else "not locked: its keys are kept as typed"
        say(f"{where}: {len(shelf.models)} saved model(s), {state}.")
        return 0
    if args.action == "remove":
        if not shelf.is_locked:
            say(f"{where} has no passphrase.")
            return 0
        opened = _opened(path, ask, say)
        if opened is None:
            return 1
        write_saved_models(path, without_lock(opened[0]))
        say(f"Took the passphrase off {where}: its keys are kept as typed again (readable by you only).")
        return 0
    if shelf.is_locked:
        opened = _opened(path, ask, say)
        if opened is None:
            return 1
        shelf = without_lock(opened[0])
    passphrase = _new_passphrase(ask, say)
    if passphrase is None:
        return 1
    lock, key = new_lock(passphrase)
    write_saved_models(path, seal_shelf(shelf, key, lock))
    say(f"Locked {where} with your passphrase: {len(shelf.models)} saved key(s) sealed. Nobody asks through the agent "
        "now without it: unlock() in a notebook, or type it on the web page's Agent page. Keep the passphrase "
        "somewhere safe: a forgotten one can't be recovered, only removed with the saved models "
        "(forget_model()).")
    return 0
