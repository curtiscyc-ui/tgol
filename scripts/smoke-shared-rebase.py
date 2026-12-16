"""Two-window conflict test on fictional test projects only."""
import argparse
import importlib.util
import json
from pathlib import Path

here = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("multiplayer_fixture", here / "smoke-multiplayer.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def start_project(origin, sessions, name):
    data=m.build_fixture()
    data["project"]["name"]=name
    data["tasks"].append(dict(data["tasks"][0],id="second-qa",key="QAT-2",title="Second synthetic task",order=2))
    owner=sessions["owner"]["token"]
    editor=sessions["editor"]["token"]
    created=m.expected(origin,201,"POST","/api/projects",{"snapshot":data},owner)
    route="/api/projects/"+created["id"]
    code=m.expected(origin,201,"POST",route+"/invites",{"email":"editor@example.test"},owner)
    m.expected(origin,200,"POST","/api/invites/accept",{"token":code["token"]},editor)
    return created["id"],route


def rename(page, record, value):
    page.locator(f'button[data-board-task][data-id="{record}"]').press("Enter")
    field=page.get_by_role("textbox",name="Task title")
    m.expect(field).to_be_visible()
    field.fill(value)
    field.press("Tab")


def scenario(browser, origin, sessions, accounts, password, same_task=False, deleted=False):
    title="Fixture overlapping edits" if same_task else "Fixture delete racing edit" if deleted else "Fixture separate edits"
    pid,route=start_project(origin,sessions,title)
    us,first,_=m.login_ui(browser,origin,accounts[0][1],password)
    them,second,_=m.login_ui(browser,origin,accounts[1][1],password)
    token=sessions["owner"]["token"]
    try:
        m.open_shared_project(first,title)
        m.open_shared_project(second,title)
        staged=[]
        attempts=[]
        def delay_first_request(reqroute):
            if reqroute.request.method == "PUT":
                attempts.append(json.loads(reqroute.request.post_data))
                if len(attempts)==1:
                    staged.append(reqroute)
                    return
            reqroute.fallback()
        first.route(origin+route,delay_first_request)
        rename(first,"task-qa","Owner task edit")
        m.expect(first.locator(".shared-connection")).to_contain_text("Saving")
        if deleted:
            current=m.expected(origin,200,"GET",route,token=token)
            current["snapshot"]["tasks"]=current["snapshot"]["tasks"][1:]
            m.expected(origin,200,"PUT",route,{"version":current["version"],"snapshot":current["snapshot"]},token)
        else:
            rename(second, "task-qa" if same_task else "second-qa","Teammate task edit")
            m.expect(second.locator(".shared-connection")).to_contain_text("Saved to server")
        assert len(staged)==1
        staged[0].continue_()
        if same_task or deleted:
            m.expect(first.locator(".shared-connection")).to_contain_text("Conflict")
            first.locator(".drawer").get_by_role("button",name="Review server version").click()
            review=first.locator("#shared-ui-dialog")
            if same_task:
                review.locator("summary").get_by_text("Teammate task edit",exact=True).click()
                m.expect(review).to_contain_text("Owner task edit")
                m.expect(review).to_contain_text("Teammate task edit")
            else:
                m.expect(review).to_contain_text("not replayed")
            assert len(attempts)==1
            remote=m.expected(origin,200,"GET",route,token=token)
            actual={t["id"]:t["title"] for t in remote["snapshot"]["tasks"]}
            assert actual.get("task-qa")==("Teammate task edit" if same_task else None)
        else:
            m.expect(first.locator(".shared-connection")).to_contain_text("Saved to server",timeout=12000)
            m.read_until(origin,token,pid,lambda d: [t["title"] for t in d["snapshot"]["tasks"]]==["Owner task edit","Teammate task edit"])
            assert len(attempts)==2 and attempts[0]["version"]<attempts[1]["version"]
            first.keyboard.press("Escape")
            second.keyboard.press("Escape")
            m.expect(first.locator("#main").get_by_text("Teammate task edit",exact=True).first).to_be_visible(timeout=12000)
            m.expect(second.locator("#main").get_by_text("Owner task edit",exact=True).first).to_be_visible(timeout=12000)
        print("PASS: "+title,flush=True)
    finally:
        us.close()
        them.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--dist",type=Path,required=True)
    dist=parser.parse_args().dist.resolve(strict=True)
    root=here.parent
    process,origin,accounts,password=m.start_server(root,dist)
    try:
        sessions=m.authenticate_all(origin,accounts,password)
        with m.sync_playwright() as p:
            browser=p.chromium.launch(channel="msedge",headless=True)
            scenario(browser,origin,sessions,accounts,password)
            scenario(browser,origin,sessions,accounts,password,same_task=True)
            scenario(browser,origin,sessions,accounts,password,deleted=True)
            browser.close()
    finally:
        process.terminate()
        process.wait(10)
