"""Personal backup UI scope regression using a disposable server and fictional data."""
import argparse
import importlib.util
from pathlib import Path


here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("multiplayer_fixture", here / "smoke-multiplayer.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def check(root, dist):
    service, origin, accounts, password = m.start_server(root, dist)
    try:
        sessions = m.authenticate_all(origin, accounts, password)
        token = sessions["owner"]["token"]
        snapshot = m.build_fixture()
        snapshot["project"]["name"] = "Fictional scope check"
        secret = "synthetic_shared_only_78679"
        snapshot["tasks"][0]["title"] = secret
        remote = m.expected(origin, 201, "POST", "/api/projects", {"snapshot": snapshot}, token)
        with m.sync_playwright() as p:
            browser = p.chromium.launch(channel="msedge", headless=True)
            _, page, errors = m.login_ui(browser, origin, accounts[0][1], password)
            m.open_shared_project(page, "Fictional scope check")
            page.locator(".shared-status").get_by_role("button", name="Back to Local", exact=True).click()
            page.get_by_role("button", name="Settings", exact=True).first.click()
            page.get_by_role("navigation", name="Settings").get_by_role("button", name="Backup & restore", exact=True).click()
            backup = page.locator(".set-body")
            m.expect(backup).to_contain_text("Shared projects are not included.")
            with page.expect_download() as pending:
                backup.get_by_role("button", name="Download backup", exact=True).click()
            exported = Path(pending.value.path())
            data = exported.read_text(encoding="utf-8")
            assert "Fictional scope check" not in data and secret not in data
            with page.expect_file_chooser() as chooser:
                backup.get_by_role("button", name="Preview a backup to restore", exact=True).click()
            chooser.value.set_files(exported)
            dialog = page.get_by_role("dialog", name="Review backup before restoring")
            m.expect(dialog).to_contain_text("Shared projects are not changed.")
            dialog.get_by_role("button", name="Cancel", exact=True).click()
            current = m.expected(origin, 200, "GET", "/api/projects/" + remote["id"], token=token)
            assert current["snapshot"]["tasks"][0]["title"] == secret
            assert not errors, errors
            browser.close()
        print("PASS: personal backup explains scope, exported file omits shared data, and restore preview can be canceled without modifying the fixture service.", flush=True)
    finally:
        service.terminate()
        service.wait(10)


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--dist", type=Path, required=True)
    check(here.parent, args.parse_args().dist.resolve(strict=True))
