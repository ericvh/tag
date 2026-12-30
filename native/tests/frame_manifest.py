#!/usr/bin/env python3
"""Checks that an APK's manifest is one a Steam Frame will start.

    aapt2 dump xmltree --file AndroidManifest.xml game.apk > manifest.txt
    python3 frame_manifest.py manifest.txt

Lepton starts an <activity> in the LAUNCHER category and does not follow an <activity-alias>.
"""
import re
import sys


def parts(text):
    """Each activity and activity-alias, as (kind, the lines inside it)."""
    found, depth = [], None
    for line in text.splitlines():
        indent = len(line) - len(line.lstrip())
        tag = re.match(r"\s*E: ([\w-]+)", line)
        if tag and (depth is None or indent <= depth):
            depth = None
            if tag[1] in ("activity", "activity-alias"):
                depth = indent
                found.append((tag[1], []))
        if depth is not None:
            found[-1][1].append(line)
    return [(kind, "\n".join(lines)) for kind, lines in found]


def main():
    text = open(sys.argv[1], encoding="utf-8").read()
    game = [body for kind, body in parts(text) if kind == "activity" and "com.godot.game.GodotApp" in body]
    aliases = [body for kind, body in parts(text) if kind == "activity-alias"]
    checks = {
        "the game's activity is there": len(game) == 1,
        "it is a launcher": any("android.intent.category.LAUNCHER" in b for b in game),
        "it can be started from outside": any(re.search(r":exported\(0x[0-9a-f]+\)=(true|\(type 0x12\)0xffffffff)", b) for b in game),
        "it starts in VR": any("org.khronos.openxr.intent.category.IMMERSIVE_HMD" in b for b in game),
        "there is no second launcher": not any("android.intent.category.LAUNCHER" in b for b in aliases),
        "nothing of Meta's is in it": "com.oculus" not in text and "oculus.software" not in text,
    }
    for what, ok in checks.items():
        print("ok  " if ok else "FAIL", what)
    if not all(checks.values()):
        print(text)
        sys.exit(1)


main()
