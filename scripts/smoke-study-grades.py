"""Exercise Study grades on an isolated browser project, using fictional data only."""

import argparse
import functools
import http.server
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def study(page):
    main = page.get_by_role("navigation", name="Main")
    main.get_by_role("button", name="Projects", exact=True).click()
    page.locator("#main").get_by_text("My Board", exact=True).first.click()
    page.get_by_role("navigation", name="Project views").get_by_role("button", name="Study", exact=True).click()
    grades = page.locator("section.panel").filter(has=page.get_by_role("heading", name="Grades", exact=True))
    expect(grades).to_be_visible()
    return grades


def result(page, grades, title, date, marks, total, topic="", group=""):
    grades.get_by_role("button", name="+ Result", exact=True).click()
    form = page.get_by_role("dialog")
    form.get_by_label("Assessment", exact=True).fill(title)
    form.get_by_label("Subject", exact=True).select_option("Maths")
    form.get_by_label("Topic (optional)", exact=True).fill(topic)
    form.get_by_label("Comparison group (optional)", exact=True).fill(group)
    form.get_by_label("Date", exact=True).fill(date)
    form.get_by_label("Marks", exact=True).fill(str(marks))
    form.get_by_label("Out of", exact=True).fill(str(total))
    form.get_by_role("button", name="Save", exact=True).click()
    expect(form).to_have_count(0)
    return grades.locator('[data-x="grade"]').filter(has_text=title)


def check(page, url):
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(url + "/") else route.abort())
    page.goto(url)
    # The default public sample includes My Board but not a personal school project.
    page.locator('#main [data-a="newTask"]').filter(visible=True).first.click()
    page.locator("#f-title").fill("Temporary synthetic task")
    page.locator("#f-submit").click()
    page.wait_for_function("Boolean(localStorage.getItem('gr8r.v2'))")
    page.evaluate("""() => {
      const doc = JSON.parse(localStorage.getItem('gr8r.v2'));
      const board = doc.data.projects.find(p => p.name === 'My Board');
      if (!board) throw Error('Missing sample project');
      doc.data.schoolCalendarId = board.id;
      doc.data.subjects = ["Maths"];
      localStorage.setItem('gr8r.v2', JSON.stringify(doc));
    }""")
    page.reload()
    grades = study(page)
    result(page, grades, "Fictional early quiz", "2026-04-11", 8, 10, "Graphs", "Timed paper")
    contextual = result(page, grades, "Fictional later quiz", "2026-04-13", 17, 20, "Graphs")
    expect(contextual).to_contain_text("Shown for context only")
    expect(contextual).not_to_contain_text("percentage points")
    unrelated = result(page, grades, "Fictional unrelated paper", "2026-04-14", 15, 20, "Angles")
    expect(unrelated.locator(".grade-comparison")).to_have_count(0)
    comparable = result(page, grades, "Fictional grouped paper", "2026-04-15", 17, 20, "Graphs", "Timed paper")
    expect(comparable).to_contain_text("+5 percentage points")
    expect(comparable).to_contain_text("Fictional early quiz")
    page.reload()
    grades = study(page)
    expect(grades).to_contain_text("+5 percentage points")
    print("PASS Study grades: same-topic context, no unrelated delta, explicit comparison group and reload persistence.", flush=True)


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--dist", type=Path, required=True)
    dist = args.parse_args().dist.resolve(strict=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(dist)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(channel="msedge", headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 850}, service_workers="block")
            page.set_default_timeout(7500)
            check(page, f"http://127.0.0.1:{server.server_port}")
            browser.close()
    finally:
        server.shutdown()
