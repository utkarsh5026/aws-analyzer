"""
Answers to what someone asks next on an API's page, pure, for Nim to give beside each tab's verdict: what an error means and
whose side it's on, what to fix first, whether a change is really to blame, what's safe to press. Each is a sentence
that answers the question, then the facts it rests on. A question the facts can't answer gets no answer (None), so the
page doesn't offer it. Why its calls fail, and whether that's serious, is failure_answers.py's.
"""

from __future__ import annotations

from ..._kit.answers import QuickAnswer
from ..._kit.fmt import _plural
from ..models import Call, Route, Stage
from ..setup_models import ApiSetup
from .changes import ADDED, DEPLOYED, ChangeEvent, RouteChange
from .checkup import CheckedRoute, COLUMNS, WHO
from .gates import ABOUT, ANSWER, BAD, GateStep, NAMES, WARN
from .reasons import IT, LIKELY, NO
from .setup import deploy_command
from .testing import identity_field, may_send, send_method, wants_token
from .why import WhyAnswer


def _means_answer(answer: WhyAnswer) -> QuickAnswer | None:
    if not answer.means:
        return None
    return QuickAnswer("What does this error mean?", answer.means)


def _whose_answer(answer: WhyAnswer) -> QuickAnswer | None:
    if not answer.whose:
        return None
    first = answer.reasons[0] if answer.reasons else None
    points = [f"Here: {first.title[0].lower()}{first.title[1:]}."] if first and first.state in (IT, LIKELY) else []
    return QuickAnswer("Is it the caller, or us?", answer.whose, points)


def _fix_answer(answer: WhyAnswer) -> QuickAnswer | None:
    found = [reason for reason in answer.reasons if reason.state in (IT, LIKELY)]
    if not found:
        return None
    first = found[0]
    points = [first.why]
    if first.command:
        points.append("The command under the reason does it. I never run it: copy it into a terminal when you're ready.")
    return QuickAnswer("What do I do now?", first.title, points, "warn" if first.state == LIKELY else "bad")


def _ruled_out_answer(answer: WhyAnswer) -> QuickAnswer | None:
    out = [reason for reason in answer.reasons if reason.state == NO]
    if not out:
        return None
    return QuickAnswer("What did you rule out?",
                       f"{_plural(len(out), 'reason')}, by reading the API's settings and its log.",
                       [f"{reason.title}: {reason.why}" for reason in out], "ok")


def why_answers(answer: WhyAnswer) -> list[QuickAnswer | None]:
    """
    What someone asks once they know, or don't yet, why a call failed.
    """
    return [_means_answer(answer), _fix_answer(answer), _whose_answer(answer), _ruled_out_answer(answer)]


def gate_answers(steps: list[GateStep], calls: list[Call]) -> list[QuickAnswer | None]:
    """
    What someone asks about where an API's calls stop.
    """
    stopped = [step for step in steps if step.stopped and step.key != ANSWER]
    journey = QuickAnswer("What happens to a call?", "Every call goes through six gates, always in this order.",
                          [f"{NAMES[key]}: {about}" for key, about in ABOUT.items()])
    if not calls or not stopped:
        return [journey]
    worst = max(stopped, key=lambda step: step.stopped)
    where = QuickAnswer("Where do calls stop?", f"Most of the ones that fail stop at the {worst.name.lower()} gate: "
                        f"{worst.words}, of {_plural(len(calls), 'call')}.",
                        [ABOUT[worst.key], *(f"{step.name}: {step.words}." for step in stopped if step is not worst)],
                        "bad" if worst.state == BAD else "warn")
    return [where, journey]


def _first_fix_answer(checked: list[CheckedRoute]) -> QuickAnswer | None:
    for state in (BAD, WARN):
        for each in checked:
            check = next((check for check in each.checks if check.state == state), None)
            if check is None:
                continue
            points = [check.about]
            if check.command:
                points.append("Its command is in the panel beside the table, ready to copy.")
            return QuickAnswer("What should I fix first?",
                               f"{each.route}: {check.words}.", points, "bad" if state == BAD else "warn")
    return None


def _open_answer(checked: list[CheckedRoute]) -> QuickAnswer | None:
    place = next(index for index, column in enumerate(COLUMNS) if column.key == WHO)
    wide = [each.route for each in checked if each.checks[place].state == WARN]
    if not checked:
        return None
    if not wide:
        return QuickAnswer("Can anyone get in?", "No: every route that reaches a backend asks who's calling.", [], "ok")
    return QuickAnswer("Can anyone get in?", f"Yes, through {_plural(len(wide), 'route')}: {', '.join(wide[:4])}.",
                       ["Fine for something public. If it isn't meant to be, give it an authorizer."], "warn")


def checkup_answers(checked: list[CheckedRoute]) -> list[QuickAnswer | None]:
    """
    What someone asks once every route is checked.
    """
    how = QuickAnswer("How do you know, without calling it?",
                      "I read how the API is set up, and follow each route through it.",
                      ["What the stage serves, each function's policy and its time limit, and the headers on API Gateway's own "
                       "errors decide most failures before a call is made.",
                       "What I can't see is your code. The safe tests call the routes that only read, to check the rest."])
    return [_first_fix_answer(checked), _open_answer(checked), how]


def _blame_answer(events: list[ChangeEvent]) -> QuickAnswer | None:
    suspect = next((event for event in events if event.is_suspect), None)
    if suspect is None:
        return None
    what = "that deployment" if suspect.kind == DEPLOYED else suspect.function
    points = ["Errors a day come from CloudWatch, so I know the day they began and not the minute.",
              "To be sure: read its newest errors and see whether they come from what changed. Going back to the version "
              "before is the quickest way to stop them."]
    return QuickAnswer("Is that change really to blame?",
                       f"Probably. Nothing else changed as close to the day errors began as {what}.",
                       points, "warn")


def _deploy_answer(setup: ApiSetup, waiting: list[RouteChange]) -> QuickAnswer | None:
    if not waiting or setup.stage is None:
        return None
    risky = [change.route for change in waiting if change.kind != ADDED]
    points = [f"{change.route}: {change.means}" for change in waiting if change.kind != ADDED]
    points.append(f"When you're ready: {deploy_command(setup.api, setup.stage.name)}. I never run it.")
    goes = f"{_plural(len(waiting), 'edit')} go{'es' if len(waiting) == 1 else ''} live at once"
    behaves = f", and {_plural(len(risky), 'route')} that callers already use will behave differently" if risky else ""
    return QuickAnswer("What happens if I deploy?", f"{goes}{behaves}.", points, "warn" if risky else "ok")


def changes_answers(setup: ApiSetup, events: list[ChangeEvent], waiting: list[RouteChange]) -> list[QuickAnswer | None]:
    """
    What someone asks about what changed.
    """
    draft = QuickAnswer("Why isn't my edit live?", "A REST API keeps edits to itself until you deploy it to a stage.",
                        ["It's the most common surprise with API Gateway: the console shows your edit, and callers still get the "
                         "old API. Only a stage's own settings (its limits, its log) change at once."])
    return [_blame_answer(events), _deploy_answer(setup, waiting), None if setup.is_always_live else draft]


def send_answers(route: Route, stage: Stage | None) -> list[QuickAnswer | None]:
    """
    What someone asks before they send a test call.
    """
    method, name = send_method(route), stage.name if stage is not None else "the stage"
    if may_send(route):
        safe = QuickAnswer("Is it safe to press Send?", f"Yes. A {method} only asks for something, and I send it once.",
                           [f"It's a real call to {name}: it shows in the API's log, and its backend really runs.",
                            "What you paste here stays in this page. I never save it or write it to a log."], "ok")
    else:
        safe = QuickAnswer("Why won't you send it?", f"{method} can change real data, so I only check the way in.",
                           ["I read every gate from the settings and tell you whether the call would get through.",
                            "The curl command under it is ready to copy, for when you want to send it yourself."])
    return [safe, _token_answer(route)]


def _token_answer(route: Route) -> QuickAnswer | None:
    if wants_token(route):
        spot = identity_field(route)
        place = f"the {spot.name} header" if spot.place == "header" else f"{spot.name} in the address"
        return QuickAnswer("Where do I get a token?", "From wherever your app signs people in.",
                           [f"Open your app in a browser, sign in, and open the developer tools' Network tab. Pick a call to this "
                            f"API and copy what's in {place}.",
                            "Leave it empty to check that the door is locked: a 401 is then the right answer."])
    if route.auth_type == "AWS_IAM":
        return QuickAnswer("What do you sign it with?", "The AWS credentials aws-analyzer runs with.",
                           ["If their role may not call the route, you get a 403, which is about that role and not the route."])
    if route.api_key_required:
        return QuickAnswer("Where do I get an API key?",
                           "From the usage plan that covers this stage, in the API Gateway console.",
                           ["I never read a key's value, so you have to paste it."])
    return None

