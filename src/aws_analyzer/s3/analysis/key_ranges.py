"""
How a big listing is shared out between threads. S3 lists a folder a page at a time, each page starting where the
last one ended, so one listing can't go faster than one request after another. But keys come back in order, so the
keys of a folder can be cut into ranges (everything after one key, up to and including another) and each range listed
on its own thread at the same time. Pure: these work out where to cut, and the fan-out lister
(s3/analyzer/fan_out.py) does the listing.

Cuts are made in printable ASCII, from LOWEST (a space: keys rarely hold control characters) to HIGHEST; keys past
it stay in the open-ended range above every cut.
"""

from __future__ import annotations

from dataclasses import dataclass, field

LOWEST = 0x20
HIGHEST = 0x7F
DELIMITER = "/"
_CLASS_TOPS = ((ord("0"), ord("9")), (ord("A"), ord("Z")), (ord("a"), ord("z")))


@dataclass
class KeyRange:
    """
    The keys after `start_after` up to and including `end`; `end` None is every key after `start_after` (in the
    listing's prefix).
    """

    start_after: str
    end: str | None = None

    def holds(self, key: str) -> bool:
        """
        Whether a key the listing returned is this range's: past its end, the range after it has it.
        """
        return self.end is None or key <= self.end


def key_after(item: str, delimited: bool) -> str:
    """
    Where a listing has got to after `item`, for cutting what's left: a key itself, or past every key in a folder
    that a listing with the '/' delimiter returned as one entry ('raw/b/' -> 'raw/b0', since '0' follows '/').
    """
    if delimited and item.endswith(DELIMITER):
        return item[:-1] + chr(ord(DELIMITER) + 1)
    return item


@dataclass
class KeyAlphabet:
    """
    The characters a listing's keys use below its folder (the first `floor` characters), leaving out each file's extension ('0'-'9' and 'a'-'f' in
    a folder of uuid.json files), from a sample of each page: a cut made of them lands among keys, where half way
    across all of ASCII ('0e...' to '1' -> '0r') would land past every key.
    """

    floor: int = 0
    seen: set[str] = field(default_factory=set)

    def add(self, key: str) -> None:
        """
        Adds the characters of `key` past its folder, up to its extension.
        """
        stem = key[self.floor:]
        dot = stem.rfind(".")
        if dot > stem.rfind(DELIMITER) + 1:
            stem = stem[:dot]
        self.seen.update(stem)

    def between(self, low: int, high: int) -> list[str]:
        """
        The characters seen strictly between the codes `low` and `high`, in order.
        """
        return sorted(char for char in self.seen if low < ord(char) < high)


def varies_at(first: str, last: str) -> int | None:
    """
    Where the keys of one page start to differ ('part-00000' and 'part-00999' -> 7): the next pages are likely to
    differ one character before that, so that's where a cut of the open range above them is most even. None for a
    page of one key.
    """
    for position, (one, other) in enumerate(zip(first, last)):
        if one != other:
            return position
    return None if first == last else min(len(first), len(last))


def _class_top(char: str) -> int | None:
    """
    The last character of the kind `char` is (a digit -> '9', a lower-case letter -> 'z'), or None for another one.
    """
    code = ord(char)
    for low, high in _CLASS_TOPS:
        if low <= code <= high:
            return high
    return None


def _guess_cut(low: str, position: int) -> str | None:
    """
    A cut in the open range above `low` at `position`, half way between low's character there and the last of its
    kind ('part-00999' at 6 -> 'part-05'): keys that count up tend to stay digits, names letters.
    """
    if position >= len(low):
        return None
    top = _class_top(low[position])
    code = ord(low[position])
    if top is None or top <= code:
        return None
    return low[:position] + chr((code + top + 1) // 2)


def _middle_cut(low: str, high: str | None, floor: int, alphabet: KeyAlphabet | None = None) -> str | None:
    """
    The shortest key half way between `low` and `high` (None: past every ASCII key), character by character from
    `floor` on, so it stays in the listing's prefix. With an `alphabet`, only characters the keys use are tried, the
    middle one of those. None when there's no room between them.
    """
    head, bounded = low[:floor], high is not None
    if bounded and high[:floor] != head:  # type: ignore[index]
        bounded = False
    for position in range(floor, len(low) + 1):
        code = ord(low[position]) if position < len(low) else LOWEST - 1
        if bounded and position >= len(high):  # type: ignore[arg-type]
            return None
        top = ord(high[position]) if bounded else HIGHEST  # type: ignore[index]
        middle = _middle_char(code, top, alphabet.between(code, top) if alphabet else None)
        if middle is not None:
            return head + middle
        if position >= len(low):
            return None
        if bounded and top < code:
            return None
        bounded = bounded and top == code
        head += low[position]
    return None


def _middle_char(code: int, top: int, seen: list[str] | None) -> str | None:
    """
    The character half way between the codes `code` and `top` (both left out): the middle of those `seen`, when they're
    known, else half way across ASCII.
    """
    if seen is not None:
        return seen[len(seen) // 2] if seen else None
    return chr((code + top) // 2) if top - code >= 2 else None


def _counting_from(low: str, varies: int, floor: int) -> int:
    """
    Where the run of characters of one kind starts that leads up to `varies`, past any separators before it
    ('data/part-00999' varying at 12 -> 10, where '00999' starts; 'data/2026/01/12/...' varying at 13 -> 10, the
    month): the coarsest place keys that count up change.
    """
    position = min(varies, len(low)) - 1
    while position > floor and _class_top(low[position]) is None:
        position -= 1
    kind = _class_top(low[position]) if floor <= position < len(low) else None
    while position > floor and kind is not None and _class_top(low[position - 1]) == kind:
        position -= 1
    return max(position, floor)


def _counting_cut(low: str, high: str | None, *, varies: int, floor: int) -> str | None:
    """
    The coarsest cut where the keys count up that's still before `high`.
    """
    for position in range(_counting_from(low, varies, floor), min(varies, len(low))):
        cut = _guess_cut(low, position)
        if cut is not None and (high is None or cut < high):
            return cut
    return None


def split_key(
    low: str,
    high: str | None = None,
    *,
    floor: int = 0,
    varies: int | None = None,
    alphabet: KeyAlphabet | None = None,
) -> str | None:
    """
    Where to cut the range of keys after `low` up to `high` (None: open-ended) so two threads can list a half each: a
    key strictly after `low` and, when there's a high, before it. `floor` is the listing's prefix length, so the cut
    stays in its folder.

    `varies` (varies_at of the range's last page) says where one page's keys change. A cut past it would split what's
    left of a page, and come back empty, so there's none then. A range whose end is near is cut half way to it. One
    that's open-ended, or whose end is further off than where its keys count up, is cut there, as coarsely as that
    goes ('data/part-00999' -> 'data/part-5'), among keys of the same kind: half way to a far-off end mostly lands
    where there are no keys. None when there's no room to cut.

    With the `alphabet` of the keys listed so far, a cut half way is made only of characters they use, so it may be
    as fine as where a page varies: it lands among keys, not in a gap no key has.
    """
    middle = _middle_cut(low, high, floor, alphabet)
    if varies is None:
        return middle
    is_far = middle is None or len(middle) - 1 < _counting_from(low, varies, floor)
    if high is None or is_far:
        counted = _counting_cut(low, high, varies=varies, floor=floor)
        if counted is not None:
            return counted
    finest = varies + 1 if alphabet else varies
    is_within_a_page = middle is not None and len(middle) > finest
    return None if is_within_a_page else middle
