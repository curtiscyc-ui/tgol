"""Exercise local attachment bytes using a trusted portable TGOL package, offline."""
import argparse
import base64
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import urllib.request
import uuid

from playwright.sync_api import expect, sync_playwright
from verify_windows_package import verify_package

NAME = "synthetic-attachment.bin"
TITLE = "Synthetic attachment fixture"
PAYLOAD = bytes(range(256)) * 4 + b"TGOL-attachment-fixture"
LIMIT = 256 * 1024


def until(predicate, label):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        if result := predicate():
            return result
        time.sleep(0.15)
    raise AssertionError(f"Timed out waiting for {label}")


def launch(exe):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, GR8R_SANDBOX="1")
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
        f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port} "
        '--no-proxy-server --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost" '
        "--disable-background-timer-throttling --disable-renderer-backgrounding "
        "--disable-backgrounding-occluded-windows"
    )
    info = subprocess.STARTUPINFO()
    info.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    info.wShowWindow = subprocess.SW_HIDE
    return subprocess.Popen([str(exe)], cwd=exe.parent, env=env, startupinfo=info), f"http://127.0.0.1:{port}"


def attach(pw, proc, origin):
    def ready():
        if proc.poll() is not None:
            raise AssertionError(f"Fixture app exited ({proc.returncode})")
        try:
            with urllib.request.urlopen(origin + "/json/list", timeout=0.5) as response:
                return any(p["url"].startswith("https://gr8r.invalid/") for p in json.load(response))
        except (OSError, ValueError):
            return False
    until(ready, "fixture WebView2")
    browser = pw.chromium.connect_over_cdp(origin)
    ctx = browser.contexts[0]
    ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith("https://gr8r.invalid/") else route.abort())
    page = next(p for p in ctx.pages if p.url.startswith("https://gr8r.invalid/"))
    page.set_default_timeout(9000)
    expect(page.locator("#main h1")).to_be_visible()
    assert page.evaluate("window.__desktop === true"), "Not running in the native WebView"
    return page


def stop(proc):
    if proc.poll() is None:
        proc.terminate()
        proc.wait(10)


def read_task(db):
    try:
        with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=0.2) as con:
            row = con.execute("select payload from workspace where id=1").fetchone()
        return next((t for t in json.loads(row[0])["data"]["tasks"] if t.get("title") == TITLE), None) if row else None
    except sqlite3.Error:
        return None


def records(db):
    return (read_task(db) or {}).get("attachments", [])


def open_drawer(page):
    page.get_by_role("navigation", name="Main").get_by_role("button", name="Tasks", exact=True).click()
    page.locator("#main").get_by_text(TITLE, exact=True).first.click()
    expect(page.locator("#layer")).to_contain_text(TITLE)
    return page.locator("#layer")


def fixture_backup(db):
    with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=2) as con:
        raw = con.execute("select payload from workspace where id=1").fetchone()[0]
    return json.dumps({
        "format": "tgol-workspace-backup",
        "version": 1,
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "workspace": json.loads(raw),
        "schoolRows": None,
    }).encode("utf-8")


def check_download(page, layer):
    with page.expect_download(timeout=12000) as completed:
        layer.get_by_role("button", name=f"Download {NAME}", exact=True).click()
    saved = completed.value
    assert saved.suggested_filename == NAME
    assert Path(saved.path()).read_bytes() == PAYLOAD, "Downloaded data differs from the original"


def run(source, package):
    exe = package / ("TGOLAttachQA-" + uuid.uuid4().hex + ".exe")
    shutil.copy2(source / "the game of life.exe", exe)
    for dll in ("Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"):
        shutil.copy2(source / dll, package / dll)
    shutil.copytree(source / "dist", package / "dist")
    profile = package / "TestData"
    assert not profile.exists()
    db = profile / "workspace.sqlite"
    with sync_playwright() as pw:
        proc, origin = launch(exe)
        try:
            p = attach(pw, proc, origin)
            p.locator('#main [data-a="newTask"]').first.click()
            p.locator("#f-title").fill(TITLE)
            p.locator("#f-submit").click()
            until(lambda: read_task(db), "task saved to isolated SQLite")
            layer = open_drawer(p)
            attach_button = layer.get_by_role("button", name="Attach file", exact=True)
            with p.expect_file_chooser() as chooser:
                attach_button.click()
            expect(p.locator("#local-task-file")).to_have_count(1)
            chooser.value.set_files({"name": NAME, "mimeType": "application/octet-stream", "buffer": PAYLOAD})
            expect(layer.get_by_role("button", name=f"Download {NAME}", exact=True)).to_be_visible()
            encoded = base64.b64encode(PAYLOAD).decode("ascii")
            until(lambda: any(encoded in json.dumps(a) for a in records(db)), "attachment bytes saved to isolated SQLite")
            with p.expect_file_chooser() as oversized:
                attach_button.click()
            oversized.value.set_files({"name": "too-big.bin", "mimeType": "application/octet-stream", "buffer": b"x" * (LIMIT + 1)})
            expect(p.get_by_text("Each attachment must be 256 KiB or smaller.", exact=True)).to_be_visible()
            expect(layer.get_by_role("button", name="Download too-big.bin", exact=True)).to_have_count(0)
            assert len(records(db)) == 1, "Oversized file was recorded in SQLite"
            backup = fixture_backup(db)
            print("PASS attach bytes persisted offline; oversized file refused", flush=True)
        finally:
            stop(proc)
        proc, origin = launch(exe)
        try:
            p = attach(pw, proc, origin)
            layer = open_drawer(p)
            download = layer.get_by_role("button", name=f"Download {NAME}", exact=True)
            check_download(p, layer)
            layer.get_by_role("button", name=f"Remove attachment {NAME}", exact=True).click()
            expect(download).to_have_count(0)
            until(lambda: read_task(db) is not None and not records(db), "attachment removal saved to isolated SQLite")
            print("PASS bytes downloaded unchanged after native restart; removal persisted", flush=True)
            p.get_by_role("navigation", name="Main").get_by_role("button", name="Settings", exact=True).click()
            p.get_by_text("Backup & restore", exact=True).click()
            with p.expect_file_chooser() as choose_backup:
                p.get_by_role("button", name="Preview a backup to restore", exact=True).click()
            choose_backup.value.set_files({"name": "synthetic-tgol-backup.json", "mimeType": "application/json", "buffer": backup})
            p.get_by_role("button", name="Replace current workspace data", exact=True).click()
            expect(p.get_by_text("Restored. Close and reopen TGOL to open the restored workspace.", exact=True)).to_be_visible()
            until(lambda: any(encoded in json.dumps(a) for a in records(db)), "restored attachment in isolated SQLite")
        finally:
            stop(proc)
        proc, origin = launch(exe)
        try:
            p = attach(pw, proc, origin)
            check_download(p, open_drawer(p))
            print("PASS portable backup restored identical attachment bytes after another native restart", flush=True)
        finally:
            stop(proc)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="Trusted portable directory created by package-windows.ps1")
    source = parser.parse_args().package.resolve(strict=True)
    verify_package(source)
    legacy = subprocess.run(["tasklist", "/FI", "IMAGENAME eq Gr8r Studio.exe", "/NH"], capture_output=True, text=True, check=True).stdout
    if "Gr8r Studio.exe" in legacy:
        raise RuntimeError("Close the legacy app manually before starting this isolated fixture.")
    with tempfile.TemporaryDirectory(prefix="TGOL-Attachment-QA-", ignore_cleanup_errors=True) as temp:
        run(source, Path(temp))


if __name__ == "__main__":
    main()
