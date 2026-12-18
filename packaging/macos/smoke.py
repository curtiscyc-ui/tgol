"""Run only from build.py on a fresh disposable macOS runner."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from runpy import run_path
import subprocess
import sys
import tempfile
import time
from urllib.request import build_opener, ProxyHandler

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
sidebar = run_path(str(ROOT / "packaging/sidebar_checks.py"))
BINARY = "Contents/MacOS/Electron"
TITLE = "Fictional observatory open day"
spec = spec_from_file_location("desktop", ROOT / "scripts/smoke-portable-desktop.py")
desktop = module_from_spec(spec)
spec.loader.exec_module(desktop)


def seed_workspace(pw, portable, fixture):
    with (fixture / "portable.log").open("wb") as log:
        process, endpoint = desktop.launch(ROOT, portable / BINARY, fixture, log, packaged=True)
        try:
            page = desktop.read_page(pw.chromium.connect_over_cdp(endpoint))
            desktop.task_views(page, TITLE, create=True)
            sidebar["seed_archive"](page)
            deadline = time.monotonic() + 10
            while not desktop.workspace_has(fixture / "workspace.sqlite", TITLE):
                if time.monotonic() >= deadline:
                    raise RuntimeError("The ZIP app did not save the fictional task")
                time.sleep(.1)
        finally:
            desktop.stop(process)
    print("PASS ZIP app saved the task in the isolated workspace", flush=True)


def check_installed(pw, app, fixture, check_sidebar):
    # Use LaunchServices with the installed bundle path, never an ambiguous app name.
    port = desktop.available_port()
    endpoint = f"http://127.0.0.1:{port}"
    port_flag = f"--remote-debugging-port={port}"
    opener = build_opener(ProxyHandler({}))
    command = [
        "/usr/bin/open", "-n", "-W", "--env", f"TGOL_DESKTOP_TEST_DATA_DIR={fixture}",
        "--env", f"TMPDIR={fixture.parent}/", app, "--args", port_flag,
        "--remote-debugging-address=127.0.0.1",
    ]
    launch = subprocess.Popen(command)
    try:
        deadline = time.monotonic() + 40
        while True:
            if launch.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("LaunchServices could not start the installed app")
            try:
                with opener.open(endpoint + "/json/version", timeout=.5):
                    break
            except OSError:
                time.sleep(.2)
        commands = subprocess.check_output(["/bin/ps", "-axww", "-o", "command="], text=True)
        if not any(line.startswith(f"{app / BINARY} ") and port_flag in line.split()
                   for line in commands.splitlines()):
            raise RuntimeError("LaunchServices did not run the expected Applications executable")
        page = desktop.read_page(pw.chromium.connect_over_cdp(endpoint))
        try:
            desktop.task_views(page, TITLE)
            check_sidebar(page)
            if not desktop.workspace_has(fixture / "workspace.sqlite", TITLE):
                raise RuntimeError("The installed app lost the fictional task")
        finally:
            # In an isolated TGOL test profile, closing the last window quits Electron.
            page.evaluate("() => { setTimeout(() => window.close(), 150) }")
            launch.wait(timeout=20)
    finally:
        if launch.poll() is None:
            desktop.stop(launch)
    print("PASS LaunchServices opened the installed app and retained the ZIP workspace", flush=True)


def verify_install(portable, install):
    with tempfile.TemporaryDirectory(prefix="TGOL-Portable-QA-") as tmp, sync_playwright() as pw:
        fixture = Path(tmp).resolve()
        seed_workspace(pw, portable, fixture)
        with install() as app:
            check_installed(pw, app, fixture, sidebar["exercise"])
            check_installed(pw, app, fixture, sidebar["persisted"])
            # Fresh installs, persistence after restart, attachment and backup round trip.
            for script in ("smoke-portable-desktop.py", "smoke-mac-parity.py"):
                subprocess.run(
                    [sys.executable, "-B", ROOT / "scripts" / script,
                     "--root", ROOT, "--electron", app / BINARY, "--packaged"],
                    check=True, timeout=180,
                )
