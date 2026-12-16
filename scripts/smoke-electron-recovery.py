"""Check Electron persistence, automatic snapshots and restore rollback in a disposable profile."""

import argparse
from copy import deepcopy
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import time

from playwright.sync_api import expect, sync_playwright


spec = importlib.util.spec_from_file_location("portable_desktop", Path(__file__).with_name("smoke-portable-desktop.py"))
desktop = importlib.util.module_from_spec(spec)
spec.loader.exec_module(desktop)

ORIGINAL = "Original fictional recovery task"
REPLACEMENT = "Restored fictional recovery task"
LESSONS = [["2027-01-28", "09:00", "10:00", "Synthetic timetable lesson"]]


def snapshot(profile):
    with sqlite3.connect((profile / "workspace.sqlite").as_uri() + "?mode=ro", uri=True, timeout=.25) as db:
        workspace = db.execute("SELECT payload FROM workspace WHERE id=1").fetchone()
        school = db.execute("SELECT rows FROM timetable WHERE id=1").fetchone()
    return json.loads(workspace[0]) if workspace else None, json.loads(school[0]) if school else None


def await_snapshot(profile, title, lessons):
    latest = profile / "Backups" / "latest.json"
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        try:
            workspace, school = snapshot(profile)
            backup = json.loads(latest.read_text(encoding="utf-8"))
            if (workspace and any(task["title"] == title for task in workspace["data"]["tasks"])
                and school == lessons and backup["workspace"] == workspace and backup["schoolRows"] == school):
                return workspace
        except (OSError, sqlite3.OperationalError):
            pass
        time.sleep(.1)
    raise AssertionError("Fixture SQLite or automatic backup did not reflect the committed workspace and timetable")


def restore(page, path):
    page.get_by_role("navigation", name="Main").get_by_role("button", name="Settings", exact=True).click()
    page.get_by_role("button", name="Backup & restore", exact=True).click()
    with page.expect_file_chooser() as choose:
        page.get_by_role("button", name="Preview a backup to restore", exact=True).click()
    choose.value.set_files(path)
    dialog = page.get_by_role("dialog", name="Review backup before restoring")
    dialog.get_by_role("button", name="Replace current workspace data", exact=True).click()
    expect(dialog).to_contain_text("Restored. Close and reopen")


def fixture_backup(path, workspace, lessons):
    path.write_text(json.dumps({
        "format": "tgol-workspace-backup",
        "version": 1,
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "workspace": workspace,
        "schoolRows": lessons,
    }), encoding="utf-8")


def rollback(profile, current):
    path = profile / "Backups" / f"before-restore-{current['nativeRestoreId']}.json"
    saved = json.loads(path.read_text(encoding="utf-8"))
    return saved["workspace"], saved["schoolRows"]


def timetable_from_host(page):
    return page.evaluate("""() => new Promise(resolve => {
      const host = window.tgolDesktop;
      const done = ({data}) => {
        if(data.type !== 'school') return;
        clearTimeout(timer);
        host.removeEventListener('message', done);
        resolve(data.rows);
      };
      const timer = setTimeout(() => {
        host.removeEventListener('message', done);
        resolve(null);
      }, 5000);
      host.addEventListener('message', done);
      host.postMessage('school');
    })""")


def run(root, binary, packaged=False):
    with tempfile.TemporaryDirectory(prefix="TGOL-Portable-QA-", ignore_cleanup_errors=True) as temp:
        profile = Path(temp).resolve()
        logfile = profile / "recovery-smoke.log"
        try:
            with logfile.open("wb") as log, sync_playwright() as pw:
                original, restored = None, None
                for phase in ("restore", "clear", "reopen"):
                    process, endpoint = desktop.launch(root, binary, profile, log, packaged)
                    try:
                        browser = pw.chromium.connect_over_cdp(endpoint)
                        page = desktop.read_page(browser)
                        if phase == "restore":
                            desktop.task_views(page, ORIGINAL, create=True)
                            original = await_snapshot(profile, ORIGINAL, None)
                            replacement = deepcopy(original)
                            next(task for task in replacement["data"]["tasks"] if task["title"] == ORIGINAL)["title"] = REPLACEMENT
                            path = profile / "fictional-import.json"
                            fixture_backup(path, replacement, LESSONS)
                            restore(page, path)
                            restored = await_snapshot(profile, REPLACEMENT, LESSONS)
                            old, old_school = rollback(profile, restored)
                            assert old["data"] == original["data"] and old_school is None
                            assert restored["nativeRestoreId"] != old.get("nativeRestoreId")
                        elif phase == "clear":
                            assert page.evaluate("JSON.parse(window.__initial).nativeRestoreId") == restored["nativeRestoreId"]
                            assert timetable_from_host(page) == LESSONS
                            desktop.task_views(page, REPLACEMENT)
                            path = profile / "fictional-clear.json"
                            fixture_backup(path, original, None)
                            restore(page, path)
                            cleared = await_snapshot(profile, ORIGINAL, None)
                            old, old_school = rollback(profile, cleared)
                            assert old["data"] == restored["data"] and old_school == LESSONS
                            assert cleared["nativeRestoreId"] != restored["nativeRestoreId"]
                        else:
                            assert page.evaluate("JSON.parse(window.__initial).nativeRestoreId") == cleared["nativeRestoreId"]
                            assert timetable_from_host(page) == []
                            desktop.task_views(page, ORIGINAL)
                            await_snapshot(profile, ORIGINAL, None)
                    finally:
                        desktop.stop(process)
            print("PASS: Electron restores the new workspace and timetable, refreshes the recovery snapshot, preserves the old data, and reopens both restored states.", flush=True)
        except Exception:
            if logfile.exists():
                print(logfile.read_text(encoding="utf-8", errors="replace")[-3000:])
            raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--electron", type=Path, required=True)
    parser.add_argument("--packaged", action="store_true", help="Test the app bundled with the executable.")
    options = parser.parse_args()
    run(options.root.resolve(strict=True), options.electron.resolve(strict=True), options.packaged)
