"""Build the drag-to-install image without a logged-in Finder or Apple Events."""

import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from dmgbuild import build_dmg
from ds_store import DSStore
from mac_alias import Alias

layout = json.loads(Path("installer/dmg-layout.json").read_text())
size = (layout["width"], layout["height"])
positions = {
    "DevHarbor.app": (layout["appX"], layout["iconY"]),
    "Applications": (layout["applicationsX"], layout["iconY"]),
}


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def verify(volume, arch):
    app = volume / "DevHarbor.app"
    check(app.is_dir() and not app.is_symlink(), "Missing application")
    total = sum(path.stat().st_size for path in app.rglob("*") if path.is_file())
    check(total <= 25_000_000 and not (app / "Contents/Frameworks").exists(),
          "Unexpected browser framework or app size")
    print(f"Installed {arch} bytes: {total}", flush=True)
    if "GITHUB_STEP_SUMMARY" in os.environ:
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
            print(f"Installed {arch} bytes {total}", file=summary)
    check(os.readlink(volume / "Applications") == "/Applications", "Invalid Applications link")
    check((volume / ".VolumeIcon.icns").read_bytes() == Path("dist/icon.icns").read_bytes(),
          "Missing volume icon")
    with DSStore.open(str(volume / ".DS_Store"), "r") as store:
        bounds = tuple(map(int, re.findall(r"\d+", store["."]["bwsp"]["WindowBounds"])))
        view = store["."]["icvp"]
        check(bounds[2:] == size, "Incorrect window size")
        check(store["."]["icvl"][1] == b"icnv", "Not in icon view")
        check(view["arrangeBy"] == "none" and view["iconSize"] == layout["iconSize"],
              "Finder might rearrange icons")
        for item, point in positions.items():
            check(store[item]["Iloc"] == point, f"Incorrect position of {item}")
        check(view["backgroundType"] == 2, "Background disabled")
        alias = Alias.from_bytes(view["backgroundImageAlias"])
        check(alias.target.filename == ".background.tiff", "Unresolved Finder background")
    background = volume / ".background.tiff"
    check(background.stat().st_size > 0, "Empty background")
    subprocess.run(["tiffutil", "-info", background], check=True)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", app], check=True)
    subprocess.run(["lipo", app / "Contents/MacOS/DevHarbor", "-verify_arch", arch], check=True)
    print(f"Mounted {arch} DMG: background, volume icon, {size}, {positions}, signature OK", flush=True)
    if os.environ.get("GITHUB_ACTIONS") == "true":
        # Reproduce a drag to a writable destination and test the resulting app.
        with tempfile.TemporaryDirectory(prefix="DevHarbor install ") as target:
            installed = Path(target) / app.name
            subprocess.run(["ditto", app, installed], check=True)
            subprocess.run(["node", "installer/smoke.mjs", installed / "Contents/MacOS/DevHarbor"],
                           check=True)


def main(app, output, arch):
    settings = {
        "format": "UDZO",
        "filesystem": "HFS+",
        "files": [app],
        "symlinks": {"Applications": "/Applications"},
        "icon": "dist/icon.icns",
        "background": "build/dmg/harbor.png",
        "window_rect": ((120, 110), size),
        "icon_locations": positions,
        "icon_size": layout["iconSize"],
        "text_size": 14,
        "arrange_by": None,
        "show_toolbar": False,
        "show_sidebar": False,
        "show_status_bar": False,
        "default_view": "icon-view",
    }
    build_dmg(output, "DevHarbor", settings=settings, lookForHiDPI=True)
    subprocess.run(["hdiutil", "verify", output], check=True)
    attached = plistlib.loads(subprocess.check_output(
        ["hdiutil", "attach", "-readonly", "-nobrowse", "-noautoopen", "-plist", output]
    ))["system-entities"]
    try:
        volume = next(Path(item["mount-point"]) for item in attached if "mount-point" in item)
        verify(volume, arch)
    finally:
        subprocess.run(["hdiutil", "detach", attached[0]["dev-entry"]], check=True)


if __name__ == "__main__":
    main(*sys.argv[1:])
