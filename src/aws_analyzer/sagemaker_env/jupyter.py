"""
SageMakerAnalyzer's read of the Jupyter server on this machine: which notebooks are open, the kernel running each and
whether it's running a cell, from the server's own sessions list. It's a GET to the server this machine runs (its
address and token are in the runtime file the server writes when it starts), and changes nothing.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from .analysis.machine import parse_sessions
from .models import JupyterSessions

RUNTIME_FOLDER = "~/.local/share/jupyter/runtime"
_SERVER_FILES = ("jpserver-*.json", "nbserver-*.json")
_ASK_SECONDS = 2.0
_WEB_SCHEMES = ("http://", "https://")


class _JupyterReads:
    """
    The Jupyter server's sessions: jupyter_sessions() finds the server from its runtime file and asks it which
    notebooks have kernels. _jupyter_get is the hook tests and the demo replace.
    """

    def _runtime_folders(self) -> list[Path]:
        """
        Where Jupyter servers write their runtime files: $JUPYTER_RUNTIME_DIR on the real machine, then your
        Jupyter data folder's runtime folder.
        """
        folders = []
        given = os.environ.get("JUPYTER_RUNTIME_DIR", "")
        if given and self.root in ("", "/"):
            folders.append(Path(given))
        folders.append(self._real(RUNTIME_FOLDER))
        return folders

    def _server_files(self) -> list[Path]:
        """
        The Jupyter servers' runtime files, the newest first (a server that stopped badly can leave its file
        behind).
        """
        found: list[Path] = []
        for folder in self._runtime_folders():
            for pattern in _SERVER_FILES:
                found.extend(folder.glob(pattern))
        return sorted(found, key=lambda path: path.stat().st_mtime, reverse=True)

    def _is_running(self, pid: Any) -> bool:
        """
        Whether a process with this ID is running here (its /proc folder is there).
        """
        return isinstance(pid, int) and self._path(f"proc/{pid}").exists()

    def _jupyter_get(self, url: str, token: str) -> Any:
        """
        One GET to the Jupyter server, its token in the header Jupyter reads it from, the answer as JSON.
        """
        if not url.startswith(_WEB_SCHEMES):
            raise ValueError(f"{url!r} isn't a web address")
        request = urllib.request.Request(url, headers={"Authorization": f"token {token}"})
        with urllib.request.urlopen(request, timeout=_ASK_SECONDS) as answer:
            return json.loads(answer.read().decode("utf-8"))

    def _server_details(self) -> dict[str, Any] | None:
        """
        The running Jupyter server's runtime file (address, token, pid), or None when there's no server here.
        """
        details = []
        for path in self._server_files():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if isinstance(data, dict) and data.get("url"):
                details.append(data)
        running = [data for data in details if self._is_running(data.get("pid"))]
        if running:
            return running[0]
        return details[0] if details else None

    def jupyter_sessions(self) -> JupyterSessions:
        """
        The notebooks open in this machine's Jupyter server, each with its kernel and whether it's running a cell
        now. A server that can't be found or asked leaves the sessions empty and says why in `error`.
        """
        server = self._server_details()
        if server is None:
            return JupyterSessions(error="no Jupyter server's runtime file was found on this machine")
        address = str(server["url"]).rstrip("/")
        try:
            answer = self._jupyter_get(f"{address}/api/sessions", str(server.get("token") or ""))
        except (OSError, ValueError, urllib.error.URLError) as exc:
            return JupyterSessions(server=address, error=f"the Jupyter server at {address} didn't answer ({exc})")
        return JupyterSessions(parse_sessions(answer), server=address)
