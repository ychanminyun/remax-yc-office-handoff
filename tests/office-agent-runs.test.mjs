import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { build } from "esbuild";

const compiled = await build({
  stdin: {
    contents: [
      'export { notionShortsSchema, runNotionShorts } from "./worker/notion-shorts.ts";',
      'export { officePrompts, promptSchema, ensurePromptRetention } from "./worker/office-prompts.ts";',
      'export { sharedAssets, purgeSharedAssets } from "./worker/shared-assets.ts";',
      'export { promptExpiry } from "./workspace/prompt-documents.ts";',
      'export { uploadCalendarContext, appendUploadCalendarContext } from "./workspace/upload-calendar-context.ts";',
      'export { calendarDays } from "./workspace/work-calendar.ts";',
      'export { runOfficeAgents } from "./worker/office-agent-runs.ts";',
      'export { officeTrash, purgeExpiredTrash, insertTrash, trashRecordAt } from "./worker/office-trash.ts";',
      'export { managementSchema, officeManagement } from "./worker/office-management.ts";',
      'export { notionOAuthSchema } from "./worker/notion-calendar-oauth.ts";',
      'export { notionUploadCallback, notionUploads, notionUploadSchema, syncNotionUploads } from "./worker/notion-upload-calendar.ts";',
    ].join("\n"),
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { officeTrash, purgeExpiredTrash, insertTrash, trashRecordAt, uploadCalendarContext, appendUploadCalendarContext, calendarDays, sharedAssets, purgeSharedAssets, promptExpiry, managementSchema, notionShortsSchema, officeManagement, runNotionShorts, runOfficeAgents, officePrompts, promptSchema, ensurePromptRetention, notionUploadCallback, notionUploads, notionOAuthSchema, notionUploadSchema, syncNotionUploads } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec([
    "CREATE TABLE office_teams (id TEXT PRIMARY KEY, config TEXT, template TEXT)",
    "CREATE TABLE office_prompt_department_layout (team TEXT, departments TEXT)",
    "CREATE TABLE office_geometry (team TEXT, rooms TEXT)",
    "INSERT INTO office_teams VALUES ('yt','{}','yt')",
    ...managementSchema,
    ...notionShortsSchema,
    ...notionUploadSchema,
  ].join(";\n"));
  const db = {
    async exec(query) { sql.exec(query); },
    prepare(query, args = []) {
      const execute = () => sql.prepare(query);
      return {
        bind(...values) { return db.prepare(query, values); },
        async first() { return execute().get(...args) ?? null; },
        async all() { return { results: execute().all(...args) }; },
        syncRun() {
          return /^SELECT\b|\bRETURNING\b/i.test(query) ? { results: execute().all(...args) } : { meta: execute().run(...args) };
        },
        async run() { return this.syncRun(); },
      };
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const results = statements.map(statement => statement.syncRun());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { sql, db };
}

const member = { admin: false, team: "yt", key: "test", name: "팀원" };
const manager = { ...member, admin: true, name: "관리자" };
const env = { OPENAI_API_KEY: "test-fixture" };
function post(db, route, data, actor = member) {
  return officeManagement(route, new Request("https://office.test/api/teams/" + route + "?team=yt", {
    method: "POST", body: JSON.stringify(data),
  }), db, actor, env);
}

async function submit(db, prompt) {
  const response = await post(db, "office-jobs", { prompt, targets: [{ id: "yt-ed" }] });
  assert.equal(response.status, 201, await response.text());
}

test("the team lead completes routine work, escalates only decisions, and identifies missing inputs", async () => {
  const { sql, db } = database();
  for (const prompt of ["교정", "외부 게시", "자료 누락"]) await submit(db, prompt);
  const job = prompt => sql.prepare("SELECT j.*,a.result,a.lead,a.review,a.issue,s.started_at AS startedAt FROM office_job_log j"
    + " JOIN office_agent_runs a ON j.id=a.job_id LEFT JOIN office_job_starts s ON s.job_id=j.id WHERE j.prompt=?").get(prompt);
  const readRequests = () => sql.prepare("SELECT r.*,a.human_decision,a.job_id FROM office_approval_requests r"
    + " JOIN office_approval_routing a ON r.id=a.request_id").all();
  let modelCalls = 0;
  const model = async (instructions, data) => {
    modelCalls++;
    if (instructions.includes("staff agent")) {
      const running = job(data.request);
      assert.equal(running.status, "running");
      assert.ok(running.startedAt >= running.assigned_at && running.startedAt <= Date.now());
      assert.equal(data.agent, "편집");
      assert.equal(data.department, "쇼츠 편집실");
      return { result: "작성한 결과", limitation: data.assignment === "자료 누락" ? "인터뷰 원문이 필요합니다." : "" };
    }
    assert.equal(data.teamLead, "쇼츠 리드");
    assert.equal(data.previousResult, "작성한 결과");
    if (data.assignment === "외부 게시") return { decision: "human", summary: "게시 초안을 검토했어요.", reason: "공개 게시 여부를 결정해 주세요." };
    if (data.assignment === "자료 누락") {
      assert.equal(data.limitation, "인터뷰 원문이 필요합니다.");
      return { decision: "needs_input", summary: "팀에서 진행 중입니다.", reason: "인터뷰 원문이 필요합니다." };
    }
    return { decision: "complete", summary: "교정을 승인했어요.", reason: "" };
  };

  const initial = job("교정");
  assert.equal((await post(db, "office-jobs", { action: "status", id: initial.id, version: initial.version, status: "completed" })).status, 409);
  assert.equal((await post(db, "approval-requests", { action: "submit", id: crypto.randomUUID() })).status, 400);
  await runOfficeAgents(db, {});
  assert.equal(job("교정").status, "queued");
  assert.equal(job("교정").startedAt, null);

  await Promise.all([runOfficeAgents(db, env, model), runOfficeAgents(db, env, model)]);
  assert.equal(modelCalls, 3);
  assert.equal(job("교정").status, "team_review");
  await Promise.all([runOfficeAgents(db, env, model), runOfficeAgents(db, env, model)]);
  assert.equal(modelCalls, 6);
  assert.equal(job("교정").status, "completed");
  assert.equal(job("교정").lead, "쇼츠 리드");
  assert.equal(job("외부 게시").status, "awaiting_approval");
  assert.equal(job("자료 누락").status, "needs_input");
  assert.equal(job("자료 누락").issue, "인터뷰 원문이 필요합니다.");
  const requests = readRequests();
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.sender, "쇼츠 리드");
  assert.equal(request.sender_role, "lead");
  assert.equal(request.human_decision, "공개 게시 여부를 결정해 주세요.");
  assert.equal(request.job_id, job("외부 게시").id);

  const readReply = await officeManagement("approval-requests",
    new Request("https://office.test/api/teams/approval-requests?team=all"), db, manager, env);
  const listed = (await readReply.json()).items[0];
  assert.equal(listed.automated, 1);
  assert.equal(listed.humanDecision, request.human_decision);

  const firstStart = job("외부 게시").startedAt;
  const review = { action: "decide", id: request.id, status: "reconsider", reason: "제목을 수정하세요." };
  assert.equal((await post(db, "approval-requests", review)).status, 403);
  assert.equal((await post(db, "approval-requests", review, manager)).status, 200);
  assert.equal(job("외부 게시").status, "queued");
  await runOfficeAgents(db, env, async (instructions, data) => {
    assert.equal(data.feedback, "제목을 수정하세요.");
    return model(instructions, data);
  });
  await runOfficeAgents(db, env, model);
  const next = readRequests().find(item => item.id !== request.id);
  assert.equal((await post(db, "approval-requests", { action: "decide", id: next.id, status: "accepted" }, manager)).status, 200);
  assert.equal(job("외부 게시").status, "human_approved");
  assert.equal(job("외부 게시").startedAt, firstStart);
  assert.equal((await post(db, "approval-requests", { action: "decide", id: next.id, status: "accepted" }, manager)).status, 409);
});

test("Notion upload calendar reads dated rows with their details and retains the previous result on failure", async t => {
  const {db}=database();
  const id="19876543-a000-4000-8000-000000000002";
  const page = {
    id, url:"https://app.notion.com/p/"+id,
    properties:{
      "Schedule Date":{type:"date",date:{start:"2026-12-18T17:03:00-05:00"}},
      Name:{type:"title",title:[{plain_text:"게시 일정"}]},
      Category:{type:"select",select:{name:"유튜브 쇼츠"}},
      "Job Status":{type:"multi_select",multi_select:[{name:"작업 필요"},{name:"답변 대기"}]},
      Sort:{type:"multi_select",multi_select:[{name:"편집팀"},{name:"검토팀"}]},
      Link:{type:"files",files:[
        {type:"external",external:{url:"https://example.com/media"}},
        {type:"external",external:{url:"https://example.com/media"}},
        {type:"external",external:{url:"javascript:fixture"}},
      ]},
    },
  };
  let failed=false;
  let date = "2026-12-18T17:03:00-05:00";
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(new URL(url).origin,"https://api.notion.com");
    if (failed) return new Response(null,{status:403});
    if (options.method==="GET") return Response.json({data_sources:[{id}]});
    assert.equal(JSON.parse(options.body).filter.and[0].property,"Schedule Date");
    return Response.json({results:[{...page,properties:{...page.properties,"Schedule Date":{date:{start:date}}}}]});
  });
  const env={NOTION_UPLOAD_CALENDAR_TOKEN:"fixture",NOTION_UPLOAD_DATABASE:"00000000-0000-4000-8000-000000000010"};
  const req=new Request("https://office.test/api/teams/notion-upload-calendar");
  await syncNotionUploads(db,env,Date.parse("2026-12-18T18:00:00Z"));
  let state=await (await notionUploads(req,db,env,"fixture-session")).json();
  assert.deepEqual(state.entries,[{
    id,title:"게시 일정",startsAt:Date.parse(date),allDay:false,category:["유튜브 쇼츠"],
    status:["작업 필요","답변 대기"],sort:["편집팀","검토팀"],links:["https://example.com/media"],url:page.url,
  }]);
  date="2026-12-21";
  await syncNotionUploads(db,env,Date.parse("2026-12-18T18:05:00Z"));
  state=await (await notionUploads(req,db,env,"fixture-session")).json();
  assert.equal(state.entries.length,1);
  assert.equal(state.entries[0].startsAt,Date.parse("2026-12-21T00:00:00-05:00"));
  assert.equal(state.entries[0].allDay,true);
  failed=true;
  await syncNotionUploads(db,env,Date.parse("2026-12-18T18:10:00Z"));
  state=await (await notionUploads(req,db,env,"fixture-session")).json();
  assert.equal(state.entries.length,1);
  assert.match(state.issue,/권한/);
  assert.equal(state.lastSync,Date.parse("2026-12-18T18:05:00Z"));
});

test("schedule context prioritizes requested dates and keeps instructions and files separate",()=>{
  const now=Date.parse("2026-12-18T16:00:00-05:00");
  assert.deepEqual(calendarDays("2026-12-18","nearby"),["2026-12-17","2026-12-18","2026-12-19"]);
  const build=(date,title)=>({id:title,title,startsAt:Date.parse(date+"T18:00:00-05:00"),allDay:false,
    category:["쇼츠"],sort:["편집"],status:["검토 대기"],links:["https://example.com/temporary-file"],url:"https://app.notion.com/p/example"});
  const entries=[build("2026-12-18","오늘 게시"),build("2027-01-06","요청 일정"),build("2027-03-01","나중 일정")];
  const context=uploadCalendarContext(entries,"2027년 1월 6일 게시 준비",now,now);
  assert.deepEqual(context.entries.map(row=>row.name),["요청 일정","오늘 게시"]);
  const text=appendUploadCalendarContext("게시 시각 확인",context);
  assert.match(text,/참고 데이터/);
  assert.match(text,/검토 대기/);
  assert.doesNotMatch(text,/temporary-file|나중 일정/);
  const long="가".repeat(12000);
  assert.equal(appendUploadCalendarContext(long,context),long);
});

test("staff and team leads in each office receive publishing calendar context in the existing job workflow",async()=>{
  const {sql,db}=database();
  sql.exec("INSERT INTO office_teams VALUES ('hq','{}','admin'),('kr','{}','kr')");
  const event={id:crypto.randomUUID(),title:"공용 업로드 검증",startsAt:Date.now(),allDay:false,
    category:["유튜브 쇼츠"],status:["편집 중"],sort:["검증 담당"],links:[],url:"https://app.notion.com/p/calendar-fixture"};
  sql.prepare("INSERT INTO office_notion_upload_calendar(id,entries,synced_at) VALUES(1,?,?)")
    .run(JSON.stringify([event]),Date.now());
  for (const [team,id] of [["hq","hq-copy"],["yt","yt-ed"],["kr","kr-cp"]]) {
    const request=new Request("https://office.test/api/teams/office-jobs?team="+team,{
      method:"POST",body:JSON.stringify({prompt:"공용 업로드 검증 일정에 맞춰 초안을 만들어 주세요.",targets:[{id}]}),
    });
    const accepted=await officeManagement("office-jobs",request,db,{...member,team,admin:team==="hq"},env);
    assert.equal(accepted.status,201,await accepted.text());
  }
  let received=0;
  const model=async (instructions,data)=>{
    assert.equal(data.publishingCalendar.entries[0].name,event.title);
    assert.deepEqual(data.publishingCalendar.entries[0].jobStatus,["편집 중"]);
    received++;
    return instructions.includes("staff agent") ? {result:"일정에 맞춘 초안",limitation:""}
      : {decision:"complete",summary:"게시 일정에 맞춰 검토함",reason:""};
  };
  await runOfficeAgents(db,env,model);
  await runOfficeAgents(db,env,model);
  assert.equal(received,6);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM office_job_log WHERE status='completed'").get().n,3);
});

test("company calendar OAuth binds approval to the administrator session, encrypts grants and refreshes before reading",async t=>{
  const {db,sql}=database();
  sql.exec(notionOAuthSchema.join(";"));
  const env={NOTION_CALENDAR_ENCRYPTION_KEY:"12".repeat(32),NOTION_UPLOAD_DATABASE:"00000000-0000-4000-8000-000000000010"};
  const endpoint="https://office.test/api/teams/notion-upload-calendar";
  const redirect="https://office.test/api/teams/notion-calendar-callback";
  const session="fixture-session";
  const send=data=>notionUploads(new Request(endpoint,{method:"POST",body:JSON.stringify(data)}),db,env,session);
  assert.equal((await send({action:"configure",clientId:crypto.randomUUID(),clientSecret:"fixture-only-secret"})).status,200);
  const {url}=await (await send({action:"authorize"})).json();
  const authorize=new URL(url);
  assert.equal(authorize.origin,"https://api.notion.com");
  assert.equal(authorize.searchParams.get("redirect_uri"),redirect);
  const callback=new Request(redirect+"?"+new URLSearchParams({code:"fictional-code",state:authorize.searchParams.get("state")}));
  const source=crypto.randomUUID();
  let exchanges=0;
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    const path=new URL(url).pathname;
    if (path.endsWith("/oauth/token")) {
      const payload=JSON.parse(options.body);
      assert.equal(options.headers["Notion-Version"],"2026-12-01");
      exchanges++;
      if (payload.grant_type==="authorization_code") {
        assert.equal(payload.redirect_uri,redirect);
        return Response.json({access_token:"fixture-access",refresh_token:"fixture-refresh",expires_in:1});
      }
      assert.equal(payload.refresh_token,"fixture-refresh");
      return Response.json({access_token:"fixture-rotated",refresh_token:"fixture-renew",expires_in:3600});
    }
    if (path.includes("/databases/")) return Response.json({data_sources:[{id:source}]});
    if (!path.endsWith("/query")) return Response.json({id:source});
    assert.equal(options.headers.Authorization,"Bearer fixture-rotated");
    return Response.json({results:[{id:source,properties:{
      Name:{title:[{plain_text:"OAuth 검증 일정"}]},
      "Schedule Date":{date:{start:new Date().toISOString()}},
    }}]});
  });
  const complete=async who=>(await notionUploadCallback(callback,db,env,who)).headers.get("Location");
  assert.match(await complete("other-session"),/invalid/);
  assert.equal(exchanges,0);
  assert.match(await complete(session),/connected/);
  assert.match(await complete(session),/invalid/);
  await syncNotionUploads(db,env,Date.now(),true);
  const status=await (await notionUploads(new Request(endpoint),db,env,session)).json();
  assert.equal(status.entries[0].title,"OAuth 검증 일정");
  assert.equal(exchanges,2);
  const row=sql.prepare("SELECT config,grant FROM office_notion_calendar_oauth").get();
  assert.doesNotMatch(JSON.stringify(row),/fixture/);
});

test("human team requests stay in the administrator inbox and retain team scope", async () => {
  const { sql, db } = database();
  const request = { action: "submit", id: crypto.randomUUID(), title: "게시 일정 승인 요청", detail: "금요일 오전 게시를 검토해 주세요." };
  const teamOf = { ...member, team: "kr", key: "another-team" };
  const list = async (inbox, team, actor = manager) => {
    const query = new URLSearchParams({ inbox, team });
    const response = await officeManagement("approval-requests",
      new Request("https://office.test/api/teams/approval-requests?" + query), db, actor, env);
    assert.equal(response.status, 200);
    return response.json();
  };
  const agentId = crypto.randomUUID();
  sql.prepare("INSERT INTO office_approval_requests (id, team, title, detail, sender, sender_role, submitter, submitted_by, requested_at)"
    + " VALUES (?, 'yt', '팀장 검토', '에이전트가 만든 결과', '쇼츠 리드', 'lead', 'office-agent:qa', '쇼츠 리드', 1)").run(agentId);

  assert.equal((await post(db, "approval-requests", request, manager)).status, 403);
  assert.equal((await post(db, "approval-requests", request, teamOf)).status, 403);
  assert.equal((await post(db, "approval-requests", { ...request, sender: "다른 사람", senderRole: "lead" })).status, 201);
  assert.equal((await post(db, "approval-requests", request)).status, 200);
  assert.equal((await post(db, "approval-requests", { ...request, title: "다른 내용" })).status, 409);
  const human = await list("human", "all");
  assert.equal(human.total, 1);
  assert.deepEqual(human.items.map(item => [item.id, item.sender, item.senderRole]), [[request.id, member.name, "human"]]);
  assert.deepEqual((await list("agent", "all")).items.map(item => item.id), [agentId]);
  assert.equal((await list("human", "kr", teamOf)).total, 0);
  assert.equal((await list("human", "yt", member)).total, 1);

  const decision = { action: "decide", id: request.id, status: "accepted" };
  assert.equal((await post(db, "approval-requests", decision)).status, 403);
  assert.equal((await post(db, "approval-requests", decision, manager)).status, 200);
  assert.equal((await list("human", "yt", member)).items[0].status, "accepted");
});

test("a failed or canceled review cannot publish a partial or stale request", async () => {
  const { sql, db } = database();
  await submit(db, "실행 취소");
  const latest = () => sql.prepare("SELECT id,status,version FROM office_job_log").get();
  await runOfficeAgents(db, env, async () => ({ result: "초안", limitation: "" }));
  await runOfficeAgents(db, env, async () => ({ summary: "잘못된 응답" }));
  assert.equal(latest().status, "team_review");
  assert.match(sql.prepare("SELECT issue FROM office_agent_runs").get().issue, /다시 시도/);
  sql.exec("UPDATE office_agent_runs SET retry_at=0");
  await runOfficeAgents(db, env, async () => {
    const { id, version } = latest();
    const response = await post(db, "office-jobs", { action: "status", id, version, status: "canceled" });
    assert.equal(response.status, 200);
    return { decision: "human", summary: "게시 후보", reason: "공개 여부를 결정해 주세요." };
  });
  assert.equal(latest().status, "canceled");
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM office_approval_requests").get().count, 0);
});

test("personal queue is isolated, versioned and never sent to the paid worker",async()=>{
 const {db,sql}=database();
 const bridge=(step,data={},actor=member)=>post(db,"office-jobs",{action:"bridge",step,...data},actor);
 const response=await bridge("create",{agent:"yt-ed",prompt:"편집안"});
 assert.equal(response.status,201);
 const {id}=await response.json();
 const active = async () => {
   const response = await officeManagement("office-jobs",
     new Request("https://office.test/api/teams/office-jobs?team=yt&board=1&active=1"), db, member, env);
   return (await response.json()).items.find(job => job.id === id);
 };
 assert.equal((await active()).startedAt,null);
 assert.equal((await bridge("start",{id,version:1,executionStarted:true},{...member,key:"other"})).status,404);
 assert.equal((await bridge("start",{id,version:1})).status,409);
 assert.equal((await active()).startedAt,null);
 assert.equal((await active()).status,"queued");
 const started=await bridge("start",{id,version:1,executionStarted:true});
 assert.equal(started.status,200);
 const {startedAt,assignedAt}=await started.json();
 assert.ok(startedAt>=assignedAt && startedAt<=Date.now());
 assert.equal((await active()).startedAt,startedAt);
 assert.equal((await bridge("start",{id,version:1,executionStarted:true})).status,409);
 let calls=0;
 await runOfficeAgents(db,env,async()=>{calls++});
 assert.equal(calls,0);
 assert.equal((await bridge("draft",{id,version:2,result:"초안"})).status,200);
 assert.equal((await bridge("review",{id,version:3,pass:true,lead:"팀장",review:"확인"})).status,200);
 const [job]=await (await bridge("list")).json();
 assert.equal(job.status,"awaiting_approval");assert.equal(job.review,"확인");assert.equal(job.result,"초안");
 assert.equal(job.startedAt,startedAt);
 assert.equal((await active()).startedAt,startedAt);
 assert.equal((await bridge("cancel",{id,version:4})).status,409);
 sql.close();
});
test("an assigned personal job can be edited before execution by its owner", async () => {
  const { db, sql } = database();
  const bridge = (step, data = {}, actor = member) =>
    post(db, "office-jobs", { action: "bridge", step, ...data }, actor);
  const created = await bridge("create", { agent: "yt-ed", prompt: "편집안" });
  assert.equal(created.status, 201);
  const { id, assignedAt } = await created.json();
  const edit = { id, version: 1, prompt: "수정한 편집안" };
  assert.equal((await bridge("edit", edit, { ...member, key: "other" })).status, 404);
  assert.equal((await bridge("edit", edit)).status, 200);
  assert.equal((await bridge("edit", edit)).status, 409);

  const board = await officeManagement("office-jobs",
    new Request("https://office.test/api/teams/office-jobs?team=yt&board=1&active=1"), db, member, env);
  const [job] = (await board.json()).items;
  assert.equal(job.prompt, edit.prompt);
  assert.equal(job.agent, "yt-ed");
  assert.equal(job.status, "queued");
  assert.equal(job.assignedAt, assignedAt);
  assert.equal(job.startedAt, null);
  assert.equal(job.version, 2);
  assert.equal((await bridge("start", { id, version: 2, executionStarted: true })).status, 200);
  assert.equal((await bridge("edit", { ...edit, version: 3 })).status, 409);
  sql.close();
});

test("a canceled personal review keeps the draft and rejects late results",async()=>{
 const {db,sql}=database();
 const change=(step,data)=>post(db,"office-jobs",{action:"bridge",step,...data});
 const {id}=await (await change("create",{agent:"yt-ed",prompt:"촬영 원고"})).json();
 await change("start",{id,version:1,executionStarted:true});
 await change("draft",{id,version:2,result:"저장한 초안"});
 assert.equal((await change("cancel",{id,version:3})).status,200);
 assert.equal((await change("review",{id,version:3,pass:true,lead:"A",review:"지연"})).status,409);
 const [row]=await (await change("list",{})).json();
 assert.equal(row.result,"저장한 초안");assert.equal(row.status,"canceled");
 sql.close();
});

test("employee access is team scoped, validated and versioned",async()=>{
 const {db}=database();
 const access=(data,team='yt',agent='yt-ed')=>officeManagement('office-access',new Request('https://office.test/?team='+team+'&agent='+agent,data?{method:'POST',body:JSON.stringify(data)}:{}),db,member,env);
 assert.deepEqual(await (await access()).json(),{version:0,grants:[]});
 assert.equal((await access({version:0,grants:['web']},'kr')).status,403);
 assert.equal((await access({version:0,grants:['web','denyWeb']})).status,400);
 assert.equal((await access({version:0,grants:['web']})).status,200);
 assert.deepEqual(await (await access()).json(),{version:1,grants:['web']});
 assert.equal((await access({version:0,grants:[]})).status,409);
 assert.equal((await access({version:1,grants:['denyWeb']})).status,200);
 assert.equal((await access({version:1,grants:['web']})).status,409);
 assert.deepEqual(await (await access(null,'yt','yt-sl')).json(),{version:0,grants:[]});
});
test("personal Codex drafts reach their owner's inbox and accept one decision",async()=>{
 const {db}=database();
 const step=(step,fields={},actor=member)=>post(db,'office-jobs',{action:'bridge',step,...fields},actor);
 let j=await (await step('create',{agent:'yt-ed',prompt:'제목 작성'})).json();
 for(const [s,payload] of [['start',{executionStarted:true}],['draft',{result:'초안'}],['review',{pass:true,lead:'팀장',review:'확인'}]]){
  j=await (await step(s,{id:j.id,version:j.version,...payload})).json();
 }
 assert.equal(j.status,'awaiting_approval');
 const decision={id:j.id,version:j.version};
 assert.equal((await step('approve',decision,{...member,key:'different'})).status,404);
 assert.equal((await (await step('approve',decision)).json()).status,'human_approved');
 assert.equal((await step('reject',decision)).status,409);
});

test("manually setting a legacy job in progress does not add an execution time", async () => {
  const { db, sql } = database();
  const id = crypto.randomUUID();
  sql.prepare("INSERT INTO office_job_log VALUES(?,'yt','yt-ed','편집','팀원','수동 기록','','queued',?,NULL,1)")
    .run(id, Date.now() - 10000);
  const update = await post(db, "office-jobs", {action:"status",id,version:1,status:"running"});
  assert.equal(update.status, 200);
  const response = await officeManagement("office-jobs",
    new Request("https://office.test/api/teams/office-jobs?team=yt&id=" + id), db, member, env);
  const [job] = (await response.json()).items;
  assert.equal(job.status, "running");
  assert.equal(job.startedAt, null);
  sql.close();
});

test("scheduled Notion work records the first draft execution even across a retry", async (context) => {
  const { db, sql } = database();
  const id = crypto.randomUUID(), source = crypto.randomUUID(), now = Date.now();
  sql.prepare("INSERT INTO office_notion_shorts (id,settings,last_sync) VALUES(1,?,?)")
    .run(JSON.stringify({source,enabled:true}), now);
  sql.prepare("INSERT INTO office_job_log VALUES(?,'yt','yt-ed','편집','팀원','일정 초안','','queued',?,NULL,1)")
    .run(id, now - 60000);
  sql.prepare("INSERT INTO office_job_deadlines (id,title,due_at,source,publish_at) VALUES(?,?,?,?,?)")
    .run(id, "일정 초안", now - 1000, source, now + 60000);
  const current = () => sql.prepare("SELECT j.status,s.started_at AS startedAt FROM office_job_log j"
    + " LEFT JOIN office_job_starts s ON j.id=s.job_id WHERE j.id=?").get(id);
  const executions = [];
  context.mock.method(globalThis, "fetch", async () => {
    executions.push(current());
    if (executions.length === 1) return new Response(null, {status:503});
    const output = {title:"제목",description:"설명",thumbnail:"문구",tags:Array.from({length:500},(_,i)=>"후보 "+i)};
    return Response.json({choices:[{message:{content:JSON.stringify(output)}}]});
  });
  assert.equal(current().startedAt, null);
  await runNotionShorts(db, {...env,NOTION_TOKEN:"test-fixture"});
  assert.equal(current().status, "queued");
  assert.ok(current().startedAt >= now && current().startedAt <= Date.now());
  sql.prepare("UPDATE office_job_deadlines SET retry_at=0 WHERE id=?").run(id);
  await runNotionShorts(db, {...env,NOTION_TOKEN:"test-fixture"});
  assert.equal(current().status, "team_review");
  assert.equal(executions.length, 2);
  assert.deepEqual(executions.map(row=>[row.status,row.startedAt]),
    [["running",current().startedAt],["running",current().startedAt]]);
  sql.close();
});
test("canvas shares signed-in messages and multi-turn agent replies with both offices and an admin", async t => {
  const {sql,db}=database();
  t.after(()=>sql.close());
  sql.exec("INSERT INTO office_teams VALUES ('kr','{}','kr')");
  const kr={...member,team:"kr",name:"디자인 담당"};
  const call=(actor,data,query="")=>officeManagement("office-canvas",new Request("https://office.test/api/teams/office-canvas"+query,
    data ? {method:"POST",body:JSON.stringify(data)} : {}),db,actor,env);
  const message={channel:"user",text:"초안 확인",author:"fake",team:"yt"};
  assert.equal((await call(null)).status,401);
  assert.equal((await call({...member,team:"team-"+crypto.randomUUID()})).status,403);

  assert.equal((await call(kr,message)).status,201);
  const feed=await (await call(member)).json();
  assert.deepEqual(feed.entries[0].lines,[{author:kr.name,team:"kr",text:message.text}]);
  assert.ok((await (await call(kr,null,"?after="+feed.entries[0].id)).json()).unchanged);
  const topic={channel:"agent",action:"start",text:"썸네일",yt:feed.roster.yt[0].id,kr:feed.roster.kr[0].id};
  assert.equal((await call(member,{...topic,kr:"invalid"})).status,400);
  const prompts=[];
  t.mock.method(globalThis,"fetch",async (_,options)=>{
    prompts.push(JSON.parse(JSON.parse(options.body).messages[1].content));
    return Response.json({choices:[{message:{content:JSON.stringify({text:prompts.length===1?"제안":"답변"})}}]});
  });
  const {dialogue}=await (await call(member,topic)).json();
  const turn={action:"turn",channel:"agent",thread:dialogue.id};
  assert.equal((await call({...kr,key:"other"},{...turn,count:0})).status,409);
  for(let count=0;count<4;count++)assert.equal((await call(member,{...turn,count})).status,201);
  assert.equal((await call(member,{...turn,count:1})).status,409);
  assert.ok(prompts[1].task.includes("제안"));
  assert.ok(prompts[3].task.includes("답변"));
  assert.equal((await call(manager,message)).status,201);
  for(const actor of [member,kr,manager]){
    const data=await (await call(actor)).json();
    assert.equal(data.entries.length,7);
    assert.deepEqual(data.entries.slice(2,6).map(e=>e.lines[0].team),["yt","kr","yt","kr"]);
    assert.equal(data.entries.at(-1).lines[0].admin,true);
  }
});

test("canvas work checks receiver, assignee and revision and archives a single copy", async t=>{
 const {sql,db}=database();
 t.after(()=>sql.close());
 sql.exec("INSERT INTO office_teams VALUES ('kr','{}','kr')");
 const kr={...member,team:"kr",name:"담당자"};
 const admin={...manager,team:"hq"};
 const call=(actor,input)=>officeManagement("office-canvas",new Request("https://office.test/api/teams/office-canvas?work=1",input?{method:"POST",body:JSON.stringify(input)}:{}),db,actor,env);
 const {item}=await (await call(member,{action:"create",request:true,title:"자료 요청"})).json();
 const {roster,links}=await (await call(kr)).json();
 assert.equal(links[0].decision,"pending");
 const review={action:"review",id:item.id,revision:1,decision:"approved",agent:roster.kr[0].id};
 assert.equal((await call(member,review)).status,403);
 assert.equal((await call(kr,{...review,agent:"wrong"})).status,400);
 assert.equal((await call(kr,review)).status,200);
 assert.equal((await call(kr,review)).status,400);
 assert.equal((await call(admin,{...review,revision:2,decision:"rejected"})).status,200);
 assert.equal((await call(kr,{...review,revision:3,decision:"pending"})).status,200);
 assert.equal((await call(kr,{action:"delete",revision:4,id:item.id})).status,403);
 const edited=await (await call(admin,{action:"edit",revision:4,id:item.id,title:"수정"})).json();
 assert.equal(edited.item.owner,"yt");
 assert.equal(edited.item.assignee,undefined);
 const remove={action:"delete",id:item.id,revision:5};
 assert.equal((await call(admin,remove)).status,200);
 assert.equal((await call(admin,remove)).status,400);
 assert.equal((await (await call(member)).json()).links.length,0);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM office_trash WHERE kind='canvas' AND title='수정'").get().n,1);
});

test("team and personal execution settings restrict scope, reject stale edits, and gate AI before start", async () => {
  const {sql,db} = database();
  const admin = {...manager, team:"hq", key:"admin"};
  const kr = {...member, team:"kr", key:"kr"};
  const settings = (actor, team, scope, data) => officeManagement(
    "execution-policy",
    new Request("https://office.test/api/teams/execution-policy?" + new URLSearchParams({team,scope}),
      data ? {method:"POST",body:JSON.stringify(data)} : {}),
    db, actor, env,
  );
  const office = {web:false,files:false,dialogue:false,requests:false,approval:true};
  const personal = {web:true,files:true,dialogue:true,requests:true,approval:false};
  assert.equal((await settings(member,"yt","team",{version:0,policy:office})).status,403);
  assert.equal((await settings(admin,"yt","team",{version:0,policy:office})).status,200);
  assert.equal((await settings(kr,"yt","personal",{version:0,policy:personal})).status,403);
  const saved = await settings(member,"yt","personal",{version:0,policy:personal});
  assert.equal(saved.status,200);
  assert.deepEqual((await saved.json()).effective,office);
  assert.equal((await settings(member,"yt","personal",{version:0,policy:personal})).status,409);
  assert.equal((await settings(member,"yt","personal",{version:1,policy:{...personal,files:"write"}})).status,400);
  const denied = await officeManagement("office-canvas", new Request("https://office.test/api/teams/office-canvas?team=yt",{
    method:"POST", body:JSON.stringify({channel:"agent",action:"start",text:"실행 확인"}),
  }),db,member,env);
  assert.equal(denied.status,403);

  await submit(db,"실행 승인 확인");
  let calls = 0;
  const model = async () => {calls++;return {result:"업무 초안",limitation:""};};
  await runOfficeAgents(db,env,model);
  assert.equal(calls,0);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM office_job_starts").get().n,0);
  const request = sql.prepare("SELECT id,status FROM office_approval_requests WHERE submitter='office-execution'").get();
  assert.equal(request.status,"pending");
  const decision = {action:"decide",id:request.id,status:"accepted",reason:""};
  assert.equal((await post(db,"approval-requests",decision,member)).status,403);
  assert.equal((await post(db,"approval-requests",decision,admin)).status,200);
  sql.exec("UPDATE office_agent_runs SET retry_at=0");
  await runOfficeAgents(db,env,model);
  assert.equal(calls,1);
  assert.equal(sql.prepare("SELECT status FROM office_job_log").get().status,"team_review");
});

test("Canvas links private queues only after explicit sharing and stores cross-office revisions", async () => {
  const {sql,db}=database();
  sql.exec("INSERT INTO office_teams VALUES ('kr','{}','kr')");
  await submit(db,"이지현 협업 테스트");
  const id=sql.prepare("SELECT id FROM office_job_log").get().id;
  sql.prepare("UPDATE office_job_log SET status='running' WHERE id=?").run(id);
  const kr={...member,team:"kr",key:"peer",name:"이경은"};
  const canvas=(actor,extra,body)=>officeManagement("office-canvas",new Request(
    "https://office.test/api/teams/office-canvas?work=1"+extra,
    body ? {method:"POST",body:JSON.stringify(body)} : {},
  ),db,actor,env);
  assert.equal((await canvas(kr,"&jobs=yt")).status,403);
  assert.equal((await (await canvas(member,"&jobs=yt")).json())[0].id,id);
  const link={action:"create",title:"공동 디자인",sourceYt:id};
  assert.equal((await canvas(kr,"",link)).status,403);
  const shared=(await (await canvas(member,"",link)).json()).item;
  assert.equal(shared.sources.yt.id,id);
  assert.equal((await canvas(kr,"",link)).status,200);
  const note={action:"message",id:shared.id,revision:shared.revision,kind:"revision",message:"세로 화면으로 수정해 주세요."};
  assert.equal((await canvas(kr,"",note)).status,200);
  assert.equal((await canvas(kr,"",note)).status,400);
  const adminView=await (await canvas({...manager,team:"hq"},"")).json();
  assert.equal(adminView.links.find(item=>item.id===shared.id).messages[0].text,note.message);
});

test("desk shares retain the source agent and allow both offices to manage the same work", async () => {
  const {sql,db}=database();
  sql.exec("INSERT INTO office_teams VALUES ('kr','{}','kr')");
  const kr={...member,team:"kr",key:"peer",name:"이경은"};
  const canvas=(actor,body)=>officeManagement("office-canvas",new Request(
    "https://office.test/api/teams/office-canvas?work=1",
    body ? {method:"POST",body:JSON.stringify(body)} : {},
  ),db,actor,env);
  await submit(db,"공동 쇼츠 편집");
  const job=sql.prepare("SELECT id FROM office_job_log").get();
  sql.prepare("UPDATE office_job_log SET status='running' WHERE id=?").run(job.id);
  const share={action:"create",side:"yt",desk:{room:"shorts",agent:"yt-ed"}};
  assert.equal((await canvas(kr,share)).status,404);
  const result=await canvas(member,share);
  assert.equal(result.status,200);
  const {item}=await result.json();
  assert.equal(item.sources.yt.id,job.id);
  assert.equal(item.sources.yt.department,"쇼츠 편집실");
  assert.equal((await (await canvas(member,share)).json()).item.id,item.id);
  assert.equal(sql.prepare("SELECT count(*) AS total FROM canvas_events").get().total,1);
  const edit={action:"edit",id:item.id,revision:item.revision,title:"이경은 수정",sourceYt:""};
  const edited=(await (await canvas(kr,edit)).json()).item;
  assert.equal(edited.owner,"yt");
  assert.equal(edited.sources.yt.id,job.id);
  assert.equal((await canvas(member,edit)).status,400);
  assert.equal((await canvas(kr,{action:"delete",id:item.id,revision:edited.revision})).status,403);
  const request={action:"message",kind:"revision",message:"세로 화면에 맞춰 주세요.",id:item.id,revision:edited.revision};
  assert.equal((await canvas(kr,request)).status,200);
  sql.prepare("UPDATE office_agent_runs SET result=? WHERE job_id=?").run("수정한 쇼츠 초안",job.id);
  for (const actor of [member,kr,{...manager,team:"hq"}]) {
    const work=(await (await canvas(actor)).json()).links.find(work=>work.id===item.id);
    assert.equal(work.messages[0].text,request.message);
    assert.equal(work.sources.yt.result,"수정한 쇼츠 초안");
  }
  const fromKr=await canvas(kr,{action:"create",side:"kr",desk:{room:"thumb",agent:"kr-ret"}});
  assert.equal(fromKr.status,200);
  const {item:reverse}=await fromKr.json();
  assert.equal(reverse.sources.kr.agent,"kr-ret");
  assert.ok((await (await canvas(member)).json()).links.some(work=>work.id===reverse.id));
  const list=async(actor,team)=>officeManagement("office-canvas",new Request(
    "https://office.test/api/teams/office-canvas?work=1&desk=1&jobs="+team),db,actor,env);
  assert.equal((await list(kr,"yt")).status,403);
  const choices=await (await list(member,"yt")).json();
  const persisted=choices.find(choice=>choice.id===job.id);
  const deskOnly=choices.find(choice=>choice.desk.agent==="yt-sl");
  assert.equal(persisted.desk.job,job.id);
  assert.match(deskOnly.title,/쇼츠 #12/);
  assert.equal((await (await canvas(member,{action:"create",desk:persisted.desk})).json()).item.id,item.id);
  assert.equal((await canvas(member,{action:"create",desk:{...persisted.desk,job:"different-job"}})).status,409);
  assert.equal((await canvas(member,{action:"create",desk:{...deskOnly.desk,currentWork:"stale"}})).status,409);
  assert.equal((await canvas(member,{action:"create",desk:deskOnly.desk})).status,200);
  const waitingNote=choices.find(choice=>choice.desk.agent==="yt-cl");
  assert.equal(waitingNote.waitingNote,true);
  assert.equal((await canvas(member,{action:"create",desk:waitingNote.desk})).status,200);
  await submit(db,"대기 중인 배정 업무");
  const pending=(await (await list(member,"yt")).json()).find(choice=>choice.title==="대기 중인 배정 업무");
  assert.ok(pending.desk.job);
  assert.equal((await canvas(member,{action:"create",desk:pending.desk})).status,200);
});

test("prompt lists expose only the owning office and company collection to team sessions",async()=>{
  const {db,sql}=database();
  sql.exec("INSERT INTO office_teams VALUES ('hq','{}','yt'),('kr','{}','kr')");
  sql.exec(promptSchema.join(";"));
  await ensurePromptRetention(db);
  const read=(admin,own,query)=>officePrompts(new Request("https://office.test/prompts?"+query),db,admin,own);
  for(const team of ["","hq","yt","kr"]){
    const request=new Request("https://office.test/prompts?team="+team,{
      method:"POST",body:JSON.stringify({title:team || "회사 공용",format:"txt",body:"테스트",targetTeam:team}),
    });
    const contentTeam=team==="yt" || team==="kr";
    assert.equal((await officePrompts(request,db,!contentTeam,contentTeam?team:"hq")).status,201);
  }
  for(const office of ["yt","kr"]){
    assert.equal((await read(false,office,"all=1")).status,403);
    assert.equal((await read(false,office,"team=hq")).status,403);
    assert.equal((await read(false,office,"team="+(office==="yt"?"kr":"yt"))).status,403);
    assert.equal((await read(false,office,"team="+office)).status,200);
    assert.equal((await read(false,office,"")).status,200);
    const visible=await (await read(false,office,"includeCompany=1&team="+office)).json();
    assert.deepEqual(visible.map(item=>item.team).sort(),["",office]);
    const publicDoc=visible.find(item=>item.team==="");
    assert.equal((await read(false,office,"document="+publicDoc.id)).status,200);
    assert.equal((await read(false,office,"team="+office+"&document="+publicDoc.id+"&includeCompany=1")).status,404);
  }
  assert.deepEqual((await (await read(true,"hq","all=1")).json()).map(doc=>doc.team).sort(),["","hq"]);
  for (const office of ["yt","kr"]) {
    assert.equal((await read(true,"hq","team="+office)).status,403);
    assert.equal((await read(true,"hq","team="+office+"&document=known-id")).status,403);
    const write=new Request("https://office.test/prompts",{method:"POST",
      body:JSON.stringify({title:"테스트",format:"txt",body:"테스트",targetTeam:office})});
    assert.equal((await officePrompts(write,db,true,"hq")).status,403);
  }
});

test("administrator can decide a submitted Bridge result without using the owner's session", async()=>{
  const {db,sql}=database();
  const id=crypto.randomUUID();
  sql.prepare("INSERT INTO office_job_log VALUES(?,?,?,?,?,?,?,?,?,NULL,1)")
    .run(id,"yt","yt-ed","편집","팀원","검토할 문구","협업 업무","awaiting_approval",Date.now());
  sql.prepare("INSERT INTO office_bridge_jobs VALUES(?,?)").run(id,"original-owner");
  sql.prepare("INSERT INTO office_agent_runs(job_id,result,review) VALUES(?,?,?)").run(id,"결과","팀장 검토");
  const action={action:"bridge",step:"approve",id,version:1};
  assert.equal((await post(db,"office-jobs",action,member)).status,404);
  assert.equal((await post(db,"office-jobs",action,{...manager,team:"hq"})).status,200);
  assert.equal(sql.prepare("SELECT status FROM office_job_log WHERE id=?").get(id).status,"human_approved");

  const needsInput = crypto.randomUUID();
  sql.prepare("INSERT INTO office_job_log VALUES(?,?,?,?,?,?,?,?,?,NULL,1)")
    .run(needsInput,"yt","yt-ed","편집","관리자","반려할 문구","협업 업무","needs_input",Date.now());
  sql.prepare("INSERT INTO office_bridge_jobs VALUES(?,?)").run(needsInput,manager.key);
  sql.prepare("INSERT INTO office_agent_runs(job_id,result,review) VALUES(?,?,?)").run(needsInput,"초안","팀장 보완 요청");
  const reject = {action:"bridge",step:"reject",id:needsInput,version:1};
  assert.equal((await post(db,"office-jobs",reject,{...manager,key:"unrelated-admin"})).status,404);
  const rejected = await post(db,"office-jobs",reject,manager);
  assert.equal(rejected.status,200);
  assert.equal((await rejected.json()).status,"canceled");
  const list = await post(db,"office-jobs",{action:"bridge",step:"list"},manager);
  assert.equal((await list.json()).find(job=>job.id===needsInput).status,"canceled");
  assert.equal((await post(db,"office-jobs",reject,manager)).status,409);
});

test("shared library supports cross-office upload, replace, download and three-month trash expiry",async()=>{
  const {db,sql}=database();
  sql.exec(readFileSync(new URL("../drizzle/0004_dear_sandman.sql", import.meta.url),"utf8"));
  sql.exec(readFileSync(new URL("../drizzle/0006_asset_visibility.sql", import.meta.url),"utf8"));
  const objects=new Map();
  const bucket={
    async put(key,body){objects.set(key,await new Response(body).arrayBuffer());},
    async get(key){
      const bytes=objects.get(key);
      return bytes?{body:new Response(bytes).body,size:bytes.byteLength}:null;
    },
    async delete(keys){for(const key of keys)objects.delete(key);},
  };
  const base="https://office.test/api/teams/shared-assets";
  const send=(team,input,query="")=>{
    const body=new FormData();
    Object.entries(input).forEach(([key,value])=>body.set(key,value instanceof File?value:String(value)));
    return sharedAssets(new Request(base+query,{method:"POST",body}),db,bucket,team);
  };
  const list=async(team,query="")=>(await sharedAssets(new Request(base+query),db,bucket,team)).json();
  const download=(team,id)=>sharedAssets(new Request(base+"?file="+id),db,bucket,team);
  const created=await send("yt",{action:"create",title:"공동 자료",kind:"doc",file:new File(["first"],"a.txt")});
  assert.equal(created.status,201);
  const {id}=await created.json();
  assert.equal((await list("hq")).items[0].id,id);
  assert.equal(await (await download("kr",id)).text(),"first");
  assert.equal((await send("kr",{action:"edit",id,version:1,title:"수정 자료",kind:"doc",file:new File(["second"],"b.txt")})).status,200);
  assert.equal(await (await download("yt",id)).text(),"second");
  assert.equal((await send("hq",{action:"remove",id,version:1})).status,409);
  assert.equal((await send("hq",{action:"remove",id,version:2})).status,200);
  assert.equal((await list("yt")).items.length,0);
  assert.equal((await download("yt",id)).status,404);
  const trashed=(await list("kr","?trash=1")).items[0];
  assert.equal(trashed.purgeAt,promptExpiry(trashed.deletedAt));
  assert.equal((await send("yt",{action:"restore",id,version:trashed.version})).status,200);
  const restored=(await list("kr")).items[0];
  assert.equal(await (await download("kr",id)).text(),"second");
  await send("kr",{action:"remove",id,version:restored.version});
  const deleted=(await list("kr","?trash=1")).items[0];
  await purgeSharedAssets(db,bucket,deleted.purgeAt-1);
  assert.equal(objects.size,1);
  await purgeSharedAssets(db,bucket,deleted.purgeAt);
  assert.equal(objects.size,0);
  assert.equal(sql.prepare("SELECT COUNT(*) as n FROM office_shared_assets").get().n,0);
  const link=await send("kr",{action:"create",kind:"link",title:"공용 드라이브",url:"https://drive.google.com/example"});
  assert.equal(link.status,201);
  assert.equal((await list("yt")).items[0].url,"https://drive.google.com/example");
  const adminQuery="?visibility=admin";
  const privateInput={action:"create",title:"관리자 자료",kind:"link",file:new File(["admin"],"archive.bin"),url:"https://www.dropbox.com/example"};
  assert.equal((await send("yt",privateInput,adminQuery)).status,403);
  const privateAsset=await send("hq",privateInput,adminQuery);
  assert.equal(privateAsset.status,201);
  const {id:privateId}=await privateAsset.json();
  assert.ok(!(await list("yt")).items.some(item=>item.id===privateId));
  assert.equal((await sharedAssets(new Request(base+adminQuery),db,bucket,"kr")).status,403);
  assert.equal((await download("kr",privateId)).status,404);
  assert.equal((await sharedAssets(new Request(base+adminQuery+"&file="+privateId),db,bucket,"kr")).status,403);
  assert.equal(await (await sharedAssets(new Request(base+adminQuery+"&file="+privateId),db,bucket,"hq")).text(),"admin");
  assert.equal((await send("kr",{action:"remove",id:privateId,version:1})).status,409);
  assert.equal((await send("hq",{action:"remove",id:privateId,version:1},adminQuery)).status,200);
  assert.ok(!(await list("yt","?trash=1")).items.some(item=>item.id===privateId));
  assert.equal((await send("kr",{action:"restore",id:privateId,version:2})).status,409);
  assert.equal((await send("hq",{action:"restore",id:privateId,version:2},adminQuery)).status,200);
  const oversized=new Request(base,{method:"POST",body:new FormData(),headers:{"Content-Length":String(26*1024*1024)}});
  assert.equal((await sharedAssets(oversized,db,bucket,"yt")).status,413);
});

async function trashFixture(t) {
  const { db, sql } = database();
  t.after(() => sql.close());
  sql.exec([...promptSchema,
    "CREATE TABLE office_shared_assets(id TEXT PRIMARY KEY, title TEXT, team TEXT, visibility TEXT, note TEXT, deleted_at INTEGER, purge_at INTEGER, version INTEGER, updated_at INTEGER)",
    "INSERT INTO office_teams VALUES ('kr','{}','kr'),('hq','{}','yt')",
  ].join(";\n"));
  await ensurePromptRetention(db);
  const bin = (actor, params = "", body) => officeTrash(new Request("https://office.test/trash" + params,
    body ? { method: "POST", body: JSON.stringify(body) } : {}), db, actor.admin, actor.team, undefined, actor.key);
  return { db, sql, bin };
}

test("queue trash is office-scoped, releases only free agents, restores undated work and purges at three months", async t => {
  const { db, sql, bin } = await trashFixture(t);
  const kr = { ...member, team: "kr" };
  const actorIn = team => ({ ...member, team, admin: team === "hq" });
  const queue = async (actor, query) => (await officeManagement("office-jobs",
    new Request("https://office.test/office-jobs?team=" + actor.team + "&" + query), db, actor, env)).json();
  const add = (id, team, agent, status) => sql.prepare("INSERT INTO office_job_log VALUES(?,?,?,?,?,?,?,?,?,NULL,1)")
    .run(id,team,agent,"테스트 직원","테스트","테스트 업무","",status,Date.now() - 1000);
  for (const team of ["hq","yt","kr"]) {
    const actor = actorIn(team);
    add("task-" + team,team,"qa-agent","running");
    const move = (id, version) => officeManagement("office-jobs", new Request("https://office.test/office-jobs?team=" + team,
      { method: "POST", body: JSON.stringify({action:"trash",id,version}) }), db, actor, env);
    add("other-" + team,team,"qa-agent","queued");
    assert.equal((await move("task-" + team,1)).status,200);
    assert.equal((await move("task-" + team,1)).status,409);
    assert.equal((await queue(actor,"queue=1")).items.some(item => item.id === "task-" + team),false);
    assert.deepEqual((await queue(actor,"waiting=1")).agents,[]);
    assert.equal((await move("other-" + team,1)).status,200);
    assert.deepEqual((await queue(actor,"waiting=1")).agents,["qa-agent"]);
    const list = await (await bin(actor,"?kind=task")).json();
    const item = list.items.find(item => item.id === "office-job:task-" + team + ":2:queued");
    assert.equal(item.purgeAt,promptExpiry(item.deletedAt));
    if (team === "yt") assert.equal((await bin(kr,"?id=" + item.id)).status,404);
    assert.equal((await bin(actor,"",{action:"restore",id:item.id})).status,200);
    assert.equal((await queue(actor,"queue=1")).items[0].status,"queued");
    assert.deepEqual((await queue(actor,"waiting=1")).agents,[]);
  }
  await purgeExpiredTrash(db,promptExpiry(Date.now()) + 1000);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM office_job_log WHERE status='canceled'").get().n,0);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM office_job_log").get().n,3);
});

test("trash restores full canvas, calendar, app settings, attendance, prompts, and assets with correct access", async t => {
  const { db, sql, bin } = await trashFixture(t);
  sql.exec("CREATE TABLE office_attendance(team TEXT,scope TEXT,target TEXT,slot TEXT,value TEXT,PRIMARY KEY(team,scope,target,slot))");
  const now = Date.now();
  const fixtures = [
    {kind:"canvas",type:"canvas",table:"canvas_work",id:"item",recovery:{id:"item",revision:1,body:{revision:1,title:"캔버스",owner:"yt"}}},
    {kind:"calendar",type:"event",table:"office_events",id:"item",recovery:{id:"item",startsAt:now,private:1,creator:"QA",owner:member.key}},
    {kind:"settings",type:"attendance",table:"office_attendance",id:"item",recovery:{target:"item",scope:"agent",slot:"schedule",value:"{}"}},
    {kind:"settings",type:"tool",table:"office_tools",id:"item",recovery:{id:"item",owner:member.key,owner_name:"QA",agent:"",agent_name:"",service:"Drive",provider:"local",plugin:"",state:"ready",access:"read",version:1}},
  ];
  for (const fixture of fixtures) {
    const item = trashRecordAt({ kind:fixture.kind, team:"yt", title:"복구 테스트", detail:"설명", recovery: {type:fixture.type,...fixture.recovery} }, now);
    await insertTrash(db,[item]).run();
    const detail = await (await bin(member,"?id=" + item.id)).json();
    assert.equal(detail.detail,"설명");
    assert.equal(detail.recovery,undefined);
    assert.equal((await bin({...member,team:"kr"},"",{action:"restore",id:item.id})).status,404);
    if (["event","tool"].includes(fixture.type)) assert.equal((await bin({...member,key:"other"},"?id=" + item.id)).status,404);
    assert.equal((await bin(member,"",{action:"restore",id:item.id})).status,200);
    assert.equal(sql.prepare(`SELECT count(*) AS n FROM ${fixture.table}`).get().n,1);
  }
  sql.prepare("INSERT INTO office_prompt_library(id,title,format,body,version,updated_at,editor,team,trashed_at,purge_at) VALUES('prompt','문서','md','원본',1,?,'QA','yt',?,?)").run(now,now,promptExpiry(now));
  const asset = crypto.randomUUID();
  sql.prepare("INSERT INTO office_shared_assets VALUES (?,'자료','yt','shared','원본',?,?,1,?)").run(asset,now,promptExpiry(now),now);
  for (const id of ["prompt:prompt","asset:" + asset]) assert.equal((await bin(member,"",{action:"restore",id})).status,200);
  assert.deepEqual((await (await bin(member)).json()).items,[]);
});
