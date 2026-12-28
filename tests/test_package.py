"""
The PyPI package (pyproject.toml, src/aws_analyzer/): the wheel ships every analyzer, and the package's names
resolve to their classes. CI's Package job also builds the real wheel and imports it with only boto3.
"""

import importlib
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "src" / "aws_analyzer"


def _modules() -> set[str]:
    """
    The package's modules users import, aws_analyzer.<name>: a file (s3.py) or a package of its own (agent/).
    """
    files = {p.stem for p in PACKAGE.glob("*.py")} | {p.parent.name for p in PACKAGE.glob("*/__init__.py")}
    return {name for name in files if not name.startswith("_")}


def test_wheel_ships_the_package_and_exports_every_analyzer():
    import tomllib
    config = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    wheel = config["tool"]["hatch"]["build"]["targets"]["wheel"]
    assert wheel["packages"] == ["src/aws_analyzer"]
    shipped = wheel["force-include"]
    demo_data = {source: target for source, target in shipped.items() if "/demo_data/" in target}
    assert all(target == f"aws_analyzer/server/demo_data/{Path(source).name}" for source, target in demo_data.items())
    assert {source: target for source, target in shipped.items() if source not in demo_data} == {"CHANGELOG.md": "aws_analyzer/server/CHANGELOG.md"}
    modules = _modules()
    init = (PACKAGE / "__init__.py").read_text(encoding="utf-8")
    listed = re.search(r"^_MODULES = \(([^)]*)\)", init, re.M | re.S)  # what `aws_analyzer.<module>` can load
    assert listed and set(re.findall(r'"(\w+)"', listed.group(1))) == modules


def _loaded() -> list[str]:
    return [name for name in sys.modules if name == "aws_analyzer" or name.startswith("aws_analyzer.")]


@pytest.fixture
def package(tmp_path, monkeypatch):
    """
    aws_analyzer laid out the way the wheel installs it, imported afresh from a temporary folder. The copy the
    other tests imported from src/ is put back afterwards, so their modules and classes stay the ones in use.
    """
    shutil.copytree(PACKAGE, tmp_path / "aws_analyzer", ignore=shutil.ignore_patterns("__pycache__"))
    saved = {name: sys.modules.pop(name) for name in _loaded()}
    monkeypatch.syspath_prepend(str(tmp_path))
    try:
        yield importlib.import_module("aws_analyzer")
    finally:
        for name in _loaded():
            del sys.modules[name]
        sys.modules.update(saved)


def test_package_exports_each_analyzer_and_view(package):
    assert re.fullmatch(r"\d+\.\d+\.\d+([ab]|rc)?\d*", package.__version__)
    assert _loaded() == ["aws_analyzer"]  # nothing else loads until it's used
    for name in package.__all__[1:]:
        value = getattr(package, name)
        assert value.__name__ == name
        home = f"aws_analyzer.{package._EXPORTS[name]}"  # a package's classes are in its modules (agent.view)
        assert value.__module__ == home or value.__module__.startswith(f"{home}.")
    assert set(package.__all__) <= set(dir(package))
    assert {"s3", "dynamodb", "bedrock_kb", "bedrock_chat", "sagemaker_env", "opensearch", "lambda_functions",
            "s3_explorer"} <= set(dir(package))
    assert package.s3.parse_size("10MB") == 10 * 1024**2
    with pytest.raises(AttributeError, match="no attribute 'nope'"):
        package.nope


def test_changelog_has_an_entry_for_this_version(package):
    # A release (see .claude/skills/release) moves CHANGELOG.md's Unreleased entries under the version it bumps to.
    changelog = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    assert re.search(r"^## \[Unreleased\]$", changelog, re.M)
    version = re.escape(package.__version__)
    assert re.search(rf"^## \[{version}\] - \d{{4}}-\d{{2}}-\d{{2}}$", changelog, re.M), (
        f"CHANGELOG.md has no '## [{package.__version__}] - <date>' entry; run release.py bump instead of editing "
        "__version__ by hand"
    )
    assert re.search(rf"^\[{version}\]: https://\S+$", changelog, re.M)


def test_explorer_builds_on_the_s3_installed_with_it(package):
    # The explorer is part of the s3 package; aws_analyzer.s3_explorer, where it was before, still has its names.
    assert package.s3.explorer.navigator._s3_module() is package.s3
    assert package.S3Explorer.__module__.startswith("aws_analyzer.s3.explorer")
    assert package.s3_explorer.S3Explorer is package.S3Explorer is package.s3.S3Explorer


# Modules a few analyzers share (SHARED in .claude/skills/check/rules.py) -> the analyzers that import them.
SHARED = {"_bedrock": {"bedrock_kb", "bedrock_chat", "agent"}}
ALIASES = {"s3_explorer": "s3"}


def test_each_analyzer_loads_alone():
    # Analyzers share code through aws_analyzer._kit (the Bedrock pair also through aws_analyzer._bedrock) and never
    # import each other, so importing one loads no other (s3_explorer, the explorer's old home, loads s3), and a
    # shared module loads no analyzer (ALIASES: a module kept where an analyzer was, and the analyzer it loads).
    modules = sorted(_modules())
    modules += sorted(module for module in SHARED
                      if (PACKAGE / f"{module}.py").exists() or (PACKAGE / module / "__init__.py").exists())
    for module in modules:
        code = f"import sys, aws_analyzer.{module}; print(*sorted(sys.modules))"
        loaded = subprocess.run([sys.executable, "-c", code], cwd=PACKAGE.parent, capture_output=True, text=True,
                                check=True).stdout.split()
        allowed = {module, "_kit", ALIASES.get(module, module)}
        allowed |= {shared for shared, users in SHARED.items() if module in users}
        others = {name.split(".")[1] for name in loaded if name.startswith("aws_analyzer.")} - allowed
        assert not others, f"importing aws_analyzer.{module} also loads {', '.join(sorted(others))}"


def test_the_tests_sessions_share_the_service_definitions_they_read():
    """
    tests/conftest.py makes botocore's loaders share one cache: without it the whole suite needs many GB of memory.
    """
    import boto3

    first, second = (boto3.Session().client("sqs", region_name="us-east-1") for _ in range(2))
    first_shape, second_shape = (client.meta.service_model._service_description for client in (first, second))
    assert first_shape is second_shape
