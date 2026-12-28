"""
Starting the lab: what it says when your AWS settings can't tell it where to test.
"""

from __future__ import annotations

import pytest
from agent_lab import cli


@pytest.fixture(autouse=True)
def no_aws_settings(monkeypatch, tmp_path):
    """
    A machine with no AWS region or profile.
    """
    for name in ("AWS_REGION", "AWS_DEFAULT_REGION", "AWS_PROFILE", "AWS_DEFAULT_PROFILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "config"))
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", str(tmp_path / "credentials"))


def test_without_a_region_it_says_how_to_give_one():
    with pytest.raises(SystemExit, match="No AWS region is set"):
        cli.main([])


def test_a_profile_that_isnt_there_is_named():
    with pytest.raises(SystemExit, match="nowhere"):
        cli.main(["--profile", "nowhere"])
