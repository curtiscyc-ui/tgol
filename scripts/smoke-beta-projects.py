"""Test the beta project picker and views in an isolated desktop profile."""
import argparse
from pathlib import Path
import runpy
import tempfile
from playwright.sync_api import expect, sync_playwright

support = runpy.run_path(str(Path(__file__).with_name("smoke-portable-desktop.py")))
launch, stop, read_page = (support[name] for name in ("launch", "stop", "read_page"))


def run(root, binary, packaged):
    with tempfile.TemporaryDirectory(prefix="TGOL-Portable-QA-beta-", ignore_cleanup_errors=True) as tmp:
        data = Path(tmp).resolve()
        with (data / "desktop.log").open("wb") as log, sync_playwright() as p:
            proc, endpoint = launch(root, binary, data, log, packaged)
            try:
                page = read_page(p.chromium.connect_over_cdp(endpoint))
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                expect(page.locator(".start-guide")).to_be_visible()

                def picker():
                    page.locator(".side").get_by_role("button", name="New project", exact=True).click()
                    return page.locator(".modal").last

                def create(mode, name):
                    modal = picker()
                    options = modal.get_by_role("group", name="Project type").get_by_role("button")
                    assert [x.splitlines()[0] for x in options.all_inner_texts()] == ["Blank", "Personal", "Study"]
                    expect(options.nth(0)).to_have_attribute("aria-pressed", "true")
                    if mode:
                        options.nth(mode).click()
                    modal.locator("#p-name").fill(name)
                    modal.get_by_role("button", name="Create project", exact=True).click()
                    return page.get_by_role("navigation", name="Project views")

                blank = create(0, "Release Blank")
                expect(blank.get_by_role("button", name="Overview", exact=True)).to_have_attribute("aria-current", "page")
                assert blank.locator("[data-tab]").evaluate_all("(buttons) => buttons.map(b => b.dataset.tab)") == [
                    "overview", "board", "list", "table", "timeline", "files", "activity"
                ]
                blank.get_by_role("button", name="Board", exact=True).click()
                expect(page.locator(".kcard")).to_have_count(0)
                personal = create(1, "Release Personal")
                expect(personal.get_by_role("button", name="List", exact=True)).to_have_attribute("aria-current", "page")
                expect(personal.get_by_role("button", name="Calendar", exact=True)).to_be_visible()
                study = create(2, "Release Study")
                expect(study.get_by_role("button", name="Study", exact=True)).to_have_attribute("aria-current", "page")
                expect(page.get_by_text("Add a topic to start tracking revision.")).to_be_visible()
                expect(study.get_by_role("button", name="Schoolwork", exact=True)).to_be_visible()
                expect(picker().get_by_role("button", name="Study", exact=False)).to_be_disabled()
                page.keyboard.press("Escape")
                expect(page.get_by_text("Simulate offline", exact=True)).to_have_count(0)
                expect(page.get_by_text("Open a broken link", exact=True)).to_have_count(0)
                assert not errors, errors
            finally:
                stop(proc)
    print("PASS: native onboarding, empty Blank with seven views, Personal, one Study, clean Help.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--electron", type=Path, required=True)
    parser.add_argument("--packaged", action="store_true")
    args = parser.parse_args()
    run(args.root.resolve(strict=True), args.electron.resolve(strict=True), args.packaged)
