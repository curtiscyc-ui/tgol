"""Disposable production-build smoke for Home and project keyboard workflows."""
import argparse
import functools
import http.server
import re
import threading
from datetime import date
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(page, base):
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
    page.goto(base)
    layout = page.get_by_role("group", name="Home layout", exact=True)
    reader = layout.get_by_role("button", name="Reader", exact=True)
    dashboard = layout.get_by_role("button", name="Dashboard", exact=True)
    expect(dashboard).to_have_attribute("aria-pressed", "true")
    reader.press("Enter")
    expect(reader).to_have_attribute("aria-pressed", "true")
    expect(reader).to_be_focused()
    page.keyboard.press("Tab")
    expect(dashboard).to_be_focused()
    page.keyboard.press("Space")
    expect(dashboard).to_have_attribute("aria-pressed", "true")
    expect(dashboard).to_be_focused()
    page.keyboard.press("Tab")
    expect(page.get_by_role("button", name="Customize", exact=True)).to_be_focused()
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth"), "Dashboard overflow"

    page.get_by_role("navigation", name="Main").get_by_role("button", name="Projects", exact=True).press("Enter")
    page.locator("#main").get_by_text("My Board", exact=True).first.click()
    tabs = page.get_by_role("navigation", name="Project views")
    day = date.today().isoformat()

    tabs.get_by_role("button", name="Calendar", exact=True).press("Enter")
    page.get_by_role("button", name="Week", exact=True).press("Space")
    expect(page.get_by_role("button", name="Week", exact=True)).to_have_attribute("aria-pressed", "true")
    labels = page.locator(".week [data-a='newTask']").evaluate_all("(buttons) => buttons.map(x=>x.getAttribute('aria-label'))")
    assert len(labels) == len(set(labels)) == 7 and all(x.startswith("Add task on ") for x in labels)
    day_add = page.locator(f".week [data-a='newTask'][data-due='{day}']")
    day_add.press("Enter")
    task_name = "Synthetic keyboard task"
    page.locator("#f-title").fill(task_name)
    page.locator("#f-submit").press("Enter")
    expect(page.locator(f'.week [data-drop-day="{day}"]').get_by_text(task_name, exact=True)).to_be_visible()
    page.get_by_role("button", name="Month", exact=True).press("Enter")
    add = page.locator(f".cday [data-a='newTask'][data-due='{day}']")
    add.focus()
    expect(add).to_be_focused()
    assert add.evaluate("el => getComputedStyle(el).opacity") != "0"

    tabs.get_by_role("button", name="Board", exact=True).press("Enter")
    title = page.get_by_role("button", name=task_name, exact=True)
    card = title.locator("xpath=ancestor::*[@data-drag-card]")
    assert card.get_attribute("role") is None and card.get_attribute("tabindex") == "-1"
    title.press("Space")
    expect(page.locator(".drawer")).to_contain_text(task_name)
    page.keyboard.press("Escape")
    expect(title).to_be_focused()
    complete = card.get_by_role("button", name="Mark complete", exact=True)
    for _ in range(15):
        if complete.evaluate("(el) => el === document.activeElement"):
            break
        page.keyboard.press("Tab")
    expect(complete).to_be_focused()
    page.keyboard.press("Space")
    expect(page.locator('[data-col-body="done"]').get_by_role("button",name=task_name,exact=True)).to_be_focused()

    options = page.locator(".bcol[data-drop-col='done']").get_by_role("button", name=re.compile("column options"))
    options.press("Enter")
    page.get_by_role("button", name="Collapse column", exact=True).press("Enter")
    compact = page.locator("button.bcol.collapsed[data-drop-col='done']")
    expect(compact).to_be_focused()
    page.keyboard.press("Space")
    expect(options).to_be_focused()

    tabs.get_by_role("button", name="Timeline", exact=True).press("Enter")
    bar = page.get_by_role("button", name=re.compile("Synthetic keyboard task, due ")).and_(page.locator("[data-bar]"))
    assert bar.get_attribute("tabindex") in (None, "0")
    bar.press("Enter")
    expect(page.locator(".drawer")).to_contain_text(task_name)
    page.keyboard.press("Escape")
    expect(bar).to_be_focused()

    viewport = page.viewport_size
    for label in ["Board","Calendar","Timeline"]:
        tabs.get_by_role("button",name=label,exact=True).press("Enter")
        assert page.evaluate("document.documentElement.scrollWidth===innerWidth"), label
    print(f"PASS {viewport['width']}x{viewport['height']} CSS px: Home, Calendar, Board and Timeline keyboard flow and no document-level horizontal overflow.", flush=True)


if __name__ == "__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--dist",type=Path,required=True)
    path=args.parse_args().dist.resolve(strict=True)
    server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(QuietHandler,directory=str(path)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(channel="msedge",headless=True)
            # 640x425 CSS px approximates 200% browser zoom on the 1280x850 baseline.
            # Verify reflow and keyboard behavior, not native zoom controls or text scaling.
            for width, height in [(1280, 850), (640, 425)]:
                page = browser.new_page(viewport={"width": width, "height": height}, service_workers="block")
                page.set_default_timeout(6500)
                exercise(page, f"http://127.0.0.1:{server.server_port}")
                page.close()
            browser.close()
    finally:
        server.shutdown()
