from pathlib import Path
import argparse
import concurrent.futures
import functools
import http.server
import json
import os
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request

from playwright.sync_api import expect, sync_playwright

def choose_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]

def web_route(page, origin, api_allowed, requests):
    def handle(route):
        url = route.request.url
        if not url.startswith(origin + "/"):
            return route.abort()
        if url.startswith(origin + "/api/"):
            requests.append(url)
            if not api_allowed:
                return route.abort()
        route.continue_()
    page.route("**/*", handle)

def task_create(page, title, description=None):
    page.locator('#main [data-a="newTask"]').filter(visible=True).first.click()
    name = page.locator("#f-title")
    name.fill(title)
    if description is not None:
        desc = page.locator("#f-desc")
        desc.click()
        expect(desc).to_be_focused()
        desc.fill(description)
        expect(name).to_have_value(title)
        expect(desc).to_have_value(description)
    page.locator("#f-submit").click()
    expect(name).to_have_count(0)

def test_project_views(page, project_name, task_title, already_open=False, dated=False):
    if not already_open:
        page.get_by_role("navigation", name="Main").get_by_role("button", name="Projects", exact=True).click()
        page.locator("#main").get_by_text(project_name, exact=True).first.click()
    expect(page.locator("#main h1")).to_have_text(project_name)
    tabs=page.get_by_role("navigation", name="Project views")
    for tab in ["Board", "List", "Table", "Calendar", "Timeline"]:
        tabs.get_by_role("button", name=tab, exact=True).click()
        expect(tabs.get_by_role("button",name=tab,exact=True)).to_have_attribute("aria-current", "page")
        if dated or tab in ["Board","List","Table"]:
            expect(page.locator("#main").get_by_text(task_title,exact=True).first).to_be_visible()
        if dated and tab=="Calendar":
            from datetime import date
            cell=page.locator('[data-drop-day="'+date.today().isoformat()+'"]')
            expect(cell.get_by_text(task_title,exact=True)).to_be_visible()
        if dated and tab=="Timeline":
            bar=page.locator('[data-bar="task-qa"]')
            expect(bar).to_have_count(1)
            assert bar.evaluate("(el)=>parseFloat(el.style.width)>=2*Number(el.dataset.dw)"), "Timeline did not span the start and due days"
    tabs.get_by_role("button",name="List",exact=True).click()
    if already_open:
        page.locator('[data-task-row="task-qa"] .ttl').press("Enter")
    else:
        page.locator("#main").get_by_text(task_title,exact=True).first.click()
    expect(page.locator("#layer")).to_contain_text(task_title)
    sub=page.get_by_role("textbox",name="Add subtask",exact=True).first
    sub.fill("Synthetic checklist item")
    sub.press("Enter")
    expect(page.locator("#layer").get_by_role("textbox",name="Edit subtask").first).to_have_value("Synthetic checklist item")
    comment=page.locator("#d-cmt")
    comment.fill("Synthetic comment via ordinary editor workflow.")
    page.locator('#layer [data-a="postComment"]').first.click()
    expect(page.locator("#layer")).to_contain_text("Synthetic comment via ordinary editor workflow.")

def test_local(browser, url):
    context=browser.new_context(viewport={"width":1280,"height":850},service_workers="block")
    page=context.new_page()
    page.set_default_timeout(7000)
    requests=[]
    web_route(page,url,False,requests)
    page.goto(url)
    task_create(page,"Offline synthetic task","Only in the browser fixture.")
    page.reload(wait_until="load")
    test_project_views(page,"My Board","Offline synthetic task")
    assert not requests, f"Local app unexpectedly attempted API calls: {requests}"
    context.close()
    print("PASS offline local mode: Create and reload task, Board/List/Table/Calendar/Timeline navigation, add subtask and comment, no API requests.",flush=True)

def call_api(origin, method, path, payload=None, token=None):
    encoded=None if payload is None else json.dumps(payload).encode()
    headers={"Accept":"application/json"}
    if payload is not None:
        headers["Content-Type"]="application/json"
    if token:
        headers["Authorization"]="Bearer "+token
    request=urllib.request.Request(origin+path,encoded,headers,method=method)
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request,timeout=8) as result:
            status,raw=result.status,result.read()
    except urllib.error.HTTPError as error:
        status,raw=error.code,error.read()
    return status,json.loads(raw) if raw else None

def expected(origin, status, method, path, payload=None, token=None):
    observed,result=call_api(origin,method,path,payload,token)
    assert observed == status, f"{method} {path}: expected {status}, got {observed}: {result}"
    return result

def build_fixture():
    from datetime import date, timedelta
    today=date.today().isoformat()
    yesterday=(date.today()-timedelta(days=1)).isoformat()
    return {
        "project":{
            "id":"project-qa","name":"API synthetic project","key":"QAT","description":"",
            "desc":"","status":"active","color":"indigo","icon":"folder",
        },
        "tasks":[{
            "id":"task-qa","key":"QAT-1","project":"project-qa",
            "title":"Initial synthetic task","desc":"Synthetic project fixture only.",
            "status":"todo","priority":"none","due":today,"start":yesterday,"assignee":None,
            "labels":[],"subtasks":[],"attachments":[],"deps":[],"estimate":None,
            "created":1,"updated":1,"order":1,"recur":None,"fav":False,
        }],
        "comments":[],"labels":[],"events":[],
    }

def provision_accounts(server, db):
    users=[(role,f"{role}@example.test","Synthetic"+role.title()) for role in ["owner","editor","outsider"]]
    password="Synthetic-fixture-password-42"
    for role,email,name in users:
        result=subprocess.run(
            ["node",str(server),"account","--db",str(db),"--email",email,"--name",name],
            input=password+"\n",encoding="utf-8",capture_output=True,timeout=12,
        )
        assert result.returncode==0, f"Synthetic account setup failed for {role}: {result.stderr}"
    return users,password

def authenticate_all(origin, accounts, password):
    return {role:expected(origin,200,"POST","/api/session",{"email":email,"password":password})
            for role,email,_ in accounts}

def exercise_api(origin, sessions, snapshot):
    owner,editor,outsider=[sessions[k]["token"] for k in ["owner","editor","outsider"]]
    created=expected(origin,201,"POST","/api/projects",{"snapshot":snapshot},owner)
    project_id=created["id"]
    route="/api/projects/"+project_id
    version=created["version"]
    assert created["role"]=="owner"
    assert all(row.get("id")!=project_id for row in expected(origin,200,"GET","/api/projects",token=outsider)["projects"])
    expected(origin,404,"GET",route,token=outsider)
    invitation=expected(origin,201,"POST",route+"/invites",{"email":"editor@example.test"},owner)
    editor_project=expected(origin,200,"POST","/api/invites/accept",{"token":invitation["token"]},editor)
    assert editor_project["id"]==project_id
    expected(origin,400,"POST","/api/invites/accept",{"token":invitation["token"]},editor)
    editor_loaded=expected(origin,200,"GET",route,token=editor)
    assert editor_loaded["version"]==version and editor_loaded["role"]=="editor"
    expected(origin,403,"POST",route+"/invites",{"email":"outsider@example.test"},editor)
    left,right=json.loads(json.dumps(created["snapshot"])),json.loads(json.dumps(created["snapshot"]))
    left["tasks"][0]["title"]="Owner concurrent edit"
    right["tasks"][0]["title"]="Editor concurrent edit"
    barrier=threading.Barrier(2)
    def save(token,draft):
        barrier.wait(timeout=5)
        return call_api(origin,"PUT",route,{"version":version,"snapshot":draft},token)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        pending=[pool.submit(save,owner,left),pool.submit(save,editor,right)]
        results=[f.result(timeout=10) for f in pending]
    assert sorted(status for status,_ in results)==[200,409], results
    winner=next(doc for status,doc in results if status==200)
    final=expected(origin,200,"GET",route,token=editor)
    assert winner["version"]==version+1==final["version"]
    assert winner["snapshot"]["tasks"][0]["title"]==final["snapshot"]["tasks"][0]["title"]
    eid=next(member["id"] for member in final["members"] if member["role"]=="editor")
    expected(origin,403,"DELETE",route+"/members/"+eid,token=editor)
    expected(origin,204,"DELETE",route+"/members/"+eid,token=owner)
    expected(origin,404,"GET",route,token=editor)
    expected(origin,404,"PUT",route,{"version":final["version"],"snapshot":right},editor)
    assert expected(origin,200,"GET",route,token=owner)["snapshot"]==winner["snapshot"]
    print("PASS local backend: owner/editor invite+redeem, outsider isolation, editor admin denied, concurrent saves give one commit/one conflict, revoke takes effect and winning snapshot stays intact.",flush=True)

def exercise_capacity(origin, sessions):
    owner=sessions["owner"]["token"]
    cap=1024*1024
    def sized_fixture(count):
        data=build_fixture()
        first=data["tasks"][0]
        data["project"]["name"]=f"Capacity fixture with {count} tasks"
        data["tasks"]=[
            dict(first,id=f"cap-{i}",key=f"QAT-{i}",title=f"Synthetic capacity task {i}",
                 desc="a"*512,order=i, deps=[f"cap-{i-1}"] if i%20 == 1 else [],
                 subtasks=[{"id":f"sub-{i}","title":"Synthetic check", "done":False}] if i%20 == 0 else [])
            for i in range(count)
        ]
        return data
    def size(payload):
        return len(json.dumps(payload).encode("utf-8"))
    def reject_oversized(method, route, payload):
        # The service rejects the declared size before reading a body. Wait for
        # that response before transmitting it: Windows can abort when a client
        # is still pushing a large body onto an already rejected connection.
        from http.client import HTTPConnection
        from urllib.parse import urlsplit
        address=urlsplit(origin)
        client=HTTPConnection(address.hostname,address.port,timeout=8)
        try:
            client.putrequest(method,route)
            client.putheader("Content-Type","application/json")
            client.putheader("Content-Length",str(size(payload)))
            client.putheader("Authorization","Bearer "+owner)
            client.endheaders()
            result=client.getresponse()
            assert result.status==413, (result.status,result.read())
            result.read()
        finally:
            client.close()
    def poll_size(route, doc):
        from urllib.parse import urlencode
        known=urlencode({"version":doc["version"],"roster":doc["rosterTag"]})
        request=urllib.request.Request(origin+route+"?"+known,headers={"Authorization":"Bearer "+owner})
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(request,timeout=5) as response:
            assert response.status==204
            return len(response.read())
    for count in [50,500]:
        fixture=sized_fixture(count)
        created=expected(origin,201,"POST","/api/projects",{"snapshot":fixture},owner)
        route="/api/projects/"+created["id"]
        current=expected(origin,200,"GET",route,token=owner)
        assert len(current["snapshot"]["tasks"])==count
        assert current["snapshot"]["tasks"][1]["deps"]==["cap-0"]
        assert current["snapshot"]["tasks"][0]["subtasks"][0]["title"]=="Synthetic check"
        raw=poll_size(route,current)
        assert raw==0
        print(f"PASS {count}-task shared fixture: {size({'snapshot':fixture}):,} request bytes and {raw} unchanged poll bytes.",flush=True)
        if count==500:
            candidate=current["snapshot"]
            for item in candidate["tasks"]:
                item["desc"]="x"*1600
            body={"version":current["version"],"snapshot":candidate}
            room=cap-size(body)
            assert 0 < room
            extra, remainder=divmod(room,len(candidate["tasks"]))
            for index,item in enumerate(candidate["tasks"]):
                item["desc"]+="x"*(extra+(index<remainder))
            assert size(body)==cap
            committed=expected(origin,200,"PUT",route,body,owner)
            assert committed["version"]==current["version"]+1
            body["version"]=committed["version"]
            candidate["tasks"][0]["desc"]+="x"
            assert size(body)==cap+1
            reject_oversized("PUT",route,body)
            final=expected(origin,200,"GET",route,token=owner)
            assert final["version"]==committed["version"] and final["snapshot"]==committed["snapshot"]
    large={"snapshot":sized_fixture(2000)}
    assert size(large)>cap
    reject_oversized("POST","/api/projects",large)
    print("PASS capacity: exactly 1 MiB accepted; 1 byte over and a 2,000-task oversized copy refused without changing the saved project.",flush=True)


def start_server(root, dist):
    db=Path(tempfile.mkdtemp(prefix="TGOL-Multiplayer-QA-"))/"workspaces.sqlite"
    server=root/"server"/"local-server.mjs"
    accounts,password=provision_accounts(server,db)
    port=choose_port()
    logfile=db.parent/"server.log"
    with logfile.open("w",encoding="utf-8") as log:
        process=subprocess.Popen(
            ["node",str(server),"serve","--port",str(port),"--db",str(db),"--dist",str(dist)],
            cwd=root,stdout=log,stderr=subprocess.STDOUT,
        )
    origin=f"http://127.0.0.1:{port}"
    for _ in range(80):
        if process.poll() is not None:
            raise RuntimeError(f"Fixture server exited; see {logfile}")
        try:
            with urllib.request.urlopen(origin,timeout=.3) as response:
                if response.status==200:
                    return process,origin,accounts,password
        except OSError:
            pass
        time.sleep(.1)
    process.terminate()
    process.wait(10)
    raise RuntimeError(f"Fixture server did not become ready; see {logfile}")

def open_shared_page(page):
    page.get_by_role("button",name="Shared Projects",exact=True).first.click()
    expect(page.locator(".shared-page h1")).to_have_text("Shared Projects")

def login_ui(browser,origin,email,password):
    context=browser.new_context(viewport={"width":1280,"height":850},service_workers="block")
    page=context.new_page()
    page.set_default_timeout(10000)
    web_route(page,origin,True,[])
    errors=[]
    page.on("pageerror",lambda error:errors.append(str(error)))
    page.goto(origin,wait_until="load")
    open_shared_page(page)
    page.locator("#shared-email").fill(email)
    page.locator("#shared-password").fill(password)
    page.locator(".shared-page").get_by_role("button",name="Sign in",exact=True).click()
    expect(page.locator("#shared-password")).to_have_count(0)
    return context,page,errors

def shared_row(page,name):
    return page.locator(".shared-project-list .shared-project-row").filter(has_text=name)

def open_shared_project(page,name):
    shared_row(page,name).get_by_role("button",name="Open",exact=True).click()
    expect(page.locator("#main h1")).to_have_text(name)
    expect(page.locator(".shared-status")).to_contain_text("Shared")

def issue_ui_invite(page,email):
    page.locator(".shared-status").get_by_role("button",name="Manage sharing",exact=True).click()
    page.locator("#shared-invite-email").fill(email)
    page.get_by_role("button",name="Create invitation",exact=True).click()
    code=page.locator("#shared-new-code")
    expect(code).to_be_visible()
    expect(page.get_by_role("button",name="Copy invitation code",exact=True)).to_be_visible()
    return code.input_value()

def accept_ui_invite(page,token):
    page.get_by_role("button",name="Accept invitation",exact=True).first.click()
    chooser=page.locator("#shared-invite-code")
    expect(chooser).to_be_visible()
    chooser.fill(token)
    page.get_by_role("dialog").get_by_role("button",name="Accept invitation",exact=True).click()
    expect(chooser).to_have_count(0)

def read_until(origin, token, project_id, predicate):
    endpoint="/api/projects/"+project_id
    deadline=time.monotonic()+10
    while time.monotonic()<deadline:
        code,body=call_api(origin,"GET",endpoint,token=token)
        if code==200 and predicate(body):
            return body
        time.sleep(.1)
    raise AssertionError("Expected shared data did not commit to the fixture server")

def exercise_browser(origin, sessions, accounts, password):
    owner=sessions["owner"]["token"]
    snapshot=build_fixture()
    snapshot["project"]["name"]="Browser shared QA Project"
    snapshot["tasks"].append(dict(snapshot["tasks"][0],id="spare-qa",key="QAT-2",title="Unassigned synthetic task",order=2))
    snapshot["tasks"].append(dict(snapshot["tasks"][0],id="owner-qa",key="QAT-3",title="Owner-only assigned synthetic task",assignee=sessions["owner"]["user"]["id"],order=3))
    project=expected(origin,201,"POST","/api/projects",{"snapshot":snapshot},owner)
    name=project["snapshot"]["project"]["name"]
    title=project["snapshot"]["tasks"][0]["title"]
    pid=project["id"]
    with sync_playwright() as manager:
        browser=manager.chromium.launch(channel="msedge",headless=True)
        users={role:login_ui(browser,origin,email,password) for role,email,_ in accounts}
        owner_page=users["owner"][1]
        editor_page=users["editor"][1]
        outsider_page=users["outsider"][1]
        expect(shared_row(editor_page,name)).to_have_count(0)
        expect(shared_row(outsider_page,name)).to_have_count(0)
        open_shared_project(owner_page,name)
        invite=issue_ui_invite(owner_page,"editor@example.test")
        owner_page.locator("#shared-ui-dialog").get_by_role("button",name="Cancel",exact=True).click()
        owner_writes=[]
        def hold_owner_save(route):
            if route.request.method == "PUT":
                owner_writes.append(route)
                return
            route.fallback()
        project_url=origin+"/api/projects/"+pid
        owner_page.route(project_url,hold_owner_save)
        owner_page.locator('button[data-board-task][data-id="task-qa"]').press("Enter")
        title="Synthetic title saved while a teammate joined"
        owner_title=owner_page.get_by_role("textbox",name="Task title")
        owner_title.fill(title)
        owner_title.press("Tab")
        expect(owner_page.locator(".shared-connection")).to_contain_text("Saving")
        for _ in range(40):
            if owner_writes: break
            owner_page.wait_for_timeout(100)
        assert len(owner_writes)==1
        accept_ui_invite(editor_page,invite)
        if shared_row(editor_page,name).count():
            open_shared_project(editor_page,name)
        else:
            expect(editor_page.locator("#main h1")).to_have_text(name)
        owner_page.unroute(project_url,hold_owner_save)
        owner_writes[0].continue_()
        read_until(origin,owner,pid,lambda doc:doc["snapshot"]["tasks"][0]["title"]==title)
        expect(owner_page.locator(".shared-connection")).to_contain_text("Saved to server")
        expect(owner_title).to_have_value(title)
        owner_page.locator("#layer").get_by_role("button",name="Close",exact=True).first.click()
        owner_tabs=owner_page.get_by_role("navigation",name="Project views")
        owner_tabs.get_by_role("button",name="List",exact=True).click()
        owner_assignee=owner_page.locator('[data-task-row="task-qa"] [data-pop="assignee"]')
        owner_assignee.click()
        owner_page.locator('#layer .pop').get_by_text("SyntheticEditor",exact=True).click()
        editor_id=sessions["editor"]["user"]["id"]
        read_until(origin,owner,pid,lambda doc:doc["snapshot"]["tasks"][0]["assignee"]==editor_id)
        expect(owner_assignee).to_contain_text("SyntheticEditor")
        print("PASS owner assigned a teammate who joined during an in-flight save without reopening the project.",flush=True)
        editor_tabs=editor_page.get_by_role("navigation",name="Project views")
        editor_tabs.get_by_role("button",name="List",exact=True).click()
        expect(editor_page.locator('[data-task-row="task-qa"]')).to_contain_text("SyntheticEditor",timeout=12000)
        for person, target, visible in [("editor",editor_page,True),("owner",owner_page,False)]:
            toolbar=target.locator(".shared-status")
            toolbar.get_by_role("button",name="My Tasks",exact=True).click()
            item=target.locator("#main").get_by_text(title,exact=True)
            if visible:
                expect(item.first).to_be_visible()
            else:
                expect(item).to_have_count(0)
            owner_item=target.locator("#main").get_by_text("Owner-only assigned synthetic task",exact=True)
            if person=="owner": expect(owner_item.first).to_be_visible()
            else: expect(owner_item).to_have_count(0)
            expect(target.locator("#main").get_by_text("Unassigned synthetic task",exact=True)).to_have_count(0)
            toolbar.get_by_role("button",name="Back to project",exact=True).click()
            expect(target.locator("#main h1")).to_have_text(name)
        print("PASS scoped My Tasks shows assigned work only for its authenticated assignee.",flush=True)
        test_project_views(editor_page,name,title,already_open=True,dated=True)
        editor_page.locator("#layer").get_by_role("button",name="Close",exact=True).first.click()
        editor_tabs.get_by_role("button",name="Board",exact=True).click()
        editor_page.locator('[data-drag-card="task-qa"]').drag_to(editor_page.locator('[data-col-body="done"]'))
        read_until(origin,owner,pid,lambda doc:doc["snapshot"]["tasks"][0]["status"]=="done")
        expect(editor_page.locator('[data-col-body="done"] [data-drag-card="task-qa"]')).to_be_visible()
        print("PASS shared assignment visible in both sessions and Board move to Done committed.",flush=True)
        done_card=editor_page.locator('[data-col-body="done"] [data-drag-card="task-qa"]')
        done_card.get_by_role("button",name=title,exact=True).focus()
        done_card.get_by_role("button",name="Reopen",exact=True).press("Space")
        read_until(origin,owner,pid,lambda doc:doc["snapshot"]["tasks"][0]["status"]=="todo")
        todo_card=editor_page.locator('[data-col-body="todo"] [data-drag-card="task-qa"]')
        expect(todo_card.get_by_role("button",name=title,exact=True)).to_be_focused()
        todo_card.get_by_role("button",name="Mark complete",exact=True).press("Enter")
        read_until(origin,owner,pid,lambda doc:doc["snapshot"]["tasks"][0]["status"]=="done")
        expect(done_card.get_by_role("button",name=title,exact=True)).to_be_focused()
        print("PASS the shared editor can reopen and complete a task using the keyboard; focus follows each move.",flush=True)
        read_until(origin,owner,pid,lambda doc:
            any(sub["title"]=="Synthetic checklist item" for sub in doc["snapshot"]["tasks"][0]["subtasks"])
            and any("Synthetic comment" in c["text"] for c in doc["snapshot"]["comments"]))
        expect(shared_row(outsider_page,name)).to_have_count(0)
        editor_id=sessions["editor"]["user"]["id"]
        expected(origin,204,"DELETE","/api/projects/"+pid+"/members/"+editor_id,token=owner)
        expect(editor_page.locator(".shared-status")).to_have_count(0,timeout=12000)
        expect(editor_page.locator("#main")).not_to_contain_text(title)
        notice=editor_page.get_by_role("region",name="You no longer have access to this shared project.")
        expect(notice).to_be_focused()
        expect(notice).not_to_contain_text("could not confirm")
        expect(shared_row(editor_page,name)).to_have_count(0)
        editor_page.get_by_role("navigation",name="Main").get_by_role("button",name="Projects",exact=True).click()
        expect(notice).to_be_visible()
        notice.get_by_role("button",name="Dismiss",exact=True).press("Enter")
        expect(notice).to_have_count(0)
        expect(editor_page.locator("#main-content")).to_be_focused()
        editor_page.get_by_role("navigation",name="Main").get_by_role("button",name="Shared Projects",exact=True).click()

        token=expected(origin,201,"POST","/api/projects/"+pid+"/invites",{"email":"editor@example.test"},owner)["token"]
        accept_ui_invite(editor_page,token)
        if shared_row(editor_page,name).count():
            open_shared_project(editor_page,name)
        expect(editor_page.locator(".shared-status")).to_be_visible()
        editor_page.get_by_role("navigation",name="Project views").get_by_role("button",name="Board",exact=True).click()
        held=[]
        def hold_editor_save(route):
            if route.request.method == "PUT":
                held.append(route)
                return
            route.fallback()
        editor_page.route(origin+"/api/projects/"+pid,hold_editor_save)
        editor_page.locator('button[data-board-task][data-id="task-qa"]').press("Enter")
        field=editor_page.get_by_role("textbox",name="Task title")
        field.fill("Synthetic unconfirmed edit")
        field.press("Tab")
        expect(editor_page.locator(".shared-connection")).to_contain_text("Saving")
        for _ in range(40):
            if held: break
            editor_page.wait_for_timeout(100)
        assert len(held)==1
        expected(origin,204,"DELETE","/api/projects/"+pid+"/members/"+editor_id,token=owner)
        held[0].continue_()
        expect(notice).to_be_focused(timeout=12000)
        expect(notice).to_contain_text("could not confirm")
        expect(editor_page.get_by_text("Synthetic unconfirmed edit",exact=True)).to_have_count(0)
        expect(editor_page.locator(".drawer")).to_have_count(0)
        print("PASS revoke notice persists on local navigation and explains unconfirmed edits without keeping shared data visible.",flush=True)
        for role,(_,_,errors) in users.items():
            assert not errors, f"{role} browser runtime errors: {errors}"
        browser.close()
    print("PASS browser shared mode: real sign-in in three independent contexts, UI invite/redeem, outsider project absent, editor task visible on all five dated views, subtask/comment reached owner-visible backend; active editor projection closed after owner revoked access.",flush=True)

def run():
    parser=argparse.ArgumentParser()
    parser.add_argument("--dist",type=Path,required=True)
    parser.add_argument("--root",type=Path,help="Optional integrated source root with server/local-server.mjs")
    parser.add_argument("--shared-browser",action="store_true",help="Also test the integrated shared frontend with three browser profiles")
    args=parser.parse_args()
    if args.root:
        process,origin,accounts,password=start_server(args.root.resolve(strict=True),args.dist.resolve(strict=True))
        try:
            sessions=authenticate_all(origin,accounts,password)
            exercise_api(origin,sessions,build_fixture())
            exercise_capacity(origin,sessions)
            if args.shared_browser:
                exercise_browser(origin,sessions,accounts,password)
        finally:
            process.terminate()
            process.wait(10)
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def log_message(self,*args):
            pass
    instance=http.server.ThreadingHTTPServer(("127.0.0.1",0),
         functools.partial(QuietHandler,directory=str(args.dist.resolve(strict=True))))
    threading.Thread(target=instance.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as manager:
            browser=manager.chromium.launch(channel="msedge",headless=True)
            test_local(browser,f"http://127.0.0.1:{instance.server_port}")
            browser.close()
    finally:
        instance.shutdown()
if __name__=="__main__":
    run()
