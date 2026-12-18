"""Exercise the installed sidebar, using the app UI and a disposable profile."""
from playwright.sync_api import expect


ARCHIVED_TITLE = "Archive the fictional orbit survey"


def seed_archive(page):
    page.locator('.side [data-r="home"]').click()
    page.locator('#main [data-a="newTask"]').first.click()
    page.locator("#f-title").fill(ARCHIVED_TITLE)
    page.locator("#f-submit").click()
    page.locator('.side [data-r="tasks"]').click()
    page.locator("#main").get_by_text(ARCHIVED_TITLE, exact=True).first.click(button="right")
    page.locator('[data-a="archiveTask"]').click()
    page.locator('.side [data-r="archive"]').click()
    expect(page.locator("#main")).to_contain_text(ARCHIVED_TITLE)
    print("PASS Beta 4 archived a fictional task", flush=True)


def restore_archive(page):
    match = page.locator("#main .mini").filter(has_text=ARCHIVED_TITLE)
    match.locator('[data-a="restoreTask"]').click()
    expect(match).to_have_count(0)
    page.locator('.side [data-r="tasks"]').click()
    expect(page.locator("#main")).to_contain_text(ARCHIVED_TITLE)
    print("PASS Beta 5 restored the archived Beta 4 task through the command palette", flush=True)


def choose(dialog, group, label):
    field = dialog.get_by_role("group", name=group, exact=True)
    field.get_by_text(label, exact=True).click()
    expect(field.get_by_role("radio", name=label, exact=True)).to_be_checked()


def persisted(page):
    expect(page.locator(".side-scroll")).to_have_attribute("data-nav-icons", "blocks")
    expect(page.locator(".side-bot")).to_have_attribute("data-nav-icons", "color")
    expect(page.locator("#side-projects")).to_have_attribute("data-project-view", "covers")
    expect(page.locator("#side-projects .cover-art").first).to_be_visible()
    expect(page.locator("html[data-raised-surfaces][data-glass]")).to_have_count(1)
    print("PASS saved sidebar appearance, raised cards and Liquid Glass", flush=True)


def exercise(page, *, sharing=False):
    side = page.locator(".side")
    edit = side.locator('[data-x="sidebar"]')
    shared = side.locator('[data-r="shared"]')
    expect(side.locator('[data-r="archive"]')).to_have_count(0)
    expect(shared).to_have_count(int(sharing))
    expect(page.locator("#side-projects")).to_have_attribute("data-project-view", "list")
    expect(page.locator(".side-scroll")).to_have_attribute("data-nav-icons", "plain")
    expect(page.locator(".side-bot")).to_have_attribute("data-nav-icons", "plain")
    expect(page.locator("html[data-raised-surfaces]")).to_have_count(0)
    page.keyboard.press("Control+k")
    page.locator("#pal-in").fill("Go to Archive")
    page.locator("#pal-list").get_by_text("Go to Archive", exact=True).first.click()
    expect(page.locator("#main h1")).to_have_text("Archive")
    restore_archive(page)
    dialog = page.locator("dialog.sidebar-customizer")
    save = dialog.get_by_role("button", name="Save", exact=True)
    toggle = dialog.locator('input[name="shared"]')
    edit.click()
    expect(toggle).to_have_count(int(sharing))
    expect(dialog.locator(".side-preview").first).to_contain_text("Home")
    choose(dialog, "Navigation icons", "Color")
    choose(dialog, "Project display", "Large icons")
    expect(dialog.locator(".side-preview").first).to_have_attribute("data-nav-icons", "color")
    expect(dialog.locator(".side-preview").first).to_have_attribute("data-project-style", "1")
    expect(dialog.locator(".footer-preview")).to_have_attribute("data-nav-icons", "plain")
    dialog.get_by_role("button", name="Cancel").click()
    expect(page.locator("#side-projects")).to_have_attribute("data-project-view", "list")
    expect(page.locator(".side-scroll")).to_have_attribute("data-nav-icons", "plain")
    edit.click()
    choose(dialog, "Project display", "Large icons")
    choose(dialog, "Footer icons", "Blocks")
    if sharing:
        toggle.uncheck()
    save.click()
    expect(shared).to_have_count(0)
    expect(page.locator("#side-projects")).to_have_attribute("data-project-view", "tiles")
    expect(page.locator("#side-projects .pico").first).to_have_css("width", "42px")
    expect(page.locator(".side-scroll")).to_have_attribute("data-nav-icons", "plain")
    expect(page.locator(".side-bot")).to_have_attribute("data-nav-icons", "blocks")
    side.locator('[data-r="settings"]').click()
    page.locator('[data-a="setTheme"][data-v="glass"]').click()
    depth = page.get_by_role("group", name="Card depth")
    expect(depth.get_by_role("button", name="Default")).to_have_attribute("aria-pressed", "true")
    depth.get_by_role("button", name="Raised").click()
    expect(depth.get_by_role("button", name="Raised")).to_have_attribute("aria-pressed", "true")
    page.locator('#main [data-x="sidebar"]').click()
    choose(dialog, "Navigation icons", "Blocks")
    choose(dialog, "Footer icons", "Color")
    choose(dialog, "Project display", "Covers")
    expect(dialog.locator(".side-preview").first).to_have_attribute("data-nav-icons", "blocks")
    expect(dialog.locator(".footer-preview")).to_have_attribute("data-nav-icons", "color")
    expect(dialog.locator(".side-preview").first).to_have_attribute("data-project-style", "2")
    if sharing:
        toggle.check()
    save.click()
    expect(shared).to_have_count(int(sharing))
    persisted(page)
    expect(side.locator('[data-r="home"] .nav-glyph')).to_have_css("width", "23px")
    expect(side.locator('[data-r="settings"] .nav-glyph .i')).to_be_visible()
    print("PASS Ctrl+K Archive, cancel, segmented previews, independent icon styles, all project views and sharing gate", flush=True)
