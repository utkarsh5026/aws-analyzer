"""
Watch's routes: GET /api/watch the wall as it's known now (nothing is read from AWS to answer it, so the page asks
often), POST /api/watch {kind, name} watches one more thing, DELETE /api/watch?id= stops watching one. POST
/api/watch/waits {kind, name, wait, about} tells once when something of a thing is over ("Tell me when..."), watching it
too, and DELETE /api/watch/waits?id=&wait= takes that away. POST /api/watch/sets {name} saves the wall as a set, POST
/api/watch/sets/open {name} puts a set on it and DELETE /api/watch/sets?name= deletes one. Each answers the whole wall.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from botocore.exceptions import BotoCoreError, ClientError
from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel

from ..region import region_shown
from ..runner import ReportRunner
from .kinds import NotFound
from .store import WatchStore, watch_place, watches_path

_AWS_REFUSED = 502
_WALL_FULL = 409


class WatchAsked(BaseModel):
    """
    The thing to watch: its kind ('function') and its name.
    """

    kind: str
    name: str


class WaitAsked(WatchAsked):
    """
    What to tell about a thing once: which of its kind's waits, and what it's about besides the thing (an execution's
    ARN).
    """

    wait: str
    about: str = ""


class SetAsked(BaseModel):
    """
    A saved set, by its name.
    """

    name: str


class LazyWatcher:
    """
    The runner's Watcher, made the first time the wall is asked for: making one imports the watched services'
    analyzers. It's made anew once the server reads another region or profile, or is signed in at last: the old one
    holds another account's watches, or clients that can't sign in.
    """

    def __init__(self, runner: ReportRunner) -> None:
        self.runner = runner
        self._watcher: Any = None
        self._made_at = 0
        self._making = threading.Lock()

    def get(self) -> Any:
        """
        The watcher.
        """
        from .watcher import Watcher

        with self._making:
            if self._watcher is not None and self._made_at != self.runner.times_moved:
                self._watcher.stop()
                self._watcher = None
            if self._watcher is None:
                self._made_at = self.runner.times_moved
                store = WatchStore(watches_path(), watch_place(self.runner.settings))
                self._watcher = Watcher(self.runner, store, center=self.runner.center())
            return self._watcher

    def resume(self) -> None:
        """
        Goes on with what was watched when the server last ran, without waiting for a page to ask: on a thread of its
        own, since the analyzers are imported first. Nothing is made when nothing was watched, or no region is known
        to read.
        """
        if WatchStore(watches_path(), watch_place(self.runner.settings)).load() and region_shown(self.runner.settings):
            threading.Thread(target=lambda: self.get().resume(), name="aws-analyzer-watch-start", daemon=True).start()

    def stop(self) -> None:
        """
        Ends the watcher's thread, if there's one.
        """
        if self._watcher is not None:
            self._watcher.stop()


def _refusing(add: Callable[[], Any]) -> None:
    """
    Runs what adds to the wall, a refusal answered in words.
    """
    from .watcher import TooMany, refusal_words

    try:
        add()
    except TooMany as exc:
        raise HTTPException(status_code=_WALL_FULL, detail=str(exc)) from exc
    except NotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except (ClientError, BotoCoreError) as exc:
        raise HTTPException(status_code=_AWS_REFUSED, detail=refusal_words(exc)) from exc


def add_watch_routes(app: FastAPI, watcher: LazyWatcher, check_token: Callable[..., None]) -> None:
    """
    The wall, and adding to it and taking from it.
    """

    @app.get("/api/watch", dependencies=[Depends(check_token)])
    def wall() -> dict[str, Any]:
        return watcher.get().shown()

    @app.post("/api/watch", dependencies=[Depends(check_token)])
    def add(asked: WatchAsked) -> dict[str, Any]:
        watching = watcher.get()
        _refusing(lambda: watching.add(asked.kind, asked.name))
        return watching.shown()

    @app.delete("/api/watch", dependencies=[Depends(check_token)])
    def remove(id: str) -> dict[str, Any]:
        watcher.get().remove(id)
        return watcher.get().shown()

    @app.post("/api/watch/waits", dependencies=[Depends(check_token)])
    def tell_when(asked: WaitAsked) -> dict[str, Any]:
        watching = watcher.get()
        _refusing(lambda: watching.tell_when(asked.kind, asked.name, asked.wait, asked.about))
        return watching.shown()

    @app.delete("/api/watch/waits", dependencies=[Depends(check_token)])
    def forget_wait(id: str, wait: str) -> dict[str, Any]:
        watcher.get().forget_wait(id, wait)
        return watcher.get().shown()

    @app.post("/api/watch/sets", dependencies=[Depends(check_token)])
    def save_set(asked: SetAsked) -> dict[str, Any]:
        _refusing(lambda: watcher.get().save_set(asked.name))
        return watcher.get().shown()

    @app.post("/api/watch/sets/open", dependencies=[Depends(check_token)])
    def open_set(asked: SetAsked) -> dict[str, Any]:
        _refusing(lambda: watcher.get().open_set(asked.name))
        return watcher.get().shown()

    @app.delete("/api/watch/sets", dependencies=[Depends(check_token)])
    def forget_set(name: str) -> dict[str, Any]:
        watcher.get().forget_set(name)
        return watcher.get().shown()
