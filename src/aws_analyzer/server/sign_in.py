"""
Whether the server is signed in to AWS, and what to do when it isn't: the first thing a new user needs right. The page
asks when it opens (GET /api/sign-in, one sts:GetCallerIdentity, which needs no permission). When there are no
credentials, or they ran out, or AWS doesn't know them, the page says which, in words, with the command to run and the
profiles on this machine to pick from. POST /api/sign-in reads with one of those from then on, only while nothing else
works: every page keeps what it read, so moving a running server to another account would mix the two.

Only a sure "not signed in" stands in the way. A check that couldn't be made (no way to reach STS from a VPC, a slow
network) is UNCHECKED, and the page opens as usual. Nothing here sends a key's value: a profile is its name, how it
signs in and its region.
"""

from __future__ import annotations

import os
import shlex
import threading
from dataclasses import asdict, dataclass, field
from typing import TYPE_CHECKING, Any, Callable

import boto3
import botocore.session
from botocore import exceptions as aws
from botocore.config import Config
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from .._kit.errors import _error_code
from .region import region_shown

if TYPE_CHECKING:
    from .runner import ReportRunner, Settings

OK = "ok"
MISSING = "missing"
EXPIRED = "expired"
REFUSED = "refused"
UNCHECKED = "unchecked"
WORKING = frozenset({OK, UNCHECKED})

SSO = "sso"
LOGIN = "login"
ROLE = "role"
PROGRAM = "program"
KEYS = "keys"
SIGNS_IN_WITH = {SSO: "IAM Identity Center", LOGIN: "your AWS console sign-in", ROLE: "a role it takes on",
                 PROGRAM: "a program that gives its keys", KEYS: "access keys"}

_KINDS_BY_SETTING = (("sso_session", SSO), ("sso_start_url", SSO), ("login_session", LOGIN), ("role_arn", ROLE),
                     ("credential_process", PROGRAM), ("aws_access_key_id", KEYS))
_DEFAULT_PROFILE = "default"
_ANY_REGION = "us-east-1"
_QUICKLY = Config(connect_timeout=3, read_timeout=5, retries={"max_attempts": 1})
_EXPIRED_CODES = frozenset({"ExpiredToken", "ExpiredTokenException", "RequestExpired"})
_UNKNOWN_KEY_CODES = frozenset({"InvalidClientTokenId", "UnrecognizedClientException", "InvalidAccessKeyId"})
_BAD_SIGNATURE = "SignatureDoesNotMatch"
_RAN_OUT = (aws.UnauthorizedSSOTokenError, aws.SSOTokenLoadError, aws.TokenRetrievalError, aws.NoAuthTokenError)
_LOGIN_ERRORS = tuple(getattr(aws, name) for name in ("LoginError",) if hasattr(aws, name))


@dataclass(frozen=True)
class Profile:
    """
    An AWS profile on this machine: how it signs in (one of SIGNS_IN_WITH) in words, and the region it names. One
    that `needs_code` asks for an MFA code in the terminal the server runs in.
    """

    name: str
    kind: str
    signs_in_with: str
    region: str = ""
    needs_code: bool = False


@dataclass
class SignIn:
    """
    How the server stands with AWS: OK with the account and who it is there, else what's wrong and the commands that
    fix it (`steps`, any one of them), with AWS's own words in `error`. `restart` says the server has to be started
    again for the fix to count (keys in environment variables can't change under a running program).
    """

    state: str
    profile: str = ""
    account: str = ""
    who: str = ""
    headline: str = ""
    words: str = ""
    steps: list[str] = field(default_factory=list)
    restart: bool = False
    error: str = ""
    profiles: list[Profile] = field(default_factory=list)


class ProfileAsked(BaseModel):
    """
    The profile the page picked, by its name.
    """

    profile: str


def _kind_of(settings: dict[str, Any]) -> str:
    return next((kind for setting, kind in _KINDS_BY_SETTING if setting in settings), "")


def profiles_here() -> list[Profile]:
    """
    The profiles in ~/.aws/config and ~/.aws/credentials that say how to sign in, by name; none when the files can't
    be read. Reads only those files: no profile is tried.
    """
    try:
        found = botocore.session.Session().full_config.get("profiles", {})
    except aws.BotoCoreError:
        return []
    profiles = [Profile(name=name, kind=_kind_of(settings), signs_in_with=SIGNS_IN_WITH[_kind_of(settings)],
                        region=settings.get("region", ""), needs_code="mfa_serial" in settings)
                for name, settings in found.items() if _kind_of(settings)]
    return sorted(profiles, key=lambda profile: profile.name.lower())


def _for_profile(command: str, name: str) -> str:
    return command if name in ("", _DEFAULT_PROFILE) else f"{command} --profile {shlex.quote(name)}"


def _login_command(profile: Profile | None) -> str:
    """
    What signs a profile in again, '' for one whose keys no command renews.
    """
    if profile is None or profile.kind not in (SSO, LOGIN):
        return ""
    return _for_profile("aws sso login" if profile.kind == SSO else "aws login", profile.name)


def _uses_environment_keys(chosen: str) -> bool:
    return not chosen and bool(os.environ.get("AWS_ACCESS_KEY_ID"))


def _missing(name: str, profiles: list[Profile]) -> SignIn:
    if name:
        return SignIn(MISSING, headline=f"The profile {name} doesn't say how to sign in",
                      words="Its part of ~/.aws/config has no keys, role or IAM Identity Center sign-in. "
                            + ("Pick another below." if profiles else "This adds one:"),
                      steps=[] if profiles else [_for_profile("aws configure sso", name)])
    if profiles:
        return SignIn(MISSING, headline="Which AWS profile should it read with?",
                      words="Nothing says which of the profiles on this machine to use.")
    return SignIn(MISSING, headline="This machine isn't signed in to AWS yet",
                  words="aws-analyzer reads your account with the sign-in the AWS CLI keeps, and there isn't one here. "
                        "Set one up in a terminal: the first command signs in with your company's IAM Identity "
                        "Center, the second with an access key.",
                  steps=["aws configure sso", "aws configure"])


def _half_a_key(name: str, uses_environment: bool) -> SignIn:
    after = "start aws-analyzer again" if uses_environment else "press Try again"
    return SignIn(MISSING, headline="Half of the AWS access key is missing",
                  words=f"A key has two parts, its ID and its secret, and only one is set. Set both, then {after}.",
                  steps=[] if uses_environment else [_for_profile("aws configure", name)], restart=uses_environment)


def _no_such_profile(name: str, profiles: list[Profile]) -> SignIn:
    others = "Pick one of the others below." if profiles else "There are no others either."
    return SignIn(MISSING, headline=f"There's no AWS profile called {name}",
                  words=f"It isn't in ~/.aws/config or ~/.aws/credentials. {others}")


def _expired(profile: Profile | None, uses_environment: bool) -> SignIn:
    command = "" if uses_environment else _login_command(profile)
    if command:
        return SignIn(EXPIRED, headline="Your AWS sign-in has run out",
                      words="Sign in again in a terminal, then press Try again.", steps=[command])
    if uses_environment:
        words = "The keys in this terminal's environment variables were temporary, and they've ended. Set new ones, " \
                "then start aws-analyzer again."
        return SignIn(EXPIRED, headline="Your AWS sign-in has run out", words=words, restart=True)
    return SignIn(EXPIRED, headline="Your AWS sign-in has run out",
                  words="Its temporary keys have ended. Get new ones the way you got these, then press Try again.")


def _unknown_keys(name: str, uses_environment: bool) -> SignIn:
    place = "this terminal's environment variables" if uses_environment else "~/.aws/credentials"
    after = "start aws-analyzer again" if uses_environment else "press Try again"
    return SignIn(REFUSED, headline="AWS doesn't know this access key",
                  words=f"The key in {place} was deleted, turned off or mistyped. Put in one that works, then {after}.",
                  steps=[] if uses_environment else [_for_profile("aws configure", name)], restart=uses_environment)


def _bad_signature(uses_environment: bool) -> SignIn:
    after = "start aws-analyzer again" if uses_environment else "press Try again"
    return SignIn(REFUSED, headline="AWS turned the sign-in down",
                  words="The secret access key doesn't match its key, or this machine's clock is wrong by more than a "
                        f"few minutes. Fix it, then {after}.", restart=uses_environment)


def _refused_on_the_way(profile: Profile | None) -> SignIn:
    """
    AWS answered, but wouldn't hand out the profile's credentials: a role it may not take on, an Identity Center
    account it isn't assigned to.
    """
    name = f"The profile {profile.name}" if profile else "This sign-in"
    return SignIn(REFUSED, headline="AWS turned the sign-in down",
                  words=f"{name} isn't allowed to take on its role. Ask whoever manages the account, or pick another "
                        "profile.")


def _needs_package() -> SignIn:
    return SignIn(REFUSED, headline="This kind of sign-in needs one more package",
                  words="Install it where aws-analyzer is installed, then start aws-analyzer again. With uvx, the "
                        "second command does both.",
                  steps=['pip install "botocore[crt]"', 'uvx --with "botocore[crt]" aws-analyzer serve'], restart=True)


def _from_answer(exc: aws.ClientError, profile: Profile | None, uses_environment: bool) -> SignIn:
    """
    What AWS's refusal means. GetCallerIdentity needs no permission, so a refusal of any other kind came on the way
    to the credentials (AssumeRole, GetRoleCredentials).
    """
    code = _error_code(exc)
    if code in _EXPIRED_CODES:
        return _expired(profile, uses_environment)
    if code in _UNKNOWN_KEY_CODES:
        return _unknown_keys(profile.name if profile else "", uses_environment)
    if code == _BAD_SIGNATURE:
        return _bad_signature(uses_environment)
    if exc.operation_name != "GetCallerIdentity":
        return _refused_on_the_way(profile)
    return SignIn(UNCHECKED)


def explain(exc: Exception, *, name: str, profiles: list[Profile], uses_environment: bool = False) -> SignIn:
    """
    A failed sign-in in words, from what botocore raised for the profile `name` ('' for boto3's own way).
    """
    profile = next((each for each in profiles if each.name == (name or _DEFAULT_PROFILE)), None)
    if isinstance(exc, aws.ProfileNotFound):
        return _no_such_profile(name, profiles)
    if isinstance(exc, aws.NoCredentialsError):
        return _missing(name, profiles)
    if isinstance(exc, aws.PartialCredentialsError):
        return _half_a_key(name, uses_environment)
    if isinstance(exc, aws.MissingDependencyException):
        return _needs_package()
    if isinstance(exc, (*_RAN_OUT, *_LOGIN_ERRORS)):
        return _expired(profile, uses_environment)
    if isinstance(exc, aws.CredentialRetrievalError):
        return SignIn(REFUSED, headline="The profile's sign-in program failed",
                      words="The program ~/.aws/config names for this profile gave no keys. Run it in a terminal to "
                            "see why, then press Try again.")
    if isinstance(exc, aws.ClientError):
        return _from_answer(exc, profile, uses_environment)
    return SignIn(UNCHECKED)


def _identity(name: str, region: str) -> dict[str, Any]:
    session = boto3.Session(profile_name=name or None)
    client = session.client("sts", region_name=region or session.region_name or _ANY_REGION, config=_QUICKLY)
    return client.get_caller_identity()


def sign_in_of(settings: Settings) -> SignIn:
    """
    How the settings' sign-in stands, asked of AWS now. A profile that wants an MFA code isn't tried, because each
    try would ask for one in the terminal.
    """
    if settings.is_demo:
        return SignIn(OK)
    profiles = profiles_here()
    chosen = settings.profile or ""
    name = chosen or os.environ.get("AWS_PROFILE", "")
    if any(each.needs_code for each in profiles if each.name == name):
        return SignIn(UNCHECKED, profile=name)
    try:
        identity = _identity(chosen, settings.region or "")
    except (aws.BotoCoreError, aws.ClientError) as exc:
        found = explain(exc, name=name, profiles=profiles, uses_environment=_uses_environment_keys(chosen))
        found.profile, found.error, found.profiles = name, str(exc), profiles
        return found
    return SignIn(OK, profile=name, account=identity.get("Account", ""), who=identity.get("Arn", ""))


class SignInDesk:
    """
    The server's sign-in as last checked, one check at a time.
    """

    def __init__(self, runner: ReportRunner):
        self.runner = runner
        self._lock = threading.Lock()
        self._last: SignIn | None = None

    def check(self) -> SignIn:
        """
        The sign-in now. One that works after it didn't makes the runner forget the Views made without it.
        """
        with self._lock:
            return self._check()

    def _check(self) -> SignIn:
        before, now = self._last, sign_in_of(self.runner.settings)
        if before and before.state not in WORKING and now.state in WORKING:
            self.runner.read_profile(self.runner.settings.profile)
        self._last = now
        return now

    def use(self, name: str) -> SignIn:
        """
        Reads with another profile from now on, when it signs in; else says what's wrong with it, and nothing changes.
        A LookupError when the server is signed in already, or there's no profile of that name.
        """
        with self._lock:
            current = self._last or self._check()
            if current.state in WORKING:
                raise LookupError("This server is signed in already. To read with another profile, start it with "
                                  f"aws-analyzer serve --profile {shlex.quote(name)}.")
            if name not in {profile.name for profile in current.profiles}:
                raise LookupError(f"There's no AWS profile called {name} on this machine.")
            found = sign_in_of(self.runner.settings_with(profile=name))
            if found.state in WORKING:
                self.runner.read_profile(name)
                self._last = found
            return found


def add_sign_in_routes(app: FastAPI, runner: ReportRunner, check_token: Callable[..., None]) -> None:
    """
    GET /api/sign-in: how the server stands with AWS. POST: read with another profile, when it isn't signed in (409
    when it is). Both answer the region too, since a profile can name one.
    """
    desk = SignInDesk(runner)

    def answer(found: SignIn) -> dict[str, Any]:
        return {**asdict(found), "region": region_shown(runner.settings)}

    @app.get("/api/sign-in", dependencies=[Depends(check_token)])
    def how_it_stands() -> dict[str, Any]:
        return answer(desk.check())

    @app.post("/api/sign-in", dependencies=[Depends(check_token)])
    def use_profile(asked: ProfileAsked) -> dict[str, Any]:
        try:
            return answer(desk.use(asked.profile))
        except LookupError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
