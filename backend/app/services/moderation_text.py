"""Finding a banned word in what somebody wrote.

People do not type a banned word the way a list spells it. They add diacritics, swap an alef
for another alef, stretch a letter with a tatweel, write it with a definite article, or use
a digit that looks like a letter. So both sides of the comparison are folded the same way
first, and then the folded word has to stand on its own: a banned word inside a longer word
is not the banned word, and normal conversation must not trip the filter.

Nothing here decides anything. It answers "which rules matched" and the caller applies the
rule's action.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

# Arabic diacritics and the tatweel, which carry no meaning for matching.
_DIACRITICS = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")
# The letters people write interchangeably.
_LETTER_FOLDS = {
    "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ٲ": "ا", "ٳ": "ا",
    "ى": "ي", "ئ": "ي", "ؤ": "و", "ة": "ه",
    "گ": "ك", "ک": "ك", "ی": "ي", "ﻻ": "لا",
}
# Digits and symbols used to look like letters.
_LOOKALIKES = {"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s"}
# A letter, in Arabic or Latin: what a word may not be glued to on either side.
_LETTER = r"\w\u0600-\u06FF"
# The article and the one-letter prefixes Arabic glues to a word.
_PREFIX = r"(?:ال|و|ف|ب|ك|ل)?"


def normalize(text: str) -> str:
    """Fold a piece of text to the form the list is compared in."""
    folded = unicodedata.normalize("NFKC", text or "").lower()
    folded = _DIACRITICS.sub("", folded)
    for source, target in _LETTER_FOLDS.items():
        folded = folded.replace(source, target)
    for source, target in _LOOKALIKES.items():
        folded = folded.replace(source, target)
    # Any run of whitespace, including the thin spaces people paste in, is one space.
    folded = re.sub(r"[\s\u00a0\u200b-\u200f]+", " ", folded).strip()
    return folded


@dataclass(frozen=True)
class Rule:
    word: str
    action: str


@dataclass(frozen=True)
class Match:
    word: str
    action: str
    found: str


def pattern_for(word: str) -> re.Pattern[str]:
    """A banned word as a matcher that refuses to match inside a longer word."""
    folded = normalize(word)
    if not folded:
        raise ValueError("an empty word matches everything")
    body = r"\s+".join(re.escape(part) for part in folded.split(" "))
    return re.compile(rf"(?<![{_LETTER}]){_PREFIX}{body}(?![{_LETTER}])")


def find_matches(text: str, rules: list[Rule]) -> list[Match]:
    """Every rule that matched, in the order the rules were given."""
    folded = normalize(text)
    if not folded:
        return []
    out: list[Match] = []
    for rule in rules:
        try:
            pattern = pattern_for(rule.word)
        except ValueError:
            continue
        found = pattern.search(folded)
        if found:
            out.append(Match(word=rule.word, action=rule.action, found=found.group(0)))
    return out


def worst(matches: list[Match]) -> str | None:
    """The strongest action among the matches: block beats review beats warn."""
    order = {"warn": 1, "review": 2, "block": 3}
    if not matches:
        return None
    return max((match.action for match in matches), key=lambda action: order.get(action, 0))
