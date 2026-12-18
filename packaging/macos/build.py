"""Package a new TGOL build and test a Beta 4 workspace upgrade on a native GitHub-hosted Mac."""
import argparse
from contextlib import contextmanager
from hashlib import file_digest
import json
import os
from pathlib import Path
import platform
import plistlib
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
NAME = "The Game of Life.app"
TARGET = Path("/Applications") / NAME
POSITIONS = {NAME: (136, 156), "Applications": (464, 156)}
RELEASE = {
    "arm64": ("arm64", "Apple-Silicon", "e4869e4062561b4360396449749d3d7096081c25ed1deea92182c4d6bade32ae"),
    "x64": ("x86_64", "Intel", "f7e3bd0ed8f8022ed8fecf09fbee4bc37825de8d047db8174e7e105b8ea840c3"),
}


def sha256(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def check_bundle(app, machine, version="0.1.0-beta.5"):
    contents = app / "Contents"
    info = plistlib.loads((contents / "Info.plist").read_bytes())
    resources = contents / "Resources"
    package = json.loads((resources / "app/package.json").read_text())
    if (info["CFBundleIdentifier"] != "io.tgol.privatealpha" or
            info["CFBundleExecutable"] != "Electron" or
            info["CFBundleDisplayName"] != NAME.removesuffix(".app") or
            info["CFBundleIconFile"] != "TGOL.icns" or "CFBundleURLTypes" in info or
            package["version"] != version or package["main"] != "desktop/main.cjs"):
        raise RuntimeError(f"Unexpected TGOL bundle: {app}")
    if sha256(resources / "TGOL.icns") != sha256(HERE.parents[1] / "native/macos/TGOL.icns"):
        raise RuntimeError("Missing or changed TGOL icon")
    binary = contents / "MacOS/Electron"
    arch = subprocess.check_output(["/usr/bin/lipo", "-archs", binary], text=True).strip()
    if arch != machine or not os.access(binary, os.X_OK):
        raise RuntimeError(f"Executable must contain only {machine}, got {arch}")
    subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", "--verbose", app], check=True)
    print(f"PASS {machine} bundle and existing ad-hoc signature at {app}", flush=True)


def manifest(app):
    # Compare every file and relative symlink, including Electron framework links.
    result = {}
    for item in app.rglob("*"):
        name = item.relative_to(app)
        if item.is_symlink():
            result[name] = ("link", os.readlink(item))
        elif item.is_file():
            result[name] = ("file", sha256(item))
        elif item.is_dir():
            result[name] = ("dir",)
        else:
            raise RuntimeError(f"Unexpected bundle entry {item}")
    return result


def make_image(image, app, label):
    from dmgbuild import build_dmg

    subprocess.run(["/usr/bin/swift", HERE / "background.swift", image.parent], check=True)
    build_dmg(str(image), "TGOL " + label.replace("-", " "), settings={
        "format": "UDZO",
        "filesystem": "HFS+",
        "files": [str(app)],
        "symlinks": {"Applications": "/Applications"},
        "icon": str(app / "Contents/Resources/TGOL.icns"),
        "background": str(image.parent / "install.png"),
        "icon_locations": POSITIONS,
        "icon_size": 108,
        "text_size": 13,
        "window_rect": ((130, 110), (600, 340)),
        "default_view": "icon-view",
    })
    subprocess.run(["/usr/bin/hdiutil", "verify", image], check=True)


def check_layout(mount):
    from ds_store import DSStore

    if os.readlink(mount / "Applications") != "/Applications":
        raise RuntimeError("The Applications shortcut is incorrect")
    if {item.name for item in mount.iterdir() if not item.name.startswith(".")} != set(POSITIONS):
        raise RuntimeError("Unexpected items visible in the disk image")
    with DSStore.open(str(mount / ".DS_Store"), "r") as layout:
        for name, position in POSITIONS.items():
            if layout[name]["Iloc"] != position:
                raise RuntimeError(f"Incorrect Finder position for {name}")
        if layout["."]["icvp"]["backgroundType"] != 2 or not (mount / ".background.tiff").is_file():
            raise RuntimeError("The Finder drag instructions are missing")
    print("PASS Finder layout, drag background and Applications link", flush=True)


@contextmanager
def install_from_image(image, machine, expected):
    # TARGET is fixed. mkdir fails on any existing app or link. Only remove our own copy.
    mount = image.parent / "mounted"
    mount.mkdir()
    TARGET.mkdir()
    try:
        subprocess.run(["/usr/bin/hdiutil", "attach", "-nobrowse", "-readonly",
                        "-mountpoint", mount, image], check=True)
        try:
            check_layout(mount)
            check_bundle(mount / NAME, machine)
            if manifest(mount / NAME) != expected:
                raise RuntimeError("The DMG changed the original ZIP bundle")
            subprocess.run(["/usr/bin/ditto", mount / NAME, TARGET], check=True)
        finally:
            subprocess.run(["/usr/bin/hdiutil", "detach", mount], check=True)
        check_bundle(TARGET, machine)
        if manifest(TARGET) != expected:
            raise RuntimeError("The installed copy differs from the ZIP bundle")
        print("PASS unmounted image, installed copy matches ZIP", flush=True)
        yield TARGET
    finally:
        shutil.rmtree(TARGET)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arch", choices=RELEASE)
    parser.add_argument("zip", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--previous", type=Path, required=True)
    args = parser.parse_args()
    machine, label, pin = RELEASE[args.arch]
    if args.zip.with_name("SHA256SUMS.txt").read_text().split() != [sha256(args.zip), args.zip.name]:
        raise SystemExit("New Mac package checksum mismatch")
    if sha256(args.previous) != pin:
        raise SystemExit(f"Expected the original v0.1.0-beta.4 {args.arch} ZIP")
    if (sys.platform != "darwin" or platform.machine() != machine or
            os.getenv("RUNNER_ARCH") != args.arch.upper() or
            os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted"):
        raise SystemExit(f"Installation test requires a disposable GitHub-hosted {machine} Mac")
    if not __debug__ or os.path.lexists(TARGET):
        raise SystemExit("Refusing to skip assertions or replace an existing app")

    from smoke import verify_install

    with tempfile.TemporaryDirectory(prefix="TGOL-image-") as temp:
        stage = Path(temp).resolve()
        app = stage / NAME
        image = stage / f"TGOL-{label}.dmg"
        subprocess.run(["/usr/bin/ditto", "-x", "-k", args.zip.resolve(), stage], check=True)
        check_bundle(app, machine)
        expected = manifest(app)
        make_image(image, app, label)
        previous = stage / "previous"
        previous.mkdir()
        subprocess.run(["/usr/bin/ditto", "-x", "-k", args.previous.resolve(), previous], check=True)
        check_bundle(previous / NAME, machine, "0.1.0-beta.4")
        verify_install(previous / NAME, lambda: install_from_image(image, machine, expected))

        # Never replace an existing artifact. Emit files only after all checks pass.
        args.output.mkdir(parents=True, exist_ok=True)
        digest = sha256(image)
        destination = args.output / image.name
        with destination.open("xb") as out, image.open("rb") as source:
            shutil.copyfileobj(source, out)
        if sha256(destination) != digest:
            raise RuntimeError("Output checksum mismatch")
        with (args.output / f"{image.stem}-SHA256.txt").open("x", encoding="ascii") as out:
            out.write(f"{digest}  {image.name}\n")
        print(f"Verified {digest}  {image.name} (ad-hoc app, no notarization)")


if __name__ == "__main__":
    main()
