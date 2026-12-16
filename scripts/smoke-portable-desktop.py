"""Exercise the candidate Electron desktop using an explicitly isolated fixture."""
import argparse
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import tempfile
import time
from urllib.request import build_opener, ProxyHandler

from playwright.sync_api import expect, sync_playwright


def available_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def launch(root, binary, fixture, logfile, packaged=False):
    port = available_port()
    endpoint = f"http://127.0.0.1:{port}"
    env = dict(os.environ, TGOL_DESKTOP_TEST_DATA_DIR=str(fixture))
    app_args = [] if packaged else [str(root)]
    process = subprocess.Popen(
        [str(binary), *app_args, f"--remote-debugging-port={port}",
         "--remote-debugging-address=127.0.0.1"],
        cwd=root, env=env, stdout=logfile, stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    )
    opener = build_opener(ProxyHandler({}))
    for _ in range(130):
        if process.poll() is not None:
            raise RuntimeError("Candidate quit before opening the fixture")
        try:
            with opener.open(endpoint + "/json/version", timeout=.3):
                return process, endpoint
        except OSError:
            time.sleep(.15)
    stop(process)
    raise RuntimeError("Timed out waiting for isolated Electron diagnostics")


def stop(process, browser=None):
    # The window has already committed to SQLite. Stop only this owned
    # fixture PID; Browser.close can strand a CDP request as Electron quits.
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)

def workspace_has(db, name):
    if not db.is_file():
        return False
    try:
        with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=.25) as conn:
            rows = conn.execute("SELECT * FROM workspace WHERE id=1").fetchall()
            return any(name in v for row in rows for v in row if isinstance(v, str))
    except sqlite3.OperationalError:
        return False


def read_page(browser):
    context = browser.contexts[0]
    page = context.pages[0] if context.pages else context.wait_for_event("page", timeout=15000)
    page.wait_for_url("tgol://app/index.html")
    page.set_default_timeout(9000)
    assert page.evaluate("window.__desktop === true && typeof window.tgolDesktop?.postMessage === 'function'")
    return page


def project(page):
    page.get_by_role("navigation", name="Main").get_by_role("button", name="Projects", exact=True).press("Enter")
    page.locator("#main").get_by_text("My Board", exact=True).first.click()
    return page.get_by_role("navigation", name="Project views")


def task_views(page, title, create=False):
    views = project(page)
    views.get_by_role("button", name="Calendar", exact=True).press("Enter")
    page.get_by_role("button", name="Week", exact=True).press("Space")
    if create:
        add = page.locator(".week [data-a='newTask']").first
        expect(add).to_be_visible()
        add.press("Enter")
        page.locator("#f-title").fill(title)
        page.locator("#f-submit").press("Enter")
    expect(page.locator("#main").get_by_text(title, exact=True).first).to_be_visible()
    views.get_by_role("button", name="Board", exact=True).press("Enter")
    card = page.get_by_role("button", name=title, exact=True)
    card.press("Space")
    expect(page.locator(".drawer")).to_contain_text(title)
    page.keyboard.press("Escape")
    expect(card).to_be_focused()


def run(root, binary, packaged=False):
    title = "Portable desktop fixture"
    with tempfile.TemporaryDirectory(prefix="TGOL-Portable-QA-", ignore_cleanup_errors=True) as tmp:
        fixture = Path(tmp).resolve()
        log_path = fixture / "host-smoke.log"
        try:
            with log_path.open("wb") as logfile, sync_playwright() as p:
                for create in (True, False):
                    process, endpoint = launch(root, binary, fixture, logfile, packaged)
                    browser = None
                    try:
                        browser = p.chromium.connect_over_cdp(endpoint)
                        page = read_page(browser)
                        task_views(page, title, create)
                        deadline = time.monotonic() + 10
                        while not workspace_has(fixture / "workspace.sqlite", title):
                            assert time.monotonic() < deadline, "Task was not committed to isolated desktop SQLite"
                            time.sleep(.1)
                    finally:
                        stop(process, browser)
            print("PASS: isolated desktop bridge + Calendar creation, Board keyboard drawer/focus, SQLite commit, and restart persistence.", flush=True)
        except Exception:
            if log_path.exists():
                print(log_path.read_text(encoding="utf-8", errors="replace")[-3000:])
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--electron", type=Path, required=True)
    parser.add_argument("--packaged", action="store_true", help="Launch the app bundled with the provided Electron executable.")
    options = parser.parse_args()
    run(options.root.resolve(strict=True), options.electron.resolve(strict=True), options.packaged)
