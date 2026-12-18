import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const compiled = await build({entryPoints:["app/street/district.ts"],bundle:true,platform:"node",format:"esm",write:false});
const {loginDestination,floorLogin,floorPath} = await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text).toString("base64"));

test("office chooser retains the requested screen and filters",()=>{
  for (const [team,next] of [["hq","/settings"],["hq","/reviews?view=deliverables&task=t1"],["hq","/?add=exchange"],["yt","/team/tasks?new=1"],["kr","/team/approvals?inbox=human&status=pending"],["team-test","/team/office/staff?as=team-test"]]) {
    const query = new URL(floorLogin(team,next),"https://office.invalid").searchParams;
    assert.equal(loginDestination(team,query.get("next")),next);
  }
});

test("login returns to the office for invalid destinations and mismatched teams",()=>{
  for (const path of ["/api/auth/logout","/login","//example.com","/hq/../settings","/hq\\example.com","/tasks/%2f","https://example.com"]) {
    assert.equal(loginDestination("hq",path),floorPath("hq"));
  }
  for (const path of ["/settings","/team?as=kr","/team?as=yt&as=kr"]) assert.equal(loginDestination("yt",path),floorPath("yt"));
});
