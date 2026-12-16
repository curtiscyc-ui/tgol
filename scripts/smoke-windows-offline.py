import argparse
import hashlib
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

args=argparse.ArgumentParser(description="Smoke test a trusted TGOL portable package in a new Windows profile.")
args.add_argument("package", type=Path, help="Portable build directory from package-windows.ps1")
args.add_argument("--sharing-fixture", action="store_true")
options=args.parse_args()
source=options.package.resolve(strict=True)
verify_package(source, 'personal-with-optional-shared-projects' if options.sharing_fixture else 'personal-only')
package=Path(tempfile.mkdtemp(prefix="TGOL-Offline-QA-"))
exe=package/("TGOLQA-"+uuid.uuid4().hex+".exe")
shutil.copy2(source/"the game of life.exe",exe)
for dll in ["Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2Loader.dll"]:
 shutil.copy2(source/dll,package/dll)
shutil.copytree(source/"dist",package/"dist")
profile=package/"TestData"
assert not profile.exists()
print("FIXTURE="+str(package),flush=True)
print("EXE="+hashlib.sha256(exe.read_bytes()).hexdigest().upper(),flush=True)
legacy=subprocess.run(["tasklist","/FI","IMAGENAME eq Gr8r Studio.exe","/NH"],capture_output=True,text=True).stdout
if "Gr8r Studio.exe" in legacy: raise RuntimeError("Close the legacy app before fixture startup")
def launch():
 with socket.socket() as sock:
  sock.bind(("127.0.0.1",0))
  port=sock.getsockname()[1]
 env=os.environ.copy()
 env.update(GR8R_SANDBOX="1",WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=(
  f'--remote-debugging-address=127.0.0.1 --remote-debugging-port={port} '
  '--no-proxy-server --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost" '
  '--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows'
 ))
 info=subprocess.STARTUPINFO()
 info.dwFlags|=subprocess.STARTF_USESHOWWINDOW
 info.wShowWindow=subprocess.SW_HIDE
 proc=subprocess.Popen([str(exe)],cwd=package,env=env,startupinfo=info)
 return proc,port
def stop(proc):
 if proc.poll() is None:
  proc.terminate()
  proc.wait(10)
def attach(p,proc,port):
 dest=f"http://127.0.0.1:{port}"
 deadline=time.monotonic()+30
 while time.monotonic()<deadline:
  if proc.poll() is not None: raise RuntimeError(f"Fixture process exited {proc.returncode}")
  try:
   with urllib.request.urlopen(dest+"/json/list",timeout=0.4) as f:
    targets=json.load(f)
   if any(t["url"].startswith("https://gr8r.invalid/") for t in targets): break
  except (OSError,ValueError): pass
  time.sleep(.2)
 else: raise RuntimeError("Timed out waiting for the synthetic WebView2")
 b=p.chromium.connect_over_cdp(dest)
 ctx=b.contexts[0]
 ctx.route("**/*",lambda route:route.continue_() if route.request.url.startswith("https://gr8r.invalid/") else route.abort())
 page=next(p for p in ctx.pages if p.url.startswith("https://gr8r.invalid/"))
 return b,page
def saved_task():
 db=profile/"workspace.sqlite"
 if not db.exists(): return False
 try:
  with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True,timeout=.2) as con:
   row=con.execute("select payload from workspace where id=1").fetchone()
  return row and any(t.get("title")=="Offline fixture task" for t in json.loads(row[0])["data"]["tasks"])
 except sqlite3.Error: return False
with sync_playwright() as w:
 proc,port=launch()
 try:
  b,page=attach(w,proc,port)
  errors=[]
  page.on("pageerror",lambda e:errors.append(str(e)))
  expect(page.locator("#main h1")).to_be_visible()
  assert page.evaluate("window.__desktop === true")
  print("PASS Windows shell opened fresh and offline without account setup",flush=True)
  page.locator('#main [data-a="newTask"]').first.click()
  page.locator("#f-title").fill("Offline fixture task")
  page.locator("#f-desc").click()
  expect(page.locator("#f-desc")).to_be_focused()
  page.locator("#f-desc").fill("Synthetic only, no live user data.")
  expect(page.locator("#f-title")).to_have_value("Offline fixture task")
  expect(page.locator("#f-desc")).to_have_value("Synthetic only, no live user data.")
  page.locator("#f-submit").click()
  for _ in range(50):
   if saved_task(): break
   time.sleep(.1)
  else: raise RuntimeError("Native save not committed")
  print("PASS task committed to synthetic SQLite",flush=True)
  main=page.get_by_role("navigation",name="Main")
  main.get_by_role("button",name="Projects",exact=True).click()
  page.locator("#main").get_by_text("My Board",exact=True).first.click()
  expect(page.locator("#main h1")).to_have_text("My Board")
  share=page.locator("#main").get_by_role("button",name="Share",exact=True)
  shared=main.get_by_role("button",name="Shared Projects",exact=True)
  if options.sharing_fixture:
   expect(shared).to_be_visible()
   share.click()
   dialog=page.get_by_role("dialog")
   expect(dialog.get_by_text("Sign in to Shared Projects",exact=False)).to_be_visible()
   expect(dialog.get_by_role("button",name="Go to Shared Projects",exact=True)).to_be_visible()
   expect(dialog).to_contain_text("project files and task attachments")
   expect(dialog).to_contain_text("does not create future repeats")
   expect(dialog).to_contain_text("personal saved views")
   dialog.get_by_role("button",name="Cancel",exact=True).click()
   print("PASS opt-in Windows fixture opens the real Share preview before sign-in",flush=True)
  else:
   expect(shared).to_have_count(0)
   expect(share).to_have_count(0)
   print("PASS default Windows build shows no Shared Projects or Share controls",flush=True)
  page.locator('nav[aria-label="Main"]').get_by_role("button",name="Settings",exact=True).click()
  expect(page.get_by_role("heading",name="Appearance")).to_be_visible()
  dark=page.locator('[data-a="setTheme"][data-v="dark"]')
  dark.click()
  expect(dark).to_have_attribute("aria-checked","true")
  page.get_by_text("Backup & restore",exact=True).click()
  expect(page.locator('[data-backup-action="export"]')).to_be_visible()
  expect(page.locator('[data-backup-action="restore"]')).to_be_visible()
  print("PASS Backup & restore opens; export/import controls visible and dark theme selected",flush=True)
  assert not errors,errors
 finally: stop(proc)
 proc,port=launch()
 try:
  b,page=attach(w,proc,port)
  page.locator('nav[aria-label="Main"]').get_by_role("button",name="Tasks",exact=True).click()
  expect(page.get_by_text("Offline fixture task",exact=True)).to_be_visible()
  page.locator('nav[aria-label="Main"]').get_by_role("button",name="Settings",exact=True).click()
  expect(page.locator('[data-a="setTheme"][data-v="dark"]')).to_have_attribute("aria-checked","true")
  assert saved_task()
  assert not (profile/"startup.log").exists()
  print("PASS task and theme persisted across native process restart; no startup log",flush=True)
 finally: stop(proc)
