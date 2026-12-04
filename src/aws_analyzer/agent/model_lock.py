"""
The agent's passphrase lock, as AgentAnalyzer's mixin: set_passphrase() seals the saved models' keys with a
passphrase (passphrase.py), unlock() opens them in memory for a while (UNLOCK_MINUTES since the agent was last used),
lock() forgets them again, and remove_passphrase() takes the lock off. While the file has a lock and the agent isn't
unlocked, ask(), resume(), use_model() and use_saved_model() refuse with AgentLocked, so nobody who doesn't know the
passphrase asks through this agent, whatever model it's set up with.

The key made from the passphrase stays in this agent's memory while it's unlocked, so a model used meanwhile is saved
sealed too. Wrong passphrases are counted (passphrase.Attempts): past a few, each try waits longer. The lock is read
from the file again whenever the file changed (`_follow_file`), so a passphrase set, changed or taken off from the
terminal (`aws-analyzer agent-passphrase`) or another notebook holds for an agent already running, such as the web
page's.
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from .._kit.errors import _Hint
from .passphrase import (
    UNLOCK_MINUTES,
    Attempts,
    WrongPassphrase,
    key_opens,
    new_lock,
    open_lock,
    seal_shelf,
    sealed_away,
    unseal_shelf,
    without_lock,
)
from .saved_model import SavedModels, read_saved_models, write_saved_models

_SECONDS_PER_MINUTE = 60


class AgentLocked(_Hint):
    """
    The agent has a passphrase and isn't unlocked: nothing is asked until it is.
    """


class TooManyTries(WrongPassphrase):
    """
    Too many wrong passphrases in a row: the next try is heard only after `seconds`.
    """

    def __init__(self, seconds: float):
        self.seconds = math.ceil(seconds)
        super().__init__(f"Too many wrong passphrases: try again in {self.seconds} seconds.")


@dataclass(frozen=True)
class LockState:
    """
    Where the lock stands: whether the agent has a passphrase, whether it's locked now, how many minutes it stays
    unlocked without being used, and how long until a passphrase is heard again after wrong ones (seconds).
    """

    has_passphrase: bool
    is_locked: bool
    minutes_left: int
    wait_seconds: int


class _ModelLock:
    """
    AgentAnalyzer's lock, as a mixin: saved_models, model_file, model_label, the model settings and _model_changed
    are AgentAnalyzer's.
    """

    saved_models: SavedModels
    saved_model_problem: str
    model_file: Path | None
    model_label: str
    provider: str
    chat_model: Any
    given_chat_model: Any
    _api_key: str | None
    _model_changed: Callable[[], None]

    def _start_lock(self) -> None:
        self._lock_key: bytes | None = None
        self._unlocked_until = 0.0
        self._attempts = Attempts()
        self.unlock_minutes = UNLOCK_MINUTES
        self._file_stamp = self._stamp()

    def _stamp(self) -> tuple[int, int] | None:
        """
        When the saved models' file last changed and its size; None when there's no file.
        """
        try:
            seen = self.model_file.stat() if self.model_file is not None else None
        except OSError:
            return None
        return (seen.st_mtime_ns, seen.st_size) if seen is not None else None

    def _follow_file(self) -> None:
        """
        Reads the saved models again when their file changed since this agent last read or wrote it: a lock set
        elsewhere locks this agent, a changed passphrase locks it unless its key still opens the file, and a lock
        taken off unlocks it.
        """
        stamp = self._stamp()
        if stamp == self._file_stamp:
            return
        self._file_stamp = stamp
        shelf, problem = read_saved_models(self.model_file)
        if problem:
            return
        key = self._lock_key
        self.saved_models = shelf
        if not shelf.is_locked:
            self._lock_key = None
            return
        if key is None or shelf.lock is None or not key_opens(shelf.lock, key):
            self.lock()
            return
        try:
            self.saved_models = unseal_shelf(shelf, key)
        except WrongPassphrase:
            self.lock()

    @property
    def has_passphrase(self) -> bool:
        """
        Whether the saved models' file has a lock.
        """
        self._follow_file()
        return self.saved_models.is_locked

    @property
    def is_locked(self) -> bool:
        """
        Whether the agent refuses to ask: it has a passphrase and isn't unlocked, or was left unused for longer than
        unlock_minutes (then it locks itself again here).
        """
        self._follow_file()
        if not self.saved_models.is_locked:
            return False
        if self._lock_key is not None and time.monotonic() >= self._unlocked_until:
            self.lock()
        return self._lock_key is None

    def lock_state(self) -> LockState:
        """
        Where the lock stands, as data (LockState).
        """
        now = time.monotonic()
        locked = self.is_locked
        left = 0 if locked or not self.has_passphrase else math.ceil((self._unlocked_until - now) / _SECONDS_PER_MINUTE)
        return LockState(has_passphrase=self.has_passphrase, is_locked=locked, minutes_left=max(0, left),
                         wait_seconds=math.ceil(self._attempts.wait_seconds(now)))

    def _check_unlocked(self) -> None:
        """
        AgentLocked when the agent is locked; else the time it stays unlocked starts again, since it's being used.
        """
        if self.is_locked:
            raise AgentLocked("The agent is locked with a passphrase: unlock it first (unlock() asks for the "
                              "passphrase; on the web page, type it on the Agent page).")
        self._touch()

    def _touch(self) -> None:
        if self._lock_key is not None:
            self._unlocked_until = time.monotonic() + self.unlock_minutes * _SECONDS_PER_MINUTE

    def _opened_key(self, passphrase: str) -> bytes:
        """
        The key the passphrase opens the file's lock with; TooManyTries while wrong ones must wait, WrongPassphrase
        when it's wrong (counted).
        """
        lock = self.saved_models.lock
        if lock is None:
            raise _Hint("The agent has no passphrase: set_passphrase() sets one.")
        wait = self._attempts.wait_seconds(time.monotonic())
        if wait > 0:
            raise TooManyTries(wait)
        try:
            key = open_lock(str(passphrase or ""), lock)
        except WrongPassphrase:
            self._attempts.failed(time.monotonic())
            raise
        self._attempts.succeeded()
        return key

    def _writable_file(self) -> Path:
        if self.model_file is None:
            raise _Hint("This agent doesn't save its models (remember_model=False), so there's no file to lock: "
                        "start it with remember_model=True.")
        if self.saved_model_problem:
            raise _Hint(self.saved_model_problem)
        return self.model_file

    def _write_shelf(self, shelf: SavedModels) -> None:
        """
        Writes the shelf as it is (sealed or not), and keeps it.
        """
        write_saved_models(self._writable_file(), shelf)
        self.saved_models = shelf
        self._file_stamp = self._stamp()

    def set_passphrase(self, passphrase: str, *, old: str | None = None, minutes: int | None = None) -> None:
        """
        Locks the agent with a passphrase: every saved key is kept sealed with it from now on, and nobody asks
        through the agent without unlocking it. It stays unlocked for you now. When it already has one, old= is
        the passphrase it has (it's changed then). ValueError when the new one is too short.
        """
        path = self._writable_file()
        shelf = self.saved_models
        if shelf.is_locked:
            if old is None:
                raise _Hint("The agent already has a passphrase: set_passphrase(new, old='...') changes it, and "
                            "remove_passphrase('...') takes it off.")
            shelf = without_lock(unseal_shelf(shelf, self._opened_key(old)))
        lock, key = new_lock(str(passphrase or ""))
        sealed = seal_shelf(shelf, key, lock)
        write_saved_models(path, sealed)
        self.saved_models = sealed
        self._file_stamp = self._stamp()
        self._opened(key, minutes)

    def unlock(self, passphrase: str, *, minutes: int | None = None) -> LockState:
        """
        Unlocks the agent with its passphrase, for `minutes` (30 by default) since it was last used; the saved keys
        are opened in memory only. WrongPassphrase when it's wrong, TooManyTries after several wrong ones.
        """
        self._follow_file()
        key = self._opened_key(passphrase)
        self.saved_models = unseal_shelf(self.saved_models, key)
        self._opened(key, minutes)
        return self.lock_state()

    def _opened(self, key: bytes, minutes: int | None) -> None:
        self._lock_key = key
        if minutes is not None:
            self.unlock_minutes = max(1, int(minutes))
        self._touch()
        self._take_saved_key()

    def _take_saved_key(self) -> None:
        """
        Once unlocked, the model in use gets its saved key back (the agent started without it while locked).
        """
        saved = self.saved_models.get(self.model_label) if self.model_label else None
        if saved is None or not saved.api_key or saved.provider != self.provider:
            return
        self._api_key = saved.api_key
        if self.chat_model is not None and self.chat_model is not self.given_chat_model:
            self.chat_model = None
            self._model_changed()

    def lock(self) -> bool:
        """
        Locks the agent again now: the opened keys are forgotten, and it asks nothing until unlock(). Whether it has
        a passphrase to lock with.
        """
        if not self.saved_models.is_locked:
            return False
        self._lock_key = None
        self._unlocked_until = 0.0
        self.saved_models = sealed_away(self.saved_models)
        self._api_key = None
        if self.chat_model is not None and self.chat_model is not self.given_chat_model:
            self.chat_model = None
            self._model_changed()
        return True

    def remove_passphrase(self, passphrase: str) -> None:
        """
        Takes the lock off: the saved keys are kept as typed again (the file readable by you only), and the agent
        asks without a passphrase. WrongPassphrase when it's wrong.
        """
        key = self._opened_key(passphrase)
        self._write_shelf(without_lock(unseal_shelf(self.saved_models, key)))
        self._lock_key = None
        self._unlocked_until = 0.0

    def _shelf_to_write(self, shelf: SavedModels) -> SavedModels:
        """
        What a change to the saved models writes: an unlocked agent's new keys sealed with its key; a locked one's
        never held as typed.
        """
        if not shelf.is_locked:
            return shelf
        if self._lock_key is not None and shelf.lock is not None:
            return seal_shelf(shelf, self._lock_key, shelf.lock)
        return sealed_away(shelf)
