"""
The agent's passphrase lock, for a machine several people open: a SageMaker notebook instance, where everyone is the
same Linux user and could read a key kept as typed. With a lock, the saved models' file (saved_model.py) keeps each
API key sealed with a key made from the passphrase, and the agent asks nothing until someone who knows it unlocks it.

- new_lock(passphrase) makes the lock: a random salt, scrypt's costs (SCRYPT_N, SCRYPT_R, SCRYPT_P: about a tenth of a
  second and 32 MB a try, so guessing offline is slow) and `check`, a known text sealed with the key, which tells a
  right passphrase from a wrong one. The passphrase is never kept, only the key made from it, in memory, while
  unlocked.
- open_lock(passphrase, lock) gives that key back, or WrongPassphrase.
- seal_shelf / unseal_shelf / sealed_away turn a SavedModels' keys between sealed (as the file keeps them) and as typed
  (in memory, while unlocked). Sealing is Fernet (AES-128-CBC with an HMAC-SHA256, from the cryptography package): a
  sealed key that was changed doesn't open.
- Attempts slows down guessing through the agent: the first FREE_TRIES wrong passphrases cost nothing, each one after
  that doubles the wait (up to LONGEST_WAIT_SECONDS) before the next try is heard.

What the lock can't do: someone with sudo on the machine can read the agent's memory while it's unlocked, and Amazon
Bedrock needs no key at all (IAM decides who may call it), so the lock is about keys and about who asks through this
agent, not a wall around the machine.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from dataclasses import dataclass, replace

from cryptography.fernet import Fernet, InvalidToken

from .saved_model import LockSettings, SavedModel, SavedModels

SCRYPT_N = 2**15
SCRYPT_R = 8
SCRYPT_P = 1
_SALT_BYTES = 16
_KEY_BYTES = 32
_SCRYPT_MEMORY = 128 * 1024 * 1024
_CHECK_TEXT = "aws-analyzer agent lock"
SHORTEST_PASSPHRASE = 10
FREE_TRIES = 3
LONGEST_WAIT_SECONDS = 300.0
UNLOCK_MINUTES = 30


class WrongPassphrase(ValueError):
    """
    The passphrase doesn't open the lock.
    """


def passphrase_problem(passphrase: str) -> str:
    """
    What's wrong with a new passphrase, in words; '' when it will do.
    """
    if len(passphrase) < SHORTEST_PASSPHRASE:
        return (f"Pick a passphrase of at least {SHORTEST_PASSPHRASE} characters: a few words you'll remember, like "
                "'orange kettle by the window'.")
    if not passphrase.strip():
        return "A passphrase can't be only spaces."
    return ""


def _derived_key(passphrase: str, lock: LockSettings) -> bytes:
    """
    The Fernet key scrypt makes from the passphrase with the lock's salt and costs.
    """
    raw = hashlib.scrypt(passphrase.encode("utf-8"), salt=base64.b64decode(lock.salt), n=lock.n, r=lock.r,
                         p=lock.p, maxmem=_SCRYPT_MEMORY, dklen=_KEY_BYTES)
    return base64.urlsafe_b64encode(raw)


def new_lock(passphrase: str) -> tuple[LockSettings, bytes]:
    """
    A new lock for the passphrase, and the key it opens with. ValueError when the passphrase won't do.
    """
    problem = passphrase_problem(passphrase)
    if problem:
        raise ValueError(problem)
    salt = base64.b64encode(secrets.token_bytes(_SALT_BYTES)).decode("ascii")
    unsealed = LockSettings(salt=salt, check="", n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P)
    key = _derived_key(passphrase, unsealed)
    return replace(unsealed, check=seal(_CHECK_TEXT, key)), key


def open_lock(passphrase: str, lock: LockSettings) -> bytes:
    """
    The key the passphrase opens the lock with; WrongPassphrase when it isn't the one the lock was made with.
    """
    key = _derived_key(passphrase, lock)
    try:
        opened = unseal(lock.check, key)
    except WrongPassphrase:
        raise WrongPassphrase("That isn't the agent's passphrase.") from None
    if not secrets.compare_digest(opened, _CHECK_TEXT):
        raise WrongPassphrase("That isn't the agent's passphrase.")
    return key


def key_opens(lock: LockSettings, key: bytes) -> bool:
    """
    Whether a key made earlier still opens the lock (the passphrase wasn't changed since).
    """
    try:
        return secrets.compare_digest(unseal(lock.check, key), _CHECK_TEXT)
    except WrongPassphrase:
        return False


def seal(text: str, key: bytes) -> str:
    """
    The text sealed with the key, as ASCII.
    """
    return Fernet(key).encrypt(text.encode("utf-8")).decode("ascii")


def unseal(sealed: str, key: bytes) -> str:
    """
    The text a sealed string holds; WrongPassphrase when the key doesn't open it, or it was changed.
    """
    try:
        return Fernet(key).decrypt(sealed.encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        raise WrongPassphrase("A saved key doesn't open with this passphrase.") from None


def _sealed_model(saved: SavedModel, key: bytes) -> SavedModel:
    if not saved.api_key:
        return saved
    return replace(saved, sealed_key=seal(saved.api_key, key))


def seal_shelf(shelf: SavedModels, key: bytes, lock: LockSettings) -> SavedModels:
    """
    The shelf locked: every key it holds as typed sealed with `key` (kept as typed too, for this agent's memory).
    """
    models = tuple(_sealed_model(saved, key) for saved in shelf.models)
    return replace(shelf, models=models, lock=lock)


def unseal_shelf(shelf: SavedModels, key: bytes) -> SavedModels:
    """
    The shelf with every sealed key opened, as typed, in memory; WrongPassphrase when one doesn't open.
    """
    opened = []
    for saved in shelf.models:
        typed = unseal(saved.sealed_key, key) if saved.sealed_key else saved.api_key
        opened.append(replace(saved, api_key=typed))
    return replace(shelf, models=tuple(opened))


def sealed_away(shelf: SavedModels) -> SavedModels:
    """
    The shelf as a locked agent holds it: the keys sealed only, none as typed.
    """
    return replace(shelf, models=tuple(replace(saved, api_key="") for saved in shelf.models))


def without_lock(shelf: SavedModels) -> SavedModels:
    """
    An opened shelf (unseal_shelf's) with its lock taken off: the keys kept as typed again.
    """
    models = tuple(replace(saved, sealed_key="") for saved in shelf.models)
    return replace(shelf, models=models, lock=None)


@dataclass
class Attempts:
    """
    Wrong passphrases so far, and when the next try may be heard (seconds on a monotonic clock).
    """

    wrong: int = 0
    next_try_at: float = 0.0

    def wait_seconds(self, now: float) -> float:
        """
        How long until the next try is heard; 0 when it's heard now.
        """
        return max(0.0, self.next_try_at - now)

    def failed(self, now: float) -> None:
        """
        One more wrong passphrase: past FREE_TRIES, the wait before the next try doubles each time.
        """
        self.wrong += 1
        past_free = self.wrong - FREE_TRIES
        if past_free > 0:
            self.next_try_at = now + min(LONGEST_WAIT_SECONDS, float(2 ** (past_free - 1)))

    def succeeded(self) -> None:
        self.wrong, self.next_try_at = 0, 0.0
