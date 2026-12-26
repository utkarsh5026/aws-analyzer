"""
The page's sign-in check (server/sign_in.py): real ~/.aws files, so botocore itself says what's wrong, with moto
answering STS where a sign-in works.
"""

from __future__ import annotations

import pytest
from botocore import exceptions as aws
from fastapi.testclient import TestClient
from moto import mock_aws

from aws_analyzer.server import cli, sign_in
from aws_analyzer.server.app import TOKEN_HEADER, create_app
from aws_analyzer.server.runner import ReportRunner, Settings
from aws_analyzer.server.sign_in import EXPIRED, MISSING, OK, REFUSED, UNCHECKED
from aws_analyzer.server.watch.routes import LazyWatcher

TOKEN = "sign-in-token"
HEADERS = {TOKEN_HEADER: TOKEN}
CONFIG = """
[profile dev]
sso_start_url = https://acme.awsapps.com/start
sso_region = eu-west-1
sso_account_id = 111122223333
sso_role_name = ReadOnly
region = eu-west-1

[profile "data team"]
sso_session = acme
sso_account_id = 111122223333
sso_role_name = ReadOnly

[sso-session acme]
sso_start_url = https://acme.awsapps.com/start
sso_region = eu-west-1

[profile locked]
role_arn = arn:aws:iam::111122223333:role/ops
source_profile = work
mfa_serial = arn:aws:iam::111122223333:mfa/me

[profile broken]
credential_process = false

[profile only-region]
region = eu-west-1
"""
CREDENTIALS = """
[work]
aws_access_key_id = AKIAWORKWORKWORKWORK
aws_secret_access_key = not-shown
"""


@pytest.fixture
def machine(monkeypatch, tmp_path):
    """
    A machine with no sign-in of its own; machine(config, credentials) writes its ~/.aws files.
    """
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_SECURITY_TOKEN", "AWS_PROFILE",
                 "AWS_DEFAULT_REGION", "AWS_REGION"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "config"))
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", str(tmp_path / "credentials"))

    def write(config="", credentials=""):
        (tmp_path / "config").write_text(config)
        (tmp_path / "credentials").write_text(credentials)

    return write


def _refusal(code, operation="GetCallerIdentity"):
    return aws.ClientError({"Error": {"Code": code, "Message": "no"}}, operation)


def _answering(monkeypatch, answer):
    """
    Has STS answer with `answer`: raises it when it's an error.
    """
    def identity(name, region):
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(sign_in, "_identity", identity)


def test_a_machine_without_aws_is_told_how_to_sign_in(machine):
    found = sign_in.sign_in_of(Settings())
    assert found.state == MISSING and found.headline == "This machine isn't signed in to AWS yet"
    assert found.steps == ["aws configure sso", "aws configure"] and found.profiles == []
    assert "Unable to locate credentials" in found.error


def test_profiles_are_listed_with_how_they_sign_in_and_never_their_keys(machine):
    machine(CONFIG, CREDENTIALS)
    found = sign_in.sign_in_of(Settings())
    assert found.state == MISSING and found.headline == "Which AWS profile should it read with?"
    assert [(each.name, each.kind) for each in found.profiles] == [
        ("broken", "program"), ("data team", "sso"), ("dev", "sso"), ("locked", "role"), ("work", "keys")]
    assert [each.name for each in found.profiles if each.needs_code] == ["locked"]
    assert "not-shown" not in str(found) and "AKIA" not in str(found)


@pytest.mark.parametrize(("profile", "command"), [
    ("dev", "aws sso login --profile dev"), ("data team", "aws sso login --profile 'data team'")])
def test_an_identity_center_sign_in_that_ran_out_names_the_command(machine, profile, command):
    machine(CONFIG, CREDENTIALS)
    found = sign_in.sign_in_of(Settings(profile=profile, region="us-east-1"))
    assert found.state == EXPIRED and found.steps == [command] and not found.restart


def test_a_profile_that_cannot_sign_in_says_why(machine):
    machine(CONFIG, CREDENTIALS)
    assert sign_in.sign_in_of(Settings(profile="broken")).headline == "The profile's sign-in program failed"
    assert "doesn't say how to sign in" in sign_in.sign_in_of(Settings(profile="only-region")).headline
    assert sign_in.sign_in_of(Settings(profile="nope")).headline == "There's no AWS profile called nope"


def test_a_profile_that_wants_a_code_is_never_tried(machine, monkeypatch):
    machine(CONFIG, CREDENTIALS)
    monkeypatch.setattr(sign_in, "_identity", lambda *_: pytest.fail("it would ask for a code"))
    assert sign_in.sign_in_of(Settings(profile="locked")).state == UNCHECKED


def test_half_a_key(machine):
    machine(credentials="[default]\naws_access_key_id = AKIAWORKWORKWORKWORK\n")
    assert sign_in.sign_in_of(Settings()).headline == "Half of the AWS access key is missing"


def test_ended_environment_keys_need_a_restart(machine, monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "ASIAOLD")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "old")
    _answering(monkeypatch, _refusal("ExpiredToken"))
    found = sign_in.sign_in_of(Settings())
    assert found.state == EXPIRED and found.restart and "environment variables" in found.words


@pytest.mark.parametrize(("error", "state", "words"), [
    (_refusal("InvalidClientTokenId"), REFUSED, "deleted, turned off or mistyped"),
    (_refusal("SignatureDoesNotMatch"), REFUSED, "clock is wrong"),
    (_refusal("AccessDenied", "AssumeRole"), REFUSED, "isn't allowed to take on its role"),
    (_refusal("ExpiredToken"), EXPIRED, "Get new ones"),
    (aws.MissingDependencyException(msg="crt"), REFUSED, "one more package"),
    (_refusal("Throttling"), UNCHECKED, ""),
    (aws.EndpointConnectionError(endpoint_url="https://sts.eu-west-1.amazonaws.com"), UNCHECKED, ""),
    (aws.ConnectTimeoutError(endpoint_url="https://sts.eu-west-1.amazonaws.com"), UNCHECKED, "")])
def test_only_a_sure_refusal_stands_in_the_way(machine, monkeypatch, error, state, words):
    machine(CONFIG, CREDENTIALS)
    _answering(monkeypatch, error)
    found = sign_in.sign_in_of(Settings(profile="work"))
    if "mistyped" in words:
        assert found.steps == ["aws configure --profile work"]
    assert found.state == state and words in f"{found.headline} {found.words}"


def test_a_demo_is_signed_in_without_asking(monkeypatch):
    monkeypatch.setattr(sign_in, "_identity", lambda *_: pytest.fail("a demo asks AWS nothing"))
    assert sign_in.sign_in_of(Settings(is_demo=True)).state == OK


def test_the_page_picks_a_profile_once_and_reads_with_it(machine):
    machine(CONFIG, CREDENTIALS)
    runner = ReportRunner(Settings(region="us-east-1"))
    real_credentials = {"core": {"mock_credentials": False}}
    with mock_aws(config=real_credentials), TestClient(create_app(runner, TOKEN)) as client:
        def pick(name):
            return client.post("/api/sign-in", json={"profile": name}, headers=HEADERS)

        assert client.get("/api/sign-in").status_code == 403
        assert client.get("/api/sign-in", headers=HEADERS).json()["state"] == MISSING
        assert pick("nope").status_code == 409
        assert pick("dev").json()["state"] == EXPIRED and runner.settings.profile is None
        before = runner.core("s3")
        used = pick("work").json()
        assert used["state"] == OK and used["who"].startswith("arn:aws:") and used["region"] == "us-east-1"
        assert runner.settings.profile == "work" and runner.core("s3") is not before
        assert client.get("/api/catalog", headers=HEADERS).json()["profile"] == "work"
        assert pick("dev").status_code == 409


def test_signing_in_again_forgets_what_was_made_without_it(machine, monkeypatch):
    runner = ReportRunner(Settings(region="us-east-1"))
    desk = sign_in.SignInDesk(runner)
    _answering(monkeypatch, _refusal("ExpiredToken"))
    assert desk.check().state == EXPIRED
    before = runner.core("s3")
    _answering(monkeypatch, {"Account": "111122223333", "Arn": "arn:aws:iam::111122223333:user/me"})
    assert desk.check().account == "111122223333" and runner.core("s3") is not before
    kept = runner.core("s3")
    assert desk.check().state == OK and runner.core("s3") is kept


def test_picking_a_profile_shows_that_profiles_watches(machine, monkeypatch, tmp_path):
    monkeypatch.setenv("AWS_ANALYZER_WATCHES", str(tmp_path / "watches.json"))
    runner = ReportRunner(Settings(region="us-east-1"))
    lazy = LazyWatcher(runner)
    before = lazy.get()
    assert before.store.place == "default|us-east-1" and lazy.get() is before
    runner.read_profile("work")
    assert lazy.get().store.place == "work|us-east-1" and before._stop.is_set()
    assert lazy.get().center is runner.center()
    lazy.stop()


def test_picking_a_profile_shows_that_profiles_notifications():
    runner = ReportRunner(Settings(region="us-east-1"))
    before = runner.center()
    assert before.place == "default|us-east-1" and runner.center() is before
    runner.read_profile("work")
    assert runner.center().place == "work|us-east-1"


def test_a_mistyped_profile_in_the_terminal_names_the_ones_there(machine):
    machine(CONFIG, CREDENTIALS)
    with pytest.raises(SystemExit, match="no AWS profile called dve. The ones here: broken, data team, dev"):
        cli._region_in_use(Settings(profile="dve"))
    machine()
    with pytest.raises(SystemExit, match="aws configure sso"):
        cli._region_in_use(Settings(profile="dve"))
