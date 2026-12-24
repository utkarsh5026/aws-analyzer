"""
The parts of a connection map, whichever service draws one (a knowledge base's Connections tab, a bucket's Connected
to): each thing is a ConnectionNode saying what it is, what would stop if it went away and what opens it, and each
ConnectionWire is what one gives another. Data only, and pure.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class ConnectionFact:
    """
    One line about a thing on the map: 'Files' '44'. `code` for a value to read letter by letter (an ID, a field).
    """

    label: str
    value: str
    tone: str = ""
    code: bool = False


@dataclass
class Opening:
    """
    What a thing on the map opens: `kind` says which page ('bucket', 'store', 'function', 'queue', 'kb', a tab of a
    knowledge base's page as 'tab', the AWS console as 'console'), `target` which one, `options` where on it.
    """

    label: str
    kind: str
    target: str = ""
    options: dict[str, str] = field(default_factory=dict)


@dataclass
class ConnectionNode:
    """
    One thing on the map. `lane` is where it's drawn, `icon` its picture, `kind` what it is in words, `note` with its
    `tone` ('bad', 'warn', 'ok' or '') the few words under its name, `says` a sentence or two, `gone` what stops if
    it goes away ('' when that says nothing), and `users` the knowledge bases that rely on it, on the region's map.
    """

    key: str
    lane: str
    icon: str
    name: str
    kind: str
    says: str
    note: str = ""
    tone: str = ""
    facts: list[ConnectionFact] = field(default_factory=list)
    opens: list[Opening] = field(default_factory=list)
    gone: str = ""
    users: list[str] = field(default_factory=list)


@dataclass
class ConnectionWire:
    """
    What one thing gives another. `is_inside` for a thing that is part of the other (a field of the index): it's
    followed when a path lights up, but there's no wire to draw.
    """

    start: str
    end: str
    tone: str = ""
    is_inside: bool = False
