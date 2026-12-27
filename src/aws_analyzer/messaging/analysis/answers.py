"""
Answers to what someone asks next once a queue's, topic's or rule's page says something is wrong, pure: why, and
whether anything is lost. What decides the second is where a message goes when it can't be delivered or handled: a
queue keeps it until its retention runs out, a dead-letter queue catches it, and SNS and EventBridge, which keep
nothing themselves, drop it. All of it comes from the Overview already read; no message is ever received.
"""

from __future__ import annotations

from ..._kit.answers import SERIOUS, WHY, QuickAnswer
from ..._kit.days import over_days
from ..._kit.fmt import _plural
from ..helpers import agree, arn_name, seconds_words
from ..models import Consumer, Overview, Queue, Rule, Subscription, Target, Topic
from .commands import (
    delivery_logging_command, enable_rule_command, move_back_command, subscription_dlq_command, target_dlq_command,
)
from .region import _named, time_left
from .standing import (
    BEHIND, EXPIRING, FAILING, HOLDING, KEEPS_OUT, NO_ONE, OFF, PENDING, REFUSED, UNREAD, caught_from, kept_out,
    queue_standing, refusing, rule_standing, topic_standing,
)
from .story import fixes_for

WHY_FAILED = "Why did they fail?"
WHY_KEPT_OUT = "Why can't they get in?"
WHY_UNREAD = "Why aren't they read?"
WHY_BEHIND = "Why is it falling behind?"
WHY_NOTHING = "Why does nothing arrive?"
LOST = "Is anything lost?"

_NEW_DLQ = "<dlq-arn>"


def _paths_of(sender: Topic | Rule) -> list[Subscription | Target]:
    return list(sender.subscriptions) if isinstance(sender, Topic) else list(sender.targets)


def _arn_of(path: Subscription | Target) -> str:
    """
    Where a subscription or a rule's target delivers.
    """
    return path.endpoint if isinstance(path, Subscription) else path.arn


def _let_in(overview: Overview, thing: Queue | Topic | Rule) -> list[str]:
    """
    The command that lets the senders in, and what else keeps them out, when that's known.
    """
    fixes = fixes_for(overview, thing)
    if not fixes:
        return []
    fix = fixes[0]
    points = [f"Let {fix.sender} send to {fix.receiver}: {fix.command}."]
    return points + ([f"{fix.note[0].upper()}{fix.note[1:]}."] if fix.note else [])


def _source_reasons(source: Queue) -> list[str]:
    """
    How a queue's messages came to be set aside: who reads it, how many tries each gets, and a visibility timeout that
    hands a message out again before its reader is done.
    """
    readers = [consumer.function for consumer in source.consumers]
    who = _named(readers) if readers else f"Whatever reads {source.name}"
    points = []
    if source.redrive is not None:
        tries = _plural(source.redrive.max_receives, "time")
        points.append(f"{who} took each one from {source.name} {tries} and never finished it, so SQS set it aside.")
    hurried = next((c for c in source.consumers if c.timeout_s and source.visibility_s < c.timeout_s), None)
    if hurried is not None:
        points.append(f"{source.name} hands a message out again after {seconds_words(source.visibility_s)}, but "
                      f"{hurried.function} may take {seconds_words(hurried.timeout_s)}: a slow one uses up its tries "
                      "while it's still being worked on.")
    return points


def _held_why(overview: Overview, queue: Queue) -> QuickAnswer:
    """
    Why a dead-letter queue holds messages: their reader failed them, or a topic or rule couldn't deliver them.
    """
    sources = [q for q in overview.queues if q.name in queue.sources]
    senders = [name for name in caught_from(overview, queue) if name not in queue.sources]
    points = [point for source in sources for point in _source_reasons(source)]
    readers = list(dict.fromkeys(consumer.function for source in sources for consumer in source.consumers))
    if readers:
        points.append(f"The error itself is in the logs of {_named(readers)}: SQS doesn't record one.")
    if senders:
        points.append(f"{_named(senders)} {agree(len(senders), 'puts', 'put')} what it couldn't deliver here as well.")
    if not sources:
        return QuickAnswer(WHY_FAILED, "They couldn't be delivered where they were sent.", points, "bad")
    return QuickAnswer(WHY_FAILED, "Whatever reads them tried, and failed every time.", points, "bad")


def _held_lost(overview: Overview, queue: Queue) -> QuickAnswer:
    left = time_left(overview, queue)
    deadline = (f"The oldest is deleted in {seconds_words(left)}." if left is not None
                else f"Each is deleted {seconds_words(queue.retention_s)} after it was first sent.")
    points = [f"{queue.name} keeps {_plural(queue.messages, 'message')} for now. {deadline}"]
    if queue.sources:
        points.append("Fix what failed first, or they come straight back. Then send them round again: "
                      f"{move_back_command(queue.arn)}.")
    return QuickAnswer(SERIOUS, "Not lost yet, but the work they ask for hasn't been done.", points, "warn")


def _kept_out_answers(overview: Overview, queue: Queue) -> list[QuickAnswer]:
    """
    A queue whose policy or key turns its senders away: why, and what became of what they sent.
    """
    feeders = kept_out(overview, queue)
    names = _named([feeder.name for feeder in feeders])
    by_policy = any(feeder.allowed is False for feeder in feeders)
    headline = (f"{queue.name}'s policy doesn't let {names} send to it." if by_policy else
                f"{queue.name} is encrypted with a key that SNS and EventBridge can't use.")
    blocked = {feeder.arn for feeder in feeders}
    senders = [sender for sender in [*overview.topics, *overview.rules] if sender.arn in blocked]
    paths = [path for sender in senders for path in _paths_of(sender) if _arn_of(path) == queue.arn]
    why = QuickAnswer(WHY_KEPT_OUT, headline,
                      ["Nothing on the sender's side shows it: publishing works, and the delivery is refused after.",
                       *_let_in(overview, queue)], "bad")
    return [why, _delivery_lost(overview, paths)]


def _reader_off(consumers: list[Consumer]) -> QuickAnswer:
    off = consumers[0]
    return QuickAnswer(WHY_UNREAD, f"{off.function} is set to read it, but that trigger is switched off.",
                       ["Messages wait until it's back on: aws lambda update-event-source-mapping --uuid "
                        f"{off.uuid} --enabled."], "warn")


def _backlog_why(overview: Overview, queue: Queue, key: str) -> QuickAnswer:
    """
    Why messages wait: no reader, one that's off, or one that finishes fewer than arrive.
    """
    numbers = overview.queue_numbers.get(queue.arn)
    days = over_days(overview.days, overview.until)
    if key == OFF:
        return _reader_off(queue.consumers)
    if numbers is None or not numbers.received:
        return QuickAnswer(WHY_UNREAD, "Nothing reads it.",
                           [f"No Lambda function is set to, and nothing else took a message in {days}. Check that the "
                            "program that should is running."], "warn")
    points = [f"In {days}, {numbers.sent:,} came in and {numbers.deleted:,} were finished."]
    if numbers.received > numbers.deleted:
        again = numbers.received - numbers.deleted
        points.append(f"Messages were handed out {numbers.received:,} times, {again:,} more than were finished: those "
                      "failed or ran out of time, and went back in the queue.")
        points.append("Look for errors in whatever reads it before you add more readers.")
    else:
        points.append("Every message taken was finished, so nothing fails: its reader is too slow. Let more copies of "
                      "it run at once, or give each bigger batches.")
    if numbers.deleted >= numbers.sent:
        return QuickAnswer(WHY_UNREAD, "Its reader keeps up, but some messages are left behind.", points, "warn")
    return QuickAnswer(WHY_BEHIND, "Its reader finishes fewer messages than arrive.", points, "warn")


def _backlog_lost(overview: Overview, queue: Queue) -> QuickAnswer:
    left = time_left(overview, queue)
    if left is None:
        return QuickAnswer(LOST, "Not yet: a queue keeps what it can't hand over.",
                           [f"{queue.name} deletes a message {seconds_words(queue.retention_s)} after it was sent, "
                            "read or not."], "warn")
    return QuickAnswer(LOST, f"Not yet: the oldest message is deleted in {seconds_words(left)}.",
                       [f"{queue.name} deletes a message {seconds_words(queue.retention_s)} after it was sent, read or "
                        "not, and says nothing when it does."], "warn")


def queue_answers(overview: Overview, queue: Queue) -> list[QuickAnswer]:
    """
    What a queue's page answers when it holds failures, turns its senders away or isn't read in time; [] when it's fine.
    """
    key = queue_standing(overview, queue).key
    if key == KEEPS_OUT:
        return _kept_out_answers(overview, queue)
    if key == HOLDING:
        return [_held_why(overview, queue), _held_lost(overview, queue)]
    if key in (OFF, EXPIRING, UNREAD, BEHIND):
        return [_backlog_why(overview, queue, key), _backlog_lost(overview, queue)]
    return []


def _keep_next(overview: Overview, path: Subscription | Target) -> str:
    """
    The command that gives a subscription or target a dead-letter queue for what it can't deliver.
    """
    if isinstance(path, Subscription):
        return subscription_dlq_command(path.arn, _NEW_DLQ)
    rule = next(rule for rule in overview.rules if any(target is path for target in rule.targets))
    return target_dlq_command(rule.arn, path.id, path.arn, _NEW_DLQ)


def _delivery_lost(overview: Overview, paths: list[Subscription | Target]) -> QuickAnswer:
    """
    What became of what these deliveries couldn't hand over: kept in a dead-letter queue, or dropped.
    """
    unkept = [path for path in paths if not path.dlq_arn]
    if not unkept:
        kept = list(dict.fromkeys(arn_name(path.dlq_arn) for path in paths))
        return QuickAnswer(LOST, "No: what can't be delivered is set aside.",
                           [f"It goes to {_named(kept)}, where it waits to be sent again after a fix."], "warn")
    archives = _archives(overview, unkept)
    if archives:
        return QuickAnswer(LOST, "Probably not for good: the bus has an archive.",
                           [f"Nothing caught them when delivery failed, but the bus has an archive ({_named(archives)}), which "
                            "holds its events unless its own pattern leaves them out. Fix the delivery, then replay "
                            "the archive over the time it failed."], "warn")
    some = "" if len(unkept) == len(paths) else " in some places"
    return QuickAnswer(LOST, f"Yes: what can't be delivered is dropped{some}.",
                       ["The sender keeps no copy, and no dead-letter queue catches what fails.",
                        f"Keep the next ones in a queue (create it first): {_keep_next(overview, unkept[0])}."], "bad")


def _archives(overview: Overview, paths: list[Subscription | Target]) -> list[str]:
    """
    The archives that hold the events of these targets' buses; [] when any of the paths has none.
    """
    names: list[str] = []
    for path in paths:
        rule = next((r for r in overview.rules if any(target is path for target in r.targets)), None)
        bus = next((b for b in overview.buses if rule is not None and b.name == rule.bus), None)
        if bus is None or not bus.archives:
            return []
        names += bus.archives
    return list(dict.fromkeys(names))


def _refused_why(overview: Overview, sender: Topic | Rule, refused: list[str]) -> QuickAnswer:
    """
    Why a topic or rule can't deliver: the receiver's policy or key turns it away, or the receiver is gone.
    """
    points = _let_in(overview, sender) or [
        "Either it's gone, or it's encrypted with the key alias/aws/sqs, which SNS and EventBridge can't use: "
        "the findings below say which."]
    if len(refused) > 1:
        points.append(f"The same goes for {_named(refused[1:])}.")
    return QuickAnswer(WHY, f"{refused[0]} doesn't accept what it sends.", points, "bad")


def _failed_why(sender: Topic | Rule) -> QuickAnswer:
    """
    Why deliveries failed when no receiver's settings explain it: SNS can log the reason, EventBridge's dead-letter
    queue holds it.
    """
    if isinstance(sender, Rule):
        return QuickAnswer(WHY, "Its settings don't say: every target it has can receive.",
                           ["EventBridge writes the reason on each event it puts in a target's dead-letter queue "
                            "(ERROR_CODE and ERROR_MESSAGE), and nowhere else."], "warn")
    unlogged = [s.protocol for s in sender.subscriptions if s.protocol not in sender.logged]
    how = (f"Have SNS log the reason: {delivery_logging_command(sender.arn, unlogged[0])}." if unlogged else
           "Its delivery logs in CloudWatch Logs say why, one line per failure.")
    return QuickAnswer(WHY, "Its settings don't say: every subscriber it has can receive.", [how], "warn")


def _failing_answers(overview: Overview, sender: Topic | Rule) -> list[QuickAnswer]:
    refused = refusing(overview, sender)
    paths = _paths_of(sender)
    blocked = [path for path in paths if (path.target if isinstance(path, Subscription) else path.name) in refused]
    why = _refused_why(overview, sender, refused) if refused else _failed_why(sender)
    return [why, _delivery_lost(overview, blocked or paths)] if paths else [why]


def topic_answers(overview: Overview, topic: Topic) -> list[QuickAnswer]:
    """
    What a topic's page answers when it can't deliver, or has nobody to deliver to; [] when it's fine.
    """
    key = topic_standing(overview, topic).key
    if key in (FAILING, REFUSED):
        return _failing_answers(overview, topic)
    if key == PENDING:
        waiting = _named([s.target for s in topic.pending])
        return [QuickAnswer(LOST, f"Yes, for {waiting}: a subscription gets nothing until it's confirmed.",
                            ["SNS doesn't hold messages for it meanwhile, so what was published before that never "
                             "arrives.", "An email is confirmed with the link SNS sent, an HTTPS endpoint by answering "
                                         "SNS's SubscriptionConfirmation message."], "warn")]
    if key == NO_ONE:
        return [QuickAnswer(LOST, "Yes: every message published to it is gone.",
                            ["A topic hands messages on and keeps none. With no subscription, there's nobody to hand "
                             "them to."], "bad")]
    return []


def rule_answers(overview: Overview, rule: Rule) -> list[QuickAnswer]:
    """
    What a rule's page answers when it can't deliver, is off, or has no targets; [] when it's fine.
    """
    key = rule_standing(overview, rule).key
    if key in (FAILING, REFUSED):
        return _failing_answers(overview, rule)
    if key not in (OFF, NO_ONE):
        return []
    headline = "It's switched off." if key == OFF else "It has no targets to send to."
    fix = (f"If that's not on purpose, turn it on: {enable_rule_command(rule.arn)}." if key == OFF else
           "Add the queue, function or topic that should get its events.")
    return [QuickAnswer(WHY_NOTHING, headline, [fix], "warn"), _unsent_lost(overview, rule)]


def _unsent_lost(overview: Overview, rule: Rule) -> QuickAnswer:
    """
    What becomes of events a rule doesn't pass on: gone, unless its bus archives them. A schedule's never happen.
    """
    if rule.schedule:
        return QuickAnswer(LOST, "Those runs never happen.",
                           ["A schedule doesn't catch up on the times it missed."], "warn")
    bus = next((b for b in overview.buses if b.name == rule.bus), None)
    if bus is not None and bus.archives:
        return QuickAnswer(LOST, "Probably not for good: the bus has an archive.",
                           [f"{_named(bus.archives)} holds the bus's events unless its own pattern leaves them out, and can "
                            "replay them once the rule is on."], "warn")
    return QuickAnswer(LOST, "Yes: this rule won't see those events again.",
                       ["EventBridge passes an event on as it arrives and keeps none. Other rules that match it still "
                        "get it."], "warn")


def thing_answers(overview: Overview, thing: Queue | Topic | Rule) -> list[QuickAnswer]:
    """
    What a queue's, topic's or rule's page answers; [] when nothing is wrong with it.
    """
    if isinstance(thing, Queue):
        return queue_answers(overview, thing)
    return topic_answers(overview, thing) if isinstance(thing, Topic) else rule_answers(overview, thing)
