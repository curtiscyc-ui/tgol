"""Exercise the runner's real WebView2 UI and verify the native SQLite save."""
import argparse
from contextlib import closing
import json
import os
from pathlib import Path
from runpy import run_path
import sqlite3
import time
import urllib.request

from playwright.sync_api import expect, sync_playwright


sidebar = run_path(str(Path(__file__).resolve().parents[1] / "sidebar_checks.py"))


def wait_for_app(endpoint):
    local = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    status = "no response"
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        try:
            with local.open(endpoint + "/json/list", timeout=1) as response:
                targets = json.load(response)
                status = f"DevTools responding with {len(targets)} targets but no TGOL document"
                if any(t["url"].startswith("https://gr8r.invalid/") for t in targets):
                    return
        except (OSError, ValueError) as error:
            status = str(error)
        time.sleep(0.2)
    raise RuntimeError(f"TGOL did not load in WebView2 within 45 seconds ({status})")


def verify_save(database, title):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        try:
            with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True, timeout=0.5)) as db:
                row = db.execute("SELECT payload FROM workspace WHERE id=1").fetchone()
                if row and any(task.get("title") == title for task in json.loads(row[0])["data"]["tasks"]):
                    return
        except sqlite3.OperationalError:
            pass
        time.sleep(0.2)
    raise RuntimeError("Fictional task not found in the native workspace")


def main():
    if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Only run this fixture in a GitHub-hosted Windows runner")
    parser = argparse.ArgumentParser()
    parser.add_argument("port", type=int)
    parser.add_argument("mode", choices=("create", "read", "exercise", "persisted"))
    options = parser.parse_args()
    endpoint = f"http://127.0.0.1:{options.port}"
    title = "Pack the fictional moon garden"
    database = Path(os.environ["LOCALAPPDATA"]) / "Gr8r Studio" / "workspace.sqlite"
    wait_for_app(endpoint)
    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp(endpoint)
        page = next(p for p in browser.contexts[0].pages if p.url.startswith("https://gr8r.invalid/"))
        expect(page.locator("#main h1")).to_be_visible(timeout=15000)
        if not page.evaluate("window.__desktop === true"):
            raise RuntimeError("Missing TGOL native desktop bridge")
        if options.mode == "create":
            page.locator('#main [data-a="newTask"]').first.click()
            page.locator("#f-title").fill(title)
            page.locator("#f-desc").fill("Installer retention test with synthetic data only.")
            page.locator("#f-submit").click()
            sidebar["seed_archive"](page)
        else:
            page.locator('nav[aria-label="Main"]').get_by_role("button", name="Tasks", exact=True).click()
            expect(page.get_by_text(title, exact=True).first).to_be_visible(timeout=10000)
            if options.mode in ("exercise", "persisted"):
                sidebar[options.mode](page)
        verify_save(database, title)
        print(f"PASS fictional task {options.mode} in the real desktop UI and SQLite workspace")


if __name__ == "__main__":
    main()
