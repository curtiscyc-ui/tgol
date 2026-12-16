"""Read Chromium's accessibility tree in a disposable, real TGOL WebView2."""
import argparse
import ctypes
from ctypes import wintypes
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


def assert_node(cdp, role, name, unique=False):
    nodes = cdp.send("Accessibility.getFullAXTree")["nodes"]
    matches = [
        n for n in nodes
        if not n.get("ignored")
        and n.get("role", {}).get("value") == role
        and re.fullmatch(name, n.get("name", {}).get("value") or "")
    ]
    assert matches and (not unique or len(matches) == 1), (role, name, len(matches))


def exercise(page, cdp):
    page.wait_for_url("https://gr8r.invalid/**")
    assert page.evaluate("window.__desktop") is True
    menu = page.get_by_role("navigation", name="Main")
    menu.get_by_role("button", name="Projects", exact=True).press("Enter")
    page.locator("#main").get_by_text("My Board", exact=True).first.click()
    tabs = page.get_by_role("navigation", name="Project views")
    expect(tabs).to_be_visible()
    assert_node(cdp, "navigation", "Project views")
    tabs.get_by_role("button", name="Calendar", exact=True).press("Enter")
    page.get_by_role("button", name="Week", exact=True).press("Space")
    add = page.get_by_role("button", name=re.compile("^Add task on ")).first
    expect(add).to_be_visible()
    assert_node(cdp, "button", "Add task on .+")
    add.press("Enter")
    title = page.locator("#f-title")
    title.fill("AX synthetic task")
    page.locator("#f-submit").press("Enter")
    page.get_by_role("button", name="Month", exact=True).press("Enter")
    for _ in range(4):
        page.get_by_role("button", name="Next", exact=True).press("Enter")
    page.locator(".cday [data-a='newTask']").first.press("Enter")
    page.locator("#f-title").fill("AX off-range task")
    page.locator("#f-submit").press("Enter")
    tabs.get_by_role("button", name="Board", exact=True).press("Enter")
    card = page.get_by_role("button", name="AX synthetic task", exact=True)
    expect(card).to_be_visible()
    assert_node(cdp, "button", "AX synthetic task")
    card.press("Space")
    expect(page.locator(".drawer")).to_contain_text("AX synthetic task")
    page.keyboard.press("Escape")
    expect(card).to_be_focused()
    tabs.get_by_role("button", name="Timeline", exact=True).press("Enter")
    expect(page.get_by_role("button", name=re.compile("AX synthetic task, due ")).and_(page.locator("[data-bar]"))).to_be_visible()
    assert_node(cdp, "button", "AX synthetic task, due .+", unique=True)
    bar = page.get_by_role("button", name=re.compile("AX synthetic task, due "))
    bar.press("Enter")
    expect(page.locator(".drawer")).to_contain_text("AX synthetic task")
    page.keyboard.press("Escape")
    expect(bar).to_be_focused()
    duplicated_visual_row = page.locator(".tl-task-row").filter(has_text="AX synthetic task")
    expect(duplicated_visual_row).to_have_attribute("aria-hidden", "true")
    duplicated_visual_row.click()
    expect(page.locator(".drawer")).to_contain_text("AX synthetic task")
    page.keyboard.press("Escape")
    assert_node(cdp, "button", "AX off-range task, due .+", unique=True)
    fallback = page.get_by_role("button", name=re.compile("AX off-range task, due "))
    expect(fallback).to_have_class(re.compile("tl-task-row"))
    fallback.press("Enter")
    expect(page.locator(".drawer")).to_contain_text("AX off-range task")
    page.keyboard.press("Escape")
    expect(fallback).to_be_focused()


def stop_native(process):
    user = ctypes.windll.user32

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def close_window(hwnd, _):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == process.pid:
            user.PostMessageW(hwnd, 0x0010, 0, 0)
        return True

    user.EnumWindows(close_window, 0)
    try:
        process.wait(timeout=7)
    except subprocess.TimeoutExpired:
        process.terminate()
        process.wait(timeout=10)


def run(package):
    with tempfile.TemporaryDirectory(prefix="TGOL-Native-AX-", ignore_cleanup_errors=True) as tmp:
        folder = Path(tmp)
        exe = folder / (folder.name + ".exe")
        shutil.copyfile(package / "the game of life.exe", exe)
        for name in ("Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"):
            shutil.copyfile(package / name, folder / name)
        shutil.copytree(package / "dist", folder / "dist")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        endpoint = f"http://127.0.0.1:{port}"
        env = dict(os.environ, GR8R_SANDBOX="1",
                   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={port} --disable-background-timer-throttling")
        startup = subprocess.STARTUPINFO(dwFlags=subprocess.STARTF_USESHOWWINDOW, wShowWindow=0)
        process = subprocess.Popen([str(exe)], cwd=folder, env=env, startupinfo=startup)
        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Synthetic native process exited early")
                try:
                    with urlopen(endpoint + "/json/version", timeout=.3):
                        break
                except OSError:
                    time.sleep(.15)
            else:
                raise RuntimeError("Native diagnostic endpoint did not start")
            with sync_playwright() as p:
                browser = p.chromium.connect_over_cdp(endpoint)
                page = browser.contexts[0].pages[0]
                page.set_default_timeout(9000)
                cdp = page.context.new_cdp_session(page)
                cdp.send("Accessibility.enable")
                exercise(page, cdp)
            print("PASS: real native WebView2 tree exposes named Calendar, Board and Timeline controls, with Board focus return.", flush=True)
        finally:
            stop_native(process)
            time.sleep(2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--package", type=Path, required=True)
    run(parser.parse_args().package.resolve(strict=True))
