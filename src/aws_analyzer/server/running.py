"""
The servers running on this machine, so `aws-analyzer url` can print a link again once `serve`'s own lines have
scrolled away under the request log. The link carries a token made fresh by each `serve`, so another process can't
work it out: `serve` writes it down instead, one small JSON file per server, <port>.json in servers/ in aws-analyzer's
cache folder ($XDG_CACHE_HOME, else ~/.cache), written to <name>.part then renamed, mode 0600 since the token is what
lets a browser in. `serve` removes its own file when it stops, and `url` removes the file of a server that's gone (one
killed without a chance to tidy up). Nothing else is ever removed. AWS_ANALYZER_SERVERS=off turns it off (the tests
do), and AWS_ANALYZER_SERVERS=<folder> keeps the files there.
"""

from __future__ import annotations

import json
import os
import socket
import sys
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

from .._kit.history import _OFF
from .._kit.local_files import sandbox_cache

SERVERS_ENV = "AWS_ANALYZER_SERVERS"
SERVERS_FOLDER = "servers"


@dataclass(frozen=True)
class RunningServer:
    """
    A server `serve` started: the link to open (`url`, through SageMaker's proxy there), the same on this machine
    (`local`), where it listens, its process, what it reads and when it started (ISO UTC).
    """

    url: str
    local: str
    host: str
    port: int
    pid: int
    region: str
    started: str

    @property
    def started_at(self) -> datetime | None:
        try:
            return datetime.fromisoformat(self.started)
        except ValueError:
            return None


def servers_folder() -> Path | None:
    """
    Where the running servers are written down: AWS_ANALYZER_SERVERS's folder, else servers/ in the cache folder;
    None when AWS_ANALYZER_SERVERS is off.
    """
    chosen = os.environ.get(SERVERS_ENV, "").strip()
    if chosen.lower() in _OFF:
        return None
    if chosen:
        return Path(chosen).expanduser()
    return Path(sandbox_cache()) / SERVERS_FOLDER


def _record_path(folder: Path, port: int) -> Path:
    return folder / f"{port}.json"


def record_server(server: RunningServer, folder: Path | None) -> Path | None:
    """
    Writes the server down for `url`, readable by this user only. Returns its file, or None when it's off or the
    folder can't be written (the server runs all the same).
    """
    if folder is None:
        return None
    path = _record_path(folder, server.port)
    part = path.with_name(f"{path.name}.part")
    try:
        folder.mkdir(parents=True, exist_ok=True)
        descriptor = os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as file:
            json.dump(asdict(server), file)
        os.replace(part, path)
    except OSError:
        return None
    return path


def forget_server(path: Path | None, pid: int) -> None:
    """
    Removes a server's file when it stops, only while it's still that process's (another server on the same port
    later may have written its own).
    """
    if path is None:
        return
    recorded = _read_record(path)
    if recorded is not None and recorded.pid != pid:
        return
    try:
        path.unlink()
    except OSError:
        return


def _read_record(path: Path) -> RunningServer | None:
    try:
        fields = json.loads(path.read_text(encoding="utf-8"))
        return RunningServer(**fields)
    except (OSError, ValueError, TypeError):
        return None


def _process_exists(pid: int) -> bool:
    """
    Whether a process with this ID is running. Signal 0 checks without sending anything on POSIX; on Windows,
    os.kill would end the process, so it isn't asked there and the port alone says.
    """
    if sys.platform == "win32":
        return True
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def _port_taken(host: str, port: int) -> bool:
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    address = "127.0.0.1" if host in ("0.0.0.0", "") else ("::1" if host == "::" else host)
    with socket.socket(family, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.5)
        return probe.connect_ex((address, port)) == 0


def is_alive(server: RunningServer) -> bool:
    """
    Whether the server written down still runs: its process is there and something answers on its port.
    """
    return _process_exists(server.pid) and _port_taken(server.host, server.port)


def running_servers(folder: Path | None) -> list[RunningServer]:
    """
    The servers still running, newest first. A file whose server is gone, or that can't be read, is removed.
    """
    if folder is None or not folder.is_dir():
        return []
    found = []
    for path in sorted(folder.glob("*.json")):
        server = _read_record(path)
        if server is not None and is_alive(server):
            found.append(server)
            continue
        try:
            path.unlink()
        except OSError:
            continue
    return sorted(found, key=lambda server: server.started, reverse=True)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
