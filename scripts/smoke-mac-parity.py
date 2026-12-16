"""Fictional attachment restore and optional sharing tests in the Electron host."""

import argparse
import base64
from datetime import datetime, timezone
import importlib.util
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time
from urllib.error import URLError
from urllib.request import build_opener, ProxyHandler

from playwright.sync_api import expect, sync_playwright


def sibling(name):
    path = Path(__file__).with_name(name)
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


desk = sibling("smoke-portable-desktop.py")
team = sibling("smoke-multiplayer.py")
TITLE = "Portable attachment fixture"
DATA = b"TGOL\x00\xff\x80Mac-port-test"


def raw_workspace(directory):
    db = directory / "workspace.sqlite"
    if not db.exists():
        return None
    try:
        with sqlite3.connect(db.as_uri() + "?mode=ro", uri=True, timeout=.2) as con:
            row = con.execute("select * from workspace where id=1").fetchone()
        if row:
            for value in row:
                if isinstance(value,str) and value.startswith("{"):
                    return json.loads(value)
    except (sqlite3.Error, ValueError):
        pass
    return None


def await_doc(directory, exists):
    end=time.monotonic()+12
    while time.monotonic()<end:
        doc=raw_workspace(directory)
        if doc and exists(doc):
            return doc
        time.sleep(.15)
    raise AssertionError("Isolated SQLite did not contain the expected saved workspace")


def open_task(page):
    tabs=desk.project(page)
    tabs.get_by_role("button",name="Board",exact=True).click()
    page.get_by_role("button",name=TITLE,exact=True).click()
    return page.locator(".drawer")


def signed_service(root, fixture):
    server=root/"server"/"local-server.mjs"
    db=fixture/"shared-service.sqlite"
    accounts,password=team.provision_accounts(server,db)
    port=desk.available_port()
    logfile=fixture/"shared-service.log"
    with logfile.open("wb") as log:
        process=subprocess.Popen(
            ["node",str(server),"serve","--host","127.0.0.1","--port",str(port),"--db",str(db),"--dist",str(root/"dist"),"--native-origin"],
            cwd=root,stdout=log,stderr=subprocess.STDOUT)
    origin=f"http://127.0.0.1:{port}"
    opener=build_opener(ProxyHandler({}))
    for _ in range(80):
        if process.poll() is not None: break
        try:
            with opener.open(origin,timeout=.3) as response:
                if response.status==200:
                    return process,origin,accounts,password
        except (URLError, OSError): pass
        time.sleep(.15)
    desk.stop(process)
    raise RuntimeError("Loopback service did not start")


def sharing(page, origin, accounts, password):
    errors=[]
    page.on("console",lambda msg: errors.append(msg.text) if msg.type=="error" else None)
    team.open_shared_page(page)
    page.get_by_text("Advanced: self-hosted server",exact=True).click()
    page.locator("#shared-url").fill(origin)
    page.locator("#shared-email").fill(accounts[0][1])
    page.locator("#shared-password").fill(password)
    page.locator(".shared-page").get_by_role("button",name="Sign in",exact=True).click()
    try: expect(page.locator("#shared-password")).to_have_count(0,timeout=12000)
    except AssertionError:
        print("Share page:", page.locator(".shared-page").inner_text(), errors, flush=True)
        raise
    auth=team.authenticate_all(origin,accounts,password)
    snapshot=team.build_fixture()
    snapshot["project"]["name"]="Portable shared fixture"
    project=team.expected(origin,201,"POST","/api/projects",{"snapshot":snapshot},auth["owner"]["token"])
    page.get_by_role("button",name="Refresh",exact=True).click()
    team.open_shared_project(page,"Portable shared fixture")
    card=page.locator('[data-col-body="todo"] [data-drag-card="task-qa"]')
    card.get_by_role("button",name="Initial synthetic task",exact=True).focus()
    card.get_by_role("button",name="Mark complete",exact=True).press("Space")
    expect(page.locator('[data-col-body="done"] [data-drag-card="task-qa"]')).to_be_visible()
    expect(page.locator(".shared-connection")).to_contain_text("Saved to server")
    team.read_until(origin,auth["owner"]["token"],project["id"],lambda d:d["snapshot"]["tasks"][0]["status"]=="done")
    page.locator(".shared-status").get_by_role("button",name="Back to Local",exact=True).click()
    print("PASS desktop protocol signed in to the isolated sharing service and committed a Board move.",flush=True)


def run(root, binary, packaged=False, sharing_fixture=False):
    with tempfile.TemporaryDirectory(prefix="TGOL-Portable-QA-",ignore_cleanup_errors=True) as temp:
        fixture=Path(temp).resolve()
        logfile=fixture/"extended.log"
        service=None
        def launch(log, pw):
            proc, endpoint=desk.launch(root,binary,fixture,log,packaged)
            browser=pw.chromium.connect_over_cdp(endpoint)
            page=desk.read_page(browser)
            return proc,browser,page
        with logfile.open("wb") as log, sync_playwright() as pw:
            pid=b=None
            try:
                pid,b,page=launch(log,pw)
                desk.task_views(page,TITLE,True)
                drawer=open_task(page)
                with page.expect_file_chooser() as chooser:
                    drawer.get_by_role("button",name="Attach file",exact=True).click()
                chooser.value.set_files({"name":"fixture.bin","mimeType":"application/octet-stream","buffer":DATA})
                expect(drawer.get_by_role("button",name="Download fixture.bin",exact=True)).to_be_visible()
                encoded=base64.b64encode(DATA).decode()
                document=await_doc(fixture,lambda d:encoded in json.dumps(d))
                portable={"format":"tgol-workspace-backup","version":1,"exportedAt":datetime.now(timezone.utc).isoformat(),
                          "workspace":document,"schoolRows":[["2027-01-12","09:00","10:00","Synthetic timetable lesson"]]}
                backup=fixture/"fictional-backup.json"
                backup.write_text(json.dumps(portable),encoding="utf-8")
                drawer.get_by_role("button",name="Remove attachment fixture.bin",exact=True).click()
                await_doc(fixture,lambda d:encoded not in json.dumps(d))
                page.keyboard.press("Escape")
                page.get_by_role("navigation",name="Main").get_by_role("button",name="Settings",exact=True).click()
                page.get_by_text("Backup & restore",exact=True).click()
                with page.expect_file_chooser() as choose:
                    page.get_by_role("button",name="Preview a backup to restore",exact=True).click()
                choose.value.set_files(backup)
                dialog=page.get_by_role("dialog",name="Review backup before restoring")
                dialog.get_by_role("button",name="Replace current workspace data",exact=True).click()
                expect(dialog).to_contain_text("Restored. Close and reopen")
                desk.stop(pid,b); pid=b=None
                pid,b,page=launch(log,pw)
                drawer=open_task(page)
                with page.expect_download() as saved:
                    drawer.get_by_role("button",name="Download fixture.bin",exact=True).click()
                assert saved.value.path().read_bytes()==DATA
                # The timetable bridge sends exactly the restored fixture after reopening.
                result=page.evaluate("""() => new Promise(resolve => {
                  const done = ({data}) => {
                    if(data.type!=='school') return;
                    window.tgolDesktop.removeEventListener('message',done); resolve(data.rows);
                  };
                  setTimeout(() => resolve(null), 5000);
                  window.tgolDesktop.addEventListener('message',done);
                  window.tgolDesktop.postMessage('school');
                })""")
                assert result==portable["schoolRows"]
                print("PASS Electron attachment, portable restore, timetable bridge and byte-identical download after restart.",flush=True)
                page.keyboard.press("Escape")
                if sharing_fixture:
                    service,origin,accounts,password=signed_service(root,fixture)
                    sharing(page,origin,accounts,password)
                else:
                    main=page.get_by_role("navigation",name="Main")
                    expect(main.get_by_role("button",name="Shared Projects",exact=True)).to_have_count(0)
                    expect(page.locator("#main").get_by_role("button",name="Share",exact=True)).to_have_count(0)
                    print("PASS default Electron build shows no Shared Projects or Share controls.",flush=True)
            finally:
                if pid: desk.stop(pid,b)
                if service: desk.stop(service)


if __name__ == "__main__":
    args=argparse.ArgumentParser()
    args.add_argument("--root",type=Path,required=True)
    args.add_argument("--electron",type=Path,required=True)
    args.add_argument("--packaged", action="store_true", help="Launch the packaged app, not a source path.")
    args.add_argument("--sharing-fixture", action="store_true", help="Exercise the opt-in local-only test service.")
    ns=args.parse_args()
    run(ns.root.resolve(strict=True),ns.electron.resolve(strict=True),ns.packaged,ns.sharing_fixture)
