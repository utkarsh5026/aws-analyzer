"""
The AgentView commands about its passphrase lock, from a cell: set_passphrase() locks the saved model keys with a
passphrase (for a machine several people open), unlock() opens them for this notebook's agent, lock() locks it again
at once, and remove_passphrase() takes the lock off. Each asks for the passphrase with getpass, never as an argument,
so it isn't kept in the notebook, its outputs or its history. _LockCommands is a mixin of AgentView, kept here
because the View's own module is full.
"""

from __future__ import annotations

import getpass
from typing import TYPE_CHECKING, Any

from ..._kit.blocks import _Note
from ..._kit.errors import _Hint
from ..._kit.view import _friendly_errors
from ..passphrase import WrongPassphrase

if TYPE_CHECKING:
    from ..analyzer import AgentAnalyzer


def _ask_passphrase(prompt: str) -> str:
    """
    A passphrase typed without showing (getpass works in Jupyter too).
    """
    return getpass.getpass(prompt)


class _LockCommands:
    """
    AgentView's lock commands, as a mixin: core, _busy_window and _show are AgentView's.
    """

    core: AgentAnalyzer
    _busy_window: Any
    _show: Any

    @_friendly_errors
    def set_passphrase(self) -> None:
        """
        Locks the agent with a passphrase, for a machine several people open (a SageMaker notebook instance): the
        saved model keys are kept sealed with it, and nobody asks through the agent, in a notebook or on the web
        page, without typing it. It asks for the passphrase (and the one it has, to change it); it stays unlocked
        here for now. In a terminal, aws-analyzer agent-passphrase does the same.
        """
        core = self.core
        old = _ask_passphrase("Current passphrase: ") if core.has_passphrase else None
        new = _ask_passphrase("New passphrase: ")
        if _ask_passphrase("The same again: ") != new:
            raise _Hint("Those weren't the same: run set_passphrase() again.")
        try:
            core.set_passphrase(new, old=old)
        except WrongPassphrase as exc:
            raise _Hint(str(exc)) from None
        self._show([_Note(f"The agent is locked with your passphrase: {len(core.saved_models.models)} saved key(s) "
                          f"sealed. It stays unlocked here while you use it (it locks itself after "
                          f"{core.unlock_minutes} minutes unused; lock() locks it now). Keep the passphrase somewhere "
                          "safe: a forgotten one can't be recovered.", "ok")])

    @_friendly_errors
    def unlock(self, minutes: int | None = None) -> None:
        """
        Unlocks the agent with its passphrase (it asks for it), so this notebook can ask questions: it stays unlocked
        while you use it and locks itself after 30 minutes unused (minutes=60 for longer). Past a few wrong
        passphrases, each try waits longer.
        """
        core = self.core
        if not core.has_passphrase:
            self._show([_Note("The agent has no passphrase, so there's nothing to unlock: set_passphrase() sets one "
                              "on a machine others open.")])
            return
        try:
            state = core.unlock(_ask_passphrase("Passphrase: "), minutes=minutes)
        except WrongPassphrase as exc:
            raise _Hint(str(exc)) from None
        self._show([_Note(f"Unlocked: ask away. It locks itself after {core.unlock_minutes} minutes unused "
                          f"({state.minutes_left} left now); lock() locks it at once.", "ok")])

    @_friendly_errors
    def lock(self) -> None:
        """
        Locks the agent now: the opened keys are forgotten, and nothing is asked until unlock().
        """
        if self._busy_window() is not None:
            raise _Hint("The chat window is answering a question: wait for it, or press its Stop, then lock.")
        if not self.core.lock():
            self._show([_Note("The agent has no passphrase to lock with: set_passphrase() sets one.")])
            return
        self._show([_Note("Locked: the keys are forgotten until unlock().", "ok")])

    @_friendly_errors
    def remove_passphrase(self) -> None:
        """
        Takes the passphrase off (it asks for it): the saved keys are kept as typed again, in a file readable by you
        only, and anyone using the agent asks without a passphrase.
        """
        core = self.core
        if not core.has_passphrase:
            self._show([_Note("The agent has no passphrase.")])
            return
        try:
            core.remove_passphrase(_ask_passphrase("Passphrase: "))
        except WrongPassphrase as exc:
            raise _Hint(str(exc)) from None
        self._show([_Note("The passphrase is off: the saved keys are kept as typed again (the file readable by you "
                          "only), and the agent asks without one.", "ok")])
