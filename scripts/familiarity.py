"""Familiarity scores for answer labels, from the open-source wordfreq dataset.

Reads a JSON array of strings on stdin and writes a JSON array of Zipf frequencies
(roughly 0–8; ~7 = "the", ~3 = rare words, 0 = unseen) on stdout, in the same order.
Run inside scripts/.venv (`npm run familiarity:setup`).
"""
import json
import sys

from wordfreq import zipf_frequency


def main() -> None:
    items = json.load(sys.stdin)
    out = [zipf_frequency(str(s), "en") for s in items]
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
