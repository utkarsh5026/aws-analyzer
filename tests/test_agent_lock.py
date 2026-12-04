"""
The agent's passphrase lock (agent/passphrase.py, agent/model_lock.py, the View's lock commands and `aws-analyzer
agent-passphrase`): keys sealed on disk and never written as typed, a locked agent asking nothing, unlocking and
locking again (by hand and after its minutes unused), wrong passphrases slowed down, a lock set, changed or taken off
from elsewhere followed by an agent already running, and a passphrase only ever asked with getpass.
"""

from __future__ import annotations

import argparse
import json

import pytest

from aws_analyzer.agent import AgentAnalyzer, AgentView, passphrase
from aws_analyzer.agent import model_lock as lockmod
from aws_analyzer.agent.model_lock import AgentLocked, TooManyTries
from aws_analyzer.agent.passphrase import (
    FREE_TRIES,
    LONGEST_WAIT_SECONDS,
    Attempts,
    WrongPassphrase,
    key_opens,
    new_lock,
    open_lock,
    passphrase_problem,
    seal,
    unseal,
)
from aws_analyzer.agent.window import lock_commands
from aws_analyzer.server import lock_command

PASSPHRASE = "orange kettle by the window"
OTHER = "seven blue herons at dawn"
KEY = "sk-test-0123456789abcdef"


@pytest.fixture(autouse=True)
def quick_scrypt(monkeypatch):
    monkeypatch.setattr(passphrase, "SCRYPT_N", 2**10)


@pytest.fixture
def model_file(tmp_path):
    return tmp_path / "model.json"


def _agent(model_file, **given) -> AgentAnalyzer:
    return AgentAnalyzer(remember_model=model_file, mcp=False, runbooks=False, toolkits=["lambda"], **given)


@pytest.fixture
def saved(model_file):
    agent = _agent(model_file, provider="openai", model="gpt-4.1", api_key=KEY)
    agent._chat()
    return agent


def _typing(*answers: str):
    queue = list(answers)
    return lambda prompt: queue.pop(0)


def test_a_lock_opens_only_with_its_passphrase():
    lock, key = new_lock(PASSPHRASE)

    assert open_lock(PASSPHRASE, lock) == key
    assert key_opens(lock, key)
    with pytest.raises(WrongPassphrase):
        open_lock(OTHER, lock)
    assert unseal(seal(KEY, key), key) == KEY
    with pytest.raises(WrongPassphrase):
        unseal(seal(KEY, key), new_lock(OTHER)[1])


def test_a_short_passphrase_is_refused_in_words():
    assert "at least" in passphrase_problem("short")
    assert passphrase_problem(PASSPHRASE) == ""
    with pytest.raises(ValueError, match="at least"):
        new_lock("short")


def test_wrong_passphrases_past_the_free_ones_wait_longer_each_time():
    attempts = Attempts()
    for _ in range(FREE_TRIES):
        attempts.failed(100.0)
    assert attempts.wait_seconds(100.0) == 0

    attempts.failed(100.0)
    first = attempts.wait_seconds(100.0)
    attempts.failed(100.0)
    assert attempts.wait_seconds(100.0) == 2 * first
    for _ in range(30):
        attempts.failed(100.0)
    assert attempts.wait_seconds(100.0) == LONGEST_WAIT_SECONDS

    attempts.succeeded()
    assert attempts.wait_seconds(100.0) == 0


def test_a_locked_file_keeps_its_keys_sealed_never_as_typed(saved, model_file):
    saved.set_passphrase(PASSPHRASE)

    text = model_file.read_text()
    assert KEY not in text
    data = json.loads(text)
    entry = next(iter(data["models"].values()))
    assert "api_key" not in entry and entry["sealed_key"]
    assert set(data["lock"]) == {"salt", "check", "n", "r", "p"}
    assert PASSPHRASE not in text


def test_a_locked_agent_asks_nothing_until_unlocked(saved, model_file):
    saved.set_passphrase(PASSPHRASE)

    agent = _agent(model_file)
    assert agent.is_locked and agent._api_key is None
    with pytest.raises(AgentLocked):
        agent.ask("Which Lambda failed?")
    with pytest.raises(AgentLocked):
        agent.use_model("openai", "gpt-4.1-mini", api_key="sk-mine")

    state = agent.unlock(PASSPHRASE)

    assert not state.is_locked and state.minutes_left == agent.unlock_minutes
    assert agent._api_key == KEY


def test_lock_forgets_the_opened_keys(saved, model_file):
    saved.set_passphrase(PASSPHRASE)

    assert saved.lock() is True

    assert saved.is_locked
    assert saved._api_key is None and saved.chat_model is None
    assert all(not model.api_key for model in saved.saved_models.models)


def test_an_agent_left_unused_locks_itself(saved, monkeypatch):
    saved.set_passphrase(PASSPHRASE, minutes=5)
    clock = lockmod.time.monotonic()
    monkeypatch.setattr(lockmod.time, "monotonic", lambda: clock + 6 * 60)

    assert saved.is_locked
    assert saved._api_key is None


def test_a_model_used_while_unlocked_is_saved_sealed(saved, model_file):
    saved.set_passphrase(PASSPHRASE)

    saved.use_model("openai", "gpt-4.1-mini", api_key="sk-another-key-42", name="mini")

    text = model_file.read_text()
    assert "sk-another-key-42" not in text
    reopened = _agent(model_file)
    reopened.unlock(PASSPHRASE)
    assert reopened.saved_models.get("mini").api_key == "sk-another-key-42"


def test_wrong_passphrases_are_counted_and_then_wait(saved, model_file):
    saved.set_passphrase(PASSPHRASE)
    agent = _agent(model_file)

    for _ in range(FREE_TRIES + 1):
        with pytest.raises(WrongPassphrase):
            agent.unlock(OTHER)

    with pytest.raises(TooManyTries) as waited:
        agent.unlock(PASSPHRASE)
    assert waited.value.seconds >= 1
    assert agent.lock_state().wait_seconds >= 1


def test_changing_the_passphrase_needs_the_old_one(saved, model_file):
    saved.set_passphrase(PASSPHRASE)

    with pytest.raises(lockmod._Hint, match="already has a passphrase"):
        saved.set_passphrase(OTHER)
    with pytest.raises(WrongPassphrase):
        saved.set_passphrase(OTHER, old="not the passphrase")
    saved.set_passphrase(OTHER, old=PASSPHRASE)

    agent = _agent(model_file)
    with pytest.raises(WrongPassphrase):
        agent.unlock(PASSPHRASE)
    agent._attempts.succeeded()
    agent.unlock(OTHER)
    assert agent._api_key == KEY


def test_removing_the_passphrase_keeps_the_keys_as_typed(saved, model_file):
    saved.set_passphrase(PASSPHRASE)

    saved.remove_passphrase(PASSPHRASE)

    data = json.loads(model_file.read_text())
    assert "lock" not in data
    assert next(iter(data["models"].values()))["api_key"] == KEY
    assert not _agent(model_file).is_locked


def test_a_running_agent_follows_a_lock_set_elsewhere(saved, model_file):
    running = _agent(model_file)
    assert not running.is_locked and running._api_key == KEY

    saved.set_passphrase(PASSPHRASE)

    assert running.is_locked
    assert running._api_key is None
    running.unlock(PASSPHRASE)

    saved.set_passphrase(OTHER, old=PASSPHRASE)
    assert running.is_locked

    saved.remove_passphrase(OTHER)
    assert not running.is_locked


def test_a_lock_that_cant_be_read_is_said(saved, model_file):
    saved.set_passphrase(PASSPHRASE)
    data = json.loads(model_file.read_text())
    data["lock"] = {"salt": "x"}
    model_file.write_text(json.dumps(data))

    agent = _agent(model_file)

    assert "lock can't be read" in agent.saved_model_problem


def test_the_view_asks_for_the_passphrase_with_getpass(saved, monkeypatch, capsys):
    ui = AgentView(core=saved, mode="text", progress="off")
    monkeypatch.setattr(lock_commands, "_ask_passphrase", _typing(PASSPHRASE, PASSPHRASE))
    ui.set_passphrase()
    assert "locked with your passphrase" in capsys.readouterr().out

    ui.lock()
    assert "Locked" in capsys.readouterr().out
    ui.ask("Which Lambda failed?")
    assert "locked with a passphrase" in capsys.readouterr().out

    monkeypatch.setattr(lock_commands, "_ask_passphrase", _typing("not it at all"))
    ui.unlock()
    assert "isn't the agent's passphrase" in capsys.readouterr().out

    monkeypatch.setattr(lock_commands, "_ask_passphrase", _typing(PASSPHRASE))
    ui.unlock()
    assert "Unlocked" in capsys.readouterr().out
    assert not saved.is_locked

    monkeypatch.setattr(lock_commands, "_ask_passphrase", _typing(PASSPHRASE))
    ui.remove_passphrase()
    assert "passphrase is off" in capsys.readouterr().out


def test_set_passphrase_refuses_two_that_differ(saved, monkeypatch, capsys):
    ui = AgentView(core=saved, mode="text", progress="off")
    monkeypatch.setattr(lock_commands, "_ask_passphrase", _typing(PASSPHRASE, OTHER))

    ui.set_passphrase()

    assert "weren't the same" in capsys.readouterr().out
    assert not saved.has_passphrase


def _command(model_file, action: str) -> argparse.Namespace:
    return argparse.Namespace(action=action, file=str(model_file))


def test_the_terminal_command_sets_changes_and_removes_the_lock(saved, model_file):
    said: list[str] = []

    code = lock_command.agent_passphrase(_command(model_file, "set"), ask=_typing(PASSPHRASE, PASSPHRASE),
                                         say=said.append)
    assert code == 0 and "1 saved key(s) sealed" in said[-1]
    assert KEY not in model_file.read_text()

    lock_command.agent_passphrase(_command(model_file, "status"), say=said.append)
    assert "locked with a passphrase" in said[-1]

    code = lock_command.agent_passphrase(_command(model_file, "set"), ask=_typing(PASSPHRASE, OTHER, OTHER),
                                         say=said.append)
    assert code == 0
    agent = _agent(model_file)
    agent.unlock(OTHER)
    assert agent._api_key == KEY

    code = lock_command.agent_passphrase(_command(model_file, "remove"), ask=_typing("wrong", "wrong", "wrong"),
                                         say=said.append)
    assert code == 1 and "isn't the agent's passphrase" in said[-1]
    code = lock_command.agent_passphrase(_command(model_file, "remove"), ask=_typing(OTHER), say=said.append)
    assert code == 0
    assert json.loads(model_file.read_text())["models"]


def test_the_terminal_command_asks_twice_for_a_new_passphrase(saved, model_file):
    said: list[str] = []

    code = lock_command.agent_passphrase(_command(model_file, "set"),
                                         ask=_typing("short", PASSPHRASE, OTHER, PASSPHRASE, PASSPHRASE),
                                         say=said.append)

    assert code == 0
    assert any("at least" in line for line in said)
    assert any("weren't the same" in line for line in said)
