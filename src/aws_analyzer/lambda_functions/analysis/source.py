"""
A deployment package's source, read like a language server: which of its files are its own (source_files) and their
text (read_sources), where a Python name is defined and used (find_symbol_in), and a file's classes and functions with
their lines (file_outline). code_search.py searches it like grep. They read the .zip as code() downloads it, make no AWS calls, and run nothing in it:
Python is read with the ast module. A package is unzipped, decoded and parsed once (SourceIndex, source_index), so
the agent's searches and reads of the same code don't do that work again.
"""

from __future__ import annotations

import ast
import fnmatch
import itertools
import io
import posixpath
import re
import threading
import zipfile

from ..._kit.names import close_names
from ..._kit.text import _clip

from ..helpers import MB, runtime_family
from ..models import (
    CodePackage, CodeSymbol, FileOutline, Function, OutlineEntry, PackageSources, SymbolReport,
    SymbolUse,
)
from .package import _SECRET_FILE_RE, is_secret_file, read_package

_SOURCE_EXTENSIONS = frozenset(
    ".py .pyi .ipynb .js .mjs .cjs .jsx .ts .mts .cts .tsx .vue .rb .erb .go .java .kt .kts .scala .groovy .gradle "
    ".cs .fs .vb .cshtml .rs .php .pl .lua .swift .dart .ex .exs .clj .r .c .h .cc .cpp .hpp .json .jsonl .yaml .yml "
    ".toml .cfg .conf .ini .properties .xml .txt .md .sql .graphql .gql .proto .tf .hcl .sh .bash .ps1 .html .css "
    ".tmpl .tpl .j2 .jinja .jinja2 .mustache .hbs".split())

_LIBRARY_PATH_RE = re.compile(r"(^|/)(node_modules|site-packages|__pycache__|[^/]+\.(?:dist|egg)-info)/")

SOURCE_FILE_BYTES = 10 * MB

_READ_BYTES = 100 * MB

_BINARY_SNIFF = 8192

_TOP_LEVEL = "(module)"

_INDEXES_KEPT = 2

MOST_OUTLINE_ENTRIES = 1000

_SIGNATURE_CHARACTERS = 160

_ALIKE = 0.7

_MOST_SPELLINGS = 16


class SourceIndex:
    """
    A deployment package read for the code tools, each file's text decoded and each Python file's syntax tree parsed
    the first time it's asked for, and kept: searching or reading the same code again doesn't unzip, decode or parse
    it again. Safe to share between threads (the agent's tools run side by side).
    """

    def __init__(self, data: bytes):
        self.data = data
        self._archive = zipfile.ZipFile(io.BytesIO(data))
        self._lock = threading.Lock()
        self._texts: dict[str, str | None] = {}
        self._trees: dict[str, ast.Module | SyntaxError] = {}

    @property
    def has_files(self) -> bool:
        """
        Whether there's any file in it.
        """
        return bool(self._archive.namelist())

    def size(self, path: str) -> int:
        """
        The file's size unzipped, in bytes.
        """
        return self._archive.getinfo(path).file_size

    def text(self, path: str) -> str | None:
        """
        The file's text (UTF-8, anything else replaced), or None for a binary file.
        """
        with self._lock:
            if path in self._texts:
                return self._texts[path]
            raw = self._archive.read(path)
        text = None if b"\x00" in raw[:_BINARY_SNIFF] else raw.decode("utf-8", errors="replace")
        with self._lock:
            self._texts[path] = text
        return text

    def tree(self, path: str, text: str) -> ast.Module:
        """
        A Python file's syntax tree, from its text; raises the SyntaxError Python's parser gives, every time.
        """
        with self._lock:
            kept = self._trees.get(path)
        if kept is None:
            try:
                kept = ast.parse(text, filename=path)
            except SyntaxError as exc:
                kept = exc
            with self._lock:
                self._trees[path] = kept
        if isinstance(kept, SyntaxError):
            raise kept
        return kept


_indexes: dict[int, SourceIndex] = {}

_indexes_lock = threading.Lock()


def source_index(data: bytes | SourceIndex) -> SourceIndex:
    """
    The SourceIndex of a package's bytes: the same one for the same bytes object, so the analyzer's kept package is
    unzipped and parsed once however many times the agent searches it. The last _INDEXES_KEPT are kept, newest last.
    """
    if isinstance(data, SourceIndex):
        return data
    with _indexes_lock:
        kept = _indexes.pop(id(data), None)
        if kept is not None and kept.data is data:
            _indexes[id(data)] = kept
            return kept
    index = SourceIndex(data)
    with _indexes_lock:
        _indexes[id(data)] = index
        while len(_indexes) > _INDEXES_KEPT:
            del _indexes[next(iter(_indexes))]
    return index


def _package_bytes(data: bytes | SourceIndex | None) -> bytes | None:
    """
    The package's bytes, given them or their SourceIndex.
    """
    return data.data if isinstance(data, SourceIndex) else data


def _library_names(paths: list[str]) -> set[str]:
    """
    The top-level names of the libraries packed in a package, from their .dist-info / .egg-info folders:
    'requests-2.32.3.dist-info' -> 'requests'.
    """
    names = set()
    for path in paths:
        first = path.split("/")[0]
        if first.endswith((".dist-info", ".egg-info")):
            names.add(re.split(r"-\d", first.rsplit(".", 1)[0])[0].lower().replace("-", "_"))
    return names


def _is_library_file(path: str, libraries: set[str]) -> bool:
    """
    Whether a file in a package belongs to a library packed with it: under a folder (or a module) named after one of
    its .dist-info folders (`libraries`, from _library_names), or in node_modules, site-packages, __pycache__ or a
    .dist-info folder.
    """
    top = path.split("/")[0].removesuffix(".py").lower()
    return top in libraries or bool(_LIBRARY_PATH_RE.search(path))


def _is_source_file(path: str) -> bool:
    """
    Whether a file is text a person writes: .py, .js, .json, .yaml, ... (_SOURCE_EXTENSIONS).
    """
    return posixpath.splitext(path)[1].lower() in _SOURCE_EXTENSIONS


def source_files(pkg: CodePackage) -> list[str]:
    """
    A deployment package's own source files, the handler's first, then by folder depth and name: its text files
    (.py, .js, .json, .yaml, ...) outside the libraries packed with it (their .dist-info folders, node_modules,
    site-packages). Secrets files (.env, keys) aren't source and aren't listed.
    """
    paths = [f.path for f in pkg.files]
    libraries = _library_names(paths)
    own = [path for path in paths if _is_source_file(path) and not _is_library_file(path, libraries)]
    return sorted(own, key=lambda path: (path != pkg.handler_file, path.count("/"), path))


OWN = "own"
LIBRARY = "library"
SECRET = "secret"
OTHER = "other"


def file_kinds(pkg: CodePackage) -> dict[str, str]:
    """
    What each file in a deployment package is, by path: 'own' for its own source files (source_files()), 'library'
    for what a library packed with it holds, 'secret' for a file that looks like it holds secrets (never read), and
    'other' for the rest of its own files (pictures, binaries, data).
    """
    paths = [f.path for f in pkg.files]
    libraries = _library_names(paths)
    own = set(source_files(pkg))
    kinds = {}
    for path in paths:
        if is_secret_file(path):
            kinds[path] = SECRET
        elif path in own:
            kinds[path] = OWN
        elif _is_library_file(path, libraries):
            kinds[path] = LIBRARY
        else:
            kinds[path] = OTHER
    return kinds


def _path_matches(path: str, wanted: str) -> bool:
    """
    Whether a path in the package is what files= names: the path itself, a glob over the path or the file's name
    ('*.py', 'lib/*.js'), or a folder ('lib', 'lib/') holding it, in any case.
    """
    wanted = wanted.strip().lstrip("/")
    path, wanted = path.lower(), wanted.lower()
    if path == wanted or path.startswith(wanted.rstrip("/") + "/"):
        return True
    return fnmatch.fnmatchcase(path, wanted) or fnmatch.fnmatchcase(posixpath.basename(path), wanted)


def _chosen_files(pkg: CodePackage, files: str | None) -> list[str]:
    """
    The files a search reads: the package's own source files, or with files= (globs, folders or paths separated by
    commas) every file that matches, the libraries packed with it too, in source_files' order. Secrets files are
    never read.
    """
    if not files:
        return source_files(pkg)
    wanted = [part for part in files.split(",") if part.strip()]
    own = source_files(pkg)
    rest = sorted(f.path for f in pkg.files if f.path not in own)
    chosen = []
    for path in own + rest:
        if not _SECRET_FILE_RE.search(path) and any(_path_matches(path, w) for w in wanted):
            chosen.append(path)
    return chosen


def _read_texts(index: SourceIndex, paths: list[str]) -> tuple[dict[str, str], list[str]]:
    """
    The text of each path in the package, in order, and the files left out with why: a file over SOURCE_FILE_BYTES, a
    binary file, or what's past _READ_BYTES in all.
    """
    texts: dict[str, str] = {}
    skipped: list[str] = []
    total = 0
    for path in paths:
        size = index.size(path)
        if size > SOURCE_FILE_BYTES:
            skipped.append(f"{path}: {size / MB:.1f} MB, too big to read")
            continue
        if total + size > _READ_BYTES:
            skipped.append(f"{path} and what's after it: past {_READ_BYTES // MB} MB read")
            break
        text = index.text(path)
        if text is None:
            skipped.append(f"{path}: a binary file")
            continue
        texts[path] = text
        total += size
    return texts, skipped


def read_sources(fn: Function, data: bytes | SourceIndex | None, *, files: str | None = None) -> PackageSources:
    """
    The text of a deployment package's own source files (source_files()), or with files= (a glob such as '*.json',
    a folder or a path, several separated by commas) of every file that matches, the libraries packed with it too.
    Binary files, files over 10 MB and what's past 100 MB in all are left out with why; secrets files (.env, keys) are
    never read, and nothing is run.
    """
    pkg = read_package(fn, _package_bytes(data))
    sources = PackageSources(fn)
    if data is None or not pkg.files:
        sources.note = pkg.note or "The package holds no files."
        return sources
    sources.texts, sources.skipped = _read_texts(source_index(data), _chosen_files(pkg, files))
    return sources


def _module_name(path: str) -> str:
    """
    'app/store.py' -> 'app.store', 'app/__init__.py' -> 'app': the module a file is to an import.
    """
    module = path.removesuffix(".py").replace("/", ".")
    return module.removesuffix(".__init__")


def _definition_line(node: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef) -> str:
    """
    A definition's first line as written, without its body: 'def load(self, day, *, limit=100) -> list',
    'class Orders(Base)'.
    """
    if isinstance(node, ast.ClassDef):
        bases = [ast.unparse(base) for base in node.bases] + [ast.unparse(k) for k in node.keywords]
        return f"class {node.name}({', '.join(bases)})" if bases else f"class {node.name}"
    keyword = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
    returns = f" -> {ast.unparse(node.returns)}" if node.returns else ""
    return f"{keyword} {node.name}({ast.unparse(node.args)}){returns}"


class _NameFinder(ast.NodeVisitor):
    """
    Walks one file's syntax tree for a name: the definitions whose qualified name ends with `wanted` and the lines
    that call, import or refer to its last part, each with the function or class it's in.
    """

    def __init__(self, path: str, lines: list[str], wanted: str):
        self.path, self.lines, self.wanted = path, lines, wanted
        self.last = wanted.rsplit(".", 1)[-1]
        self.module = _module_name(path)
        self.scopes: list[tuple[str, str]] = []
        self.definitions: list[CodeSymbol] = []
        self.uses: list[SymbolUse] = []
        self._called: set[int] = set()

    def _qualname(self, name: str) -> str:
        return ".".join([scope for scope, _ in self.scopes] + [name])

    def _is_wanted(self, qualname: str) -> bool:
        """
        Whether a definition is the one asked for: its last part is, and so is what's before it when the name has
        one ('Orders.load' is load in class Orders; 'store.load_orders' is load_orders in store.py).
        """
        if "." not in self.wanted:
            return qualname.rsplit(".", 1)[-1] == self.wanted
        full = f"{self.module}.{qualname}"
        return qualname == self.wanted or full == self.wanted or full.endswith("." + self.wanted)

    def _text(self, line: int) -> str:
        return self.lines[line - 1].strip() if 0 < line <= len(self.lines) else ""

    def _within(self) -> str:
        return ".".join(scope for scope, _ in self.scopes) or _TOP_LEVEL

    def _use(self, node: ast.AST, kind: str) -> None:
        self.uses.append(SymbolUse(self.path, node.lineno, self._text(node.lineno), kind, self._within()))

    def _define(self, node: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef, kind: str) -> None:
        qualname = self._qualname(node.name)
        if self._is_wanted(qualname):
            doc = (ast.get_docstring(node) or "").strip().splitlines()
            self.definitions.append(CodeSymbol(
                qualname, kind, self.path, node.lineno, node.end_lineno or node.lineno, _definition_line(node),
                [f"@{ast.unparse(d)}" for d in node.decorator_list], doc[0] if doc else ""))
        self.scopes.append((node.name, kind))
        self.generic_visit(node)
        self.scopes.pop()

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        self._define(node, "method" if self.scopes and self.scopes[-1][1] == "class" else "function")

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        self._define(node, "method" if self.scopes and self.scopes[-1][1] == "class" else "function")

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        self._define(node, "class")

    def _assigned(self, targets: list[ast.expr], node: ast.stmt) -> None:
        """
        A module- or class-level assignment to the name is a definition of it (a constant, a client, a table).
        """
        in_function = any(kind != "class" for _, kind in self.scopes)
        for target in targets:
            if isinstance(target, ast.Name) and not in_function and self._is_wanted(self._qualname(target.id)):
                self.definitions.append(CodeSymbol(
                    self._qualname(target.id), "variable", self.path, node.lineno, node.end_lineno or node.lineno,
                    _clip(self._text(node.lineno), 120)))

    def visit_Assign(self, node: ast.Assign) -> None:
        self._assigned(node.targets, node)
        self.generic_visit(node)

    def visit_AnnAssign(self, node: ast.AnnAssign) -> None:
        self._assigned([node.target], node)
        self.generic_visit(node)

    def visit_Call(self, node: ast.Call) -> None:
        func = node.func
        name = func.id if isinstance(func, ast.Name) else func.attr if isinstance(func, ast.Attribute) else None
        if name == self.last:
            self._use(node, "call")
            self._called.add(id(func))
        self.generic_visit(node)

    def visit_Name(self, node: ast.Name) -> None:
        if node.id == self.last and isinstance(node.ctx, ast.Load) and id(node) not in self._called:
            self._use(node, "reference")

    def visit_Attribute(self, node: ast.Attribute) -> None:
        if node.attr == self.last and isinstance(node.ctx, ast.Load) and id(node) not in self._called:
            self._use(node, "reference")
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        if any(alias.name == self.last for alias in node.names):
            self._use(node, "import")

    def visit_Import(self, node: ast.Import) -> None:
        if any(alias.name.rsplit(".", 1)[-1] == self.last for alias in node.names):
            self._use(node, "import")


class _Names(ast.NodeVisitor):
    """
    Every name a syntax tree defines, imports or uses.
    """

    def __init__(self) -> None:
        self.found: set[str] = set()

    def generic_visit(self, node: ast.AST) -> None:
        for part in ("name", "id", "attr"):
            name = getattr(node, part, None)
            if isinstance(name, str):
                self.found.add(name.rsplit(".", 1)[-1])
        super().generic_visit(node)


def _look_up(report: SymbolReport, trees: dict[str, tuple[ast.Module, list[str]]], limit: int) -> bool:
    """
    Fills in where the report's name is defined and used across the files' syntax trees; whether it's anywhere.
    """
    for path, (tree, lines) in trees.items():
        finder = _NameFinder(path, lines, report.name)
        finder.visit(tree)
        report.definitions.extend(finder.definitions)
        report.total_uses += len(finder.uses)
        report.uses.extend(finder.uses[: max(0, limit - len(report.uses))])
    return bool(report.definitions or report.uses)


def _spellings(name: str, known: set[str]) -> list[str]:
    """
    A dotted name's other spellings in the code, each part in any case: 'orders.LOAD' -> ['Orders.load', 'orders.load']
    where the code has both Orders and orders. At most _MOST_SPELLINGS.
    """
    by_lower: dict[str, list[str]] = {}
    for word in sorted(known):
        by_lower.setdefault(word.lower(), []).append(word)
    parts = [by_lower.get(part.lower(), []) for part in name.split(".")]
    spelled = (".".join(chosen) for chosen in itertools.product(*parts))
    return [each for each in itertools.islice(spelled, _MOST_SPELLINGS) if each != name]


def _python_files(pkg: CodePackage) -> list[str]:
    return [path for path in source_files(pkg) if path.endswith(".py")]


def check_symbol(name: str) -> None:
    """
    Raises a ValueError for what can't be a Python name, plain or dotted.
    """
    if not all(part.isidentifier() for part in name.strip().split(".")):
        raise ValueError(f"{name!r} isn't a Python name: give one like 'load_orders' or 'Orders.load'")


def find_symbol_in(fn: Function, data: bytes | SourceIndex | None, name: str, *, limit: int = 40) -> SymbolReport:
    """
    Where a Python name is defined in a deployment package and where it's used, like a language server's go to
    definition and find references: its definitions (functions, methods, classes and module-level names, each with
    its signature, decorators and the first line of its docstring) and the lines that call it, import it or refer
    to it, each with the function it's in. `name` is a name ('load_orders') or a dotted one ('Orders.load',
    'store.load_orders'), which a definition matches with its class or module; uses are matched by the last part
    alone, so a common name finds other things of that name too. Reads the package's own .py files with Python's
    ast module and runs nothing. A name that isn't there is looked for in any case (the report then holds the real one),
    and one nothing is called gives the closest names in did_you_mean. A runtime that isn't Python, or a container image, gives a note.
    """
    check_symbol(name)
    report = SymbolReport(fn, name.strip())
    if runtime_family(fn.runtime) != "python" and fn.package_type != "Image":
        report.note = (f"It runs {fn.runtime or 'a custom runtime'}, and finding where a name is defined reads Python "
                       "code: search the code for the name instead.")
        return report
    pkg = read_package(fn, _package_bytes(data))
    if data is None or not pkg.files:
        report.note = pkg.note or "The package holds no files."
        return report
    index = source_index(data)
    texts, report.skipped = _read_texts(index, _python_files(pkg))
    trees: dict[str, tuple[ast.Module, list[str]]] = {}
    for path, text in texts.items():
        try:
            trees[path] = index.tree(path, text), text.splitlines()
        except SyntaxError as exc:
            report.skipped.append(f"{path}: Python can't read it (SyntaxError at line {exc.lineno})")
    report.files_read = len(trees)
    if _look_up(report, trees, limit):
        return report

    names = _Names()
    for tree, _ in trees.values():
        names.visit(tree)
    known = names.found | {_module_name(path).rsplit(".", 1)[-1] for path in trees}
    asked = report.name
    for spelling in _spellings(asked, known):
        report.name = spelling
        if _look_up(report, trees, limit):
            return report
    report.name = asked
    report.did_you_mean = close_names(asked.rsplit(".", 1)[-1], known, cutoff=_ALIKE)
    return report


_DEFINITION_PATTERNS = {
    ".py": re.compile(r"^(?P<indent>[ \t]*)(?P<kind>class|def|async def)\s+(?P<name>\w+)"),
    ".rb": re.compile(r"^(?P<indent>[ \t]*)(?P<kind>class|module|def)\s+(?P<name>[\w.:?!=]+)"),
    ".js": re.compile(
        r"^(?P<indent>[ \t]*)(?:export\s+(?:default\s+)?)?(?:"
        r"(?:(?:async|static|public|private|protected|override|get|set)\s+)*"
        r"(?!(?:if|for|while|switch|catch|with|return|function|super)\b)(?P<method>[\w$]+)\s*\([^()]*\)[^;=()]*\{\s*$|"
        r"(?:async\s+)?(?P<kind>function|class)\s*\*?\s*(?P<name>[\w$]+)"
        r"|(?:const|let|var)\s+(?P<arrow>[\w$]+)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>))"),
    ".go": re.compile(r"^(?P<indent>[ \t]*)(?:(?P<kind>func)\s+(?:\([^)]*\)\s*)?(?P<name>\w+)"
                      r"|type\s+(?P<arrow>\w+)\s+(?:struct|interface)\b)"),
    ".rs": re.compile(r"^(?P<indent>[ \t]*)(?:pub(?:\([^)]*\))?\s+)?(?:async\s+|unsafe\s+)*"
                      r"(?P<kind>fn|struct|enum|trait|impl|mod)\s+(?P<name>\w+)"),
    ".php": re.compile(r"^(?P<indent>[ \t]*)(?:(?:abstract|final|public|protected|private|static)\s+)*"
                       r"(?P<kind>function|class|interface|trait)\s+&?(?P<name>\w+)"),
    ".java": re.compile(
        r"^(?P<indent>[ \t]*)(?:(?:public|protected|private|internal|static|final|abstract|sealed|partial|async|override"
        r"|virtual|synchronized)\s+)*(?:(?P<kind>class|interface|enum|record|struct)\s+(?P<name>\w+)"
        r"|(?!(?:return|new|else|throw|await|case|using|import|package)\b)[\w<>\[\],.?]+\s+(?P<arrow>\w+)\s*\([^;]*$)"),
    ".kt": re.compile(r"^(?P<indent>[ \t]*)(?:(?:public|private|protected|internal|open|override|suspend|data|sealed"
                      r"|abstract|final|static|inline|case)\s+)*"
                      r"(?P<kind>fun|func|def|class|object|interface|trait|struct|enum)\s+(?P<name>\w+)"),
}

_FUNCTION_WORDS = ("def", "func", "fun", "fn")

_JS, _JAVA, _KOTLIN = ".js", ".java", ".kt"

_PATTERN_OF_EXTENSION = {
    ".py": ".py", ".rb": ".rb", ".go": ".go", ".rs": ".rs", ".php": ".php",
    **dict.fromkeys((".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx", ".vue"), _JS),
    **dict.fromkeys((".java", ".cs", ".groovy"), _JAVA), **dict.fromkeys((".kt", ".kts", ".scala", ".swift"), _KOTLIN),
}


def definition_pattern(path: str) -> re.Pattern[str] | None:
    """
    The pattern a definition's first line matches in this file's language, or None for a language it doesn't know.
    """
    return _DEFINITION_PATTERNS.get(_PATTERN_OF_EXTENSION.get(posixpath.splitext(path)[1].lower(), ""))


def _python_entries(body: list[ast.stmt], depth: int, in_class: bool) -> list[OutlineEntry]:
    """
    The classes and functions of a module's or class's body, each class followed by its own, in order. Functions
    defined inside functions are left out: an outline is for finding where to read.
    """
    entries = []
    for node in body:
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            continue
        if isinstance(node, ast.ClassDef):
            kind = "class"
        else:
            kind = "method" if in_class else "function"
        signature = _clip(_definition_line(node), _SIGNATURE_CHARACTERS)
        entries.append(OutlineEntry(kind, node.lineno, node.end_lineno or node.lineno, depth, signature))
        if isinstance(node, ast.ClassDef):
            entries.extend(_python_entries(node.body, depth + 1, in_class=True))
    return entries


def _pattern_entries(lines: list[str], pattern: re.Pattern[str]) -> list[OutlineEntry]:
    """
    The definitions a pattern finds line by line, where a file can't be parsed: where each starts, nested when it's
    indented.
    """
    entries = []
    for number, line in enumerate(lines, 1):
        match = pattern.match(line)
        if not match:
            continue
        kind = match["kind"].split()[-1] if match["kind"] else "function"
        kind = "function" if kind in _FUNCTION_WORDS else kind
        depth = 1 if match["indent"] else 0
        entries.append(OutlineEntry(kind, number, number, depth, _clip(line.strip(), _SIGNATURE_CHARACTERS)))
    return entries


def file_outline(path: str, text: str, *, tree: ast.Module | None = None) -> FileOutline:
    """
    A file's outline, like an editor's: its classes, functions and methods in order, each with the lines it spans
    and its first line without its body, so a reader can jump to the part it needs instead of reading the file from
    the top. Python is read with the ast module (tree= one already parsed); other languages (JavaScript,
    TypeScript, Go, Java, C#, ...), and Python that doesn't parse, by pattern, which finds where each definition starts. Keeps the first
    MOST_OUTLINE_ENTRIES. Nothing is run.
    """
    lines = text.splitlines()
    outline = FileOutline(path, len(lines))
    extension = posixpath.splitext(path)[1].lower()
    if extension == ".py":
        try:
            parsed = tree or ast.parse(text, filename=path)
            outline.entries, outline.read_by = _python_entries(parsed.body, 0, in_class=False), "ast"
        except SyntaxError as exc:
            outline.note = f"Python can't parse it (SyntaxError at line {exc.lineno}), so it was read by pattern."
    pattern = definition_pattern(path)
    if not outline.read_by and pattern is not None:
        outline.entries, outline.read_by = _pattern_entries(lines, pattern), "pattern"
    if not outline.read_by:
        outline.note = "Outlines are for code: Python, JavaScript, TypeScript, Go, Java, C#, Kotlin, Rust, Ruby or PHP."
    elif not outline.entries:
        outline.note = "It defines no classes or functions."
    if len(outline.entries) > MOST_OUTLINE_ENTRIES:
        outline.note = (f"The first {MOST_OUTLINE_ENTRIES:,} of {len(outline.entries):,} definitions: find the "
                        "others by name.")
        outline.entries = outline.entries[:MOST_OUTLINE_ENTRIES]
    return outline
