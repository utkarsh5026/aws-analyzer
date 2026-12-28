import os
import sys
from collections.abc import Iterator

import botocore.session
import pytest
from botocore.loaders import Loader

# Import the analyzers the way an installed notebook does: `from aws_analyzer import s3`, from src/.
SRC = os.path.join(os.path.dirname(__file__), "..", "src")
sys.path.insert(0, SRC)

# The analyzer modules, which only ever load as aws_analyzer.<name>. A copy loaded under its bare name too (`import
# s3`, from some other folder on sys.path) would have its own classes, and isinstance() between the two would fail.
MODULES = ("s3", "s3_explorer", "dynamodb", "bedrock_kb", "bedrock_chat", "sagemaker_env", "opensearch",
           "lambda_functions", "agent")

for name, value in {
    "AWS_ACCESS_KEY_ID": "testing",
    "AWS_SECRET_ACCESS_KEY": "testing",
    "AWS_SESSION_TOKEN": "testing",
    "AWS_DEFAULT_REGION": "us-east-1",
}.items():
    os.environ[name] = value
os.environ.pop("AWS_ANALYZER_TZ", None)  # reports show times in UTC unless a test picks a zone
os.environ.pop("AWS_ANALYZER_THEME", None)
os.environ["AWS_ANALYZER_HISTORY"] = "off"
os.environ["AWS_ANALYZER_MCP"] = "off"
os.environ["AWS_ANALYZER_SERVERS"] = "off"
os.environ["AWS_ANALYZER_WATCHES"] = "off"
os.environ["AWS_ANALYZER_COMMANDS"] = "off"
os.environ["AWS_ANALYZER_MODEL_FILE"] = "off"
os.environ["AWS_ANALYZER_LISTING_PROCESSES"] = "off"
AGENT_MODEL_SETTINGS = ("AWS_ANALYZER_AGENT_MODEL", "OPENAI_API_KEY", "OPENAI_BASE_URL", "ANTHROPIC_API_KEY",
                        "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT")
for name in AGENT_MODEL_SETTINGS:
    os.environ.pop(name, None)


_new_loader = botocore.session.create_loader
_SERVICE_MODELS: dict = {}


def _loader_with_shared_models(search_path_string: str | None = None) -> Loader:
    """
    A botocore loader that shares what it reads with every other one. botocore keeps the service definitions it parses
    per session (EC2's alone takes tens of MB), and the tests make thousands of sessions.
    """
    loader = _new_loader(search_path_string)
    if search_path_string is None:
        loader._cache = _SERVICE_MODELS
    return loader


botocore.session.create_loader = _loader_with_shared_models


@pytest.fixture(autouse=True)
def _no_widget_outlives_its_test() -> Iterator[None]:
    """
    Closes the widgets a test made. ipywidgets keeps every open one in a table of its own, and with it the window it's
    in, the window's analyzer and its AWS clients.
    """
    yield
    widgets = sys.modules.get("ipywidgets")
    if widgets is not None:
        widgets.Widget.close_all()


@pytest.fixture(autouse=True)
def _utc_and_the_default_theme_again():
    """
    A test that called set_timezone() or set_theme() leaves the next one in UTC and the default theme.
    """
    yield
    fmt = sys.modules.get("aws_analyzer._kit.fmt")
    if fmt is not None:  # a test that called set_timezone() leaves the next one in UTC
        fmt.set_timezone(None)
    themes = sys.modules.get("aws_analyzer._kit.themes")
    if themes is not None:
        themes.set_theme(None)


@pytest.fixture(autouse=True, scope="session")
def _one_copy_of_each_module():
    yield
    twins = sorted(name for name in MODULES if sys.modules.get(name) is not None)
    assert not twins, f"loaded outside the aws_analyzer package as well: {', '.join(twins)}"


@pytest.hookimpl(tryfirst=True)
def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    """
    Puts every test that uses the pyodide fixture in one xdist group, so with `pytest -n auto --dist loadgroup` they
    run on one worker and Pyodide's files are prepared once, not once per worker. It runs before xdist's own hook,
    which reads the groups into the tests' ids.
    """
    for item in items:
        if "pyodide" in getattr(item, "fixturenames", ()):
            item.add_marker(pytest.mark.xdist_group("pyodide"))
