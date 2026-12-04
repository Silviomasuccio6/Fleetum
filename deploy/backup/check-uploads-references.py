#!/usr/bin/env python3
"""Check that the archive contains regular files for active local storage keys."""

import json
import sys
import tarfile


def read_references(lines, archive_root):
    expected = set()
    legacy_alternatives = set()
    invalid = 0
    for line in lines:
        key = json.loads(line)
        if not isinstance(key, str):
            invalid += 1
            continue
        key = key.replace("\\", "/")
        if not key or key.startswith("/") or ".." in key or "//" in key or "\0" in key:
            invalid += 1
            continue
        relative = key.removeprefix("uploads/")
        if not relative or relative == "uploads" or "." in relative.split("/") or relative.endswith("/"):
            invalid += 1
            continue
        expected.add(f"{archive_root}/{relative}")
        if relative != key:
            legacy_alternatives.add(f"{archive_root}/{key}")
    return expected, legacy_alternatives, invalid


def main():
    archive_path, archive_root = sys.argv[1:]
    try:
        expected, alternatives, invalid = read_references(sys.stdin, archive_root)
        missing = expected.copy()
        ambiguous = set()
        if expected:
            with tarfile.open(archive_path, "r|gz") as archive:
                for member in archive:
                    name = member.name.removeprefix("./").rstrip("/")
                    if member.isfile():
                        missing.discard(name)
                    if name in alternatives:
                        ambiguous.add(name)
    except (OSError, EOFError, ValueError, tarfile.TarError):
        print("could not compare active local references with the archive")
        return 2
    print(
        f"registered={len(expected)} missing={len(missing)} "
        f"invalid={invalid} ambiguous={len(ambiguous)}"
    )
    return 1 if missing or invalid or ambiguous else 0


if __name__ == "__main__":
    sys.exit(main())
