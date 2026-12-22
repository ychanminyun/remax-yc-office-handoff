import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";

const compiled = await build({
  entryPoints:["worker/index.ts"], bundle:true, format:"esm", platform:"node",write:false,
  plugins:[{name:"test-renderer",setup(build){
    build.onResolve({filter:/^vinext\/server\//},args=>({path:args.path,namespace:"test-renderer"}));
    build.onLoad({filter:/.*/,namespace:"test-renderer"},()=>({contents:
      'export default {fetch:()=>new Response("rendered")}; export const DEFAULT_DEVICE_SIZES=[],DEFAULT_IMAGE_SIZES=[],handleImageOptimization=null;'}));
  }}],
});
const {default:worker} = await import("data:text/javascript;base64,"+Buffer.from(compiled.outputFiles[0].text).toString("base64"));

function database() {
  const sqlite=new DatabaseSync(":memory:");
  const db={
    async exec(sql){sqlite.exec(sql)},
    prepare(sql,values=[]){
      return {
        bind(...args){return db.prepare(sql,args)},
        async first(){return sqlite.prepare(sql).get(...values)??null},
        async all(){return {results:sqlite.prepare(sql).all(...values)}},
        async run(){return sqlite.prepare(sql).run(...values)},
        async batchResult(){return /^SELECT\b/.test(sql) ? this.all() : this.run()}
      }
    },
    async batch(statements){return Promise.all(statements.map(s=>s.batchResult()))}
  };
  return db;
}
const host="http://localhost";
const env={DB:database()};
const request=(path,session="",user="",data)=>worker.fetch(new Request(host+path,{
  method:data?"POST":"GET",headers:{origin:host,"content-type":"application/json",cookie:session,
    ...(user?{"oai-authenticated-user-id":user,"oai-authenticated-user-email":user+"@example.invalid"}:{})},
  body:data?JSON.stringify(data):undefined}),env,{waitUntil(){}});
const login=async(id,password)=>{
  const res=await request("/api/company/login","","",{id,password});
  assert.equal(res.status,200);
  return res.headers.get("set-cookie").split(";")[0];
};
test("Office passwords gate pages, data and optional ChatGPT profiles",async()=>{
  const pwd=crypto.randomUUID();
  assert.equal((await request("/api/company/owner","","",{label:"test",password:pwd})).status,201);
  const admin=await login("hq",pwd);
  env.OFFICE_SITES_ADMIN_HASH=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("owner@example.invalid"))).toString("base64url");
  const link="/api/auth/chatgpt-link";
  for(const path of ["/hq","/team","/canvas","/connections","/team/prompts"]){
    assert.equal((await request(path,"","owner")).status,302);
    assert.equal((await request(path,"yc_demo_view=admin","owner")).status,302);
  }
  for(const path of [link,"/api/teams/keys","/api/company/prompts","/api/teams/office-canvas","/hq.rsc"])
    assert.equal((await request(path,"","owner")).status,401);
  assert.equal((await request("/demo/start?role=admin")).headers.get("location"),"/login");
  assert.equal((await (await request("/api/auth/me","","owner")).json()).user,null);
  for(const [floor,user] of [["hq","owner"],["yt","first"],["kr","second"]]){
    const password=floor==="hq"?pwd:crypto.randomUUID();
    if(floor!=="hq") assert.equal((await request("/api/teams/key",admin,"",{id:floor,password})).status,201);
    const session=await login(floor,password);
    const data={action:"link",floor,email:user+"@example.invalid"};
    assert.equal((await request(link,session,"other",data)).status,409);
    assert.equal((await request(link,session,user,data)).status,200);
    assert.equal((await request(link,"",user)).status,401);
    const otherDevice=await login(floor,password);
    assert.equal((await (await request(link,otherDevice,user)).json()).email,data.email);
    assert.equal((await (await request(link,otherDevice,"other")).json()).email,undefined);
    assert.equal((await request("/hq",otherDevice,user)).status,floor==="hq"?200:302);
    assert.equal((await request("/api/teams/keys",otherDevice,user)).status,floor==="hq"?200:403);
    assert.equal((await request(link,otherDevice,user,{...data,action:"unlink"})).status,200);
    assert.equal((await (await request(link,session,user)).json()).linked,false);
    const reset=await worker.fetch(new Request(host+"/login?floor="+floor,{headers:{cookie:otherDevice,"Sec-Fetch-Dest":"document"}}),env,{});
    assert.equal(reset.status,303);
    assert.equal(reset.headers.get("location"),"/login?floor="+floor);
    assert.equal((await request(link,otherDevice,user)).status,401);
    await request("/api/auth/logout",session,user);
    assert.equal((await request(link,session,user)).status,401);
  }
});

test("company upload schedule is read-only for the two signed-in content offices",async()=>{
  const db=database();
  const local={DB:db,NOTION_UPLOAD_CALENDAR_TOKEN:"fixture"};
  const route="/api/teams/notion-upload-calendar";
  const call=(path,session="",data)=>worker.fetch(new Request(host+path,{
    method:data?"POST":"GET",headers:{origin:host,"content-type":"application/json",cookie:session},
    body:data?JSON.stringify(data):undefined,
  }),local,{waitUntil(){}});
  const password=crypto.randomUUID();
  await call("/api/company/owner","",{label:"test",password});
  const signIn=async id=>(await call("/api/company/login","",{id,password})).headers.get("set-cookie").split(";")[0];
  const admin=await signIn("hq");
  const entries=[{title:"회사 Notion 일정",status:["작업 필요"],url:"https://app.notion.com/p/test"}];
  await db.prepare("INSERT INTO office_notion_upload_calendar(id,entries,synced_at,issue) VALUES(1,?,?,?)")
    .bind(JSON.stringify(entries),Date.now(),"관리자 전용 연결 오류").run();
  const manager=await (await call(route,admin)).json();
  assert.deepEqual(manager.entries,entries);
  assert.equal(manager.issue,"관리자 전용 연결 오류");
  assert.equal((await call(route)).status,401);
  const custom=(await (await call("/api/teams/create",admin,{id:"yt",name:"추가 사무실"})).json()).id;
  for(const team of ["yt","kr",custom]) {
    assert.equal((await call("/api/teams/key",admin,{id:team,password})).status,201);
    const loggedIn=await signIn(team);
    const response=await call(route,loggedIn);
    assert.equal(response.status,team===custom?403:200);
    if (team!==custom) {
      const body=await response.json();
      assert.deepEqual(body.entries,entries);
      assert.equal(body.oauthConfigured,undefined);
      assert.equal(body.issue,"");
    }
    assert.equal((await call(route,loggedIn,{action:"sync"})).status,403);
    assert.equal((await call(route,loggedIn,{action:"authorize"})).status,403);
  }
});

test("Office entry isolates rosters, revokes all shared sessions and protects HQ",async()=>{
  const local={DB:database()};
  const call=(route,cookie="",body)=>worker.fetch(new Request(host+route,{
    method:body?"POST":"GET",headers:{origin:host,"content-type":"application/json",cookie},
    body:body?JSON.stringify(body):undefined}),local,{waitUntil(){}});
  const password=crypto.randomUUID();
  const signIn=async(id,pass=password)=>{
    const res=await call("/api/company/login","",{id,password:pass});
    assert.equal(res.status,200);
    return res.headers.get("set-cookie").split(";")[0];
  };
  await call("/api/company/owner","",{label:"test",password});
  const admin=await signIn("hq");
  const entry="/api/teams/office-entry";
  const change=body=>call(entry,admin,body);
  const read=async id=>(await (await call(entry,admin)).json()).find(row=>row.id===id);
  const block={id:"yt",action:"access",allowed:false,revision:""};
  assert.equal((await change({...block,id:"hq"})).status,403);
  const otherPassword=crypto.randomUUID();
  for(const [id,label,pass] of [["yt","one",password],["yt","two",otherPassword],["kr","three",password]]){
    assert.equal((await call("/api/teams/key",admin,{id,label,password:pass})).status,201);
  }
  const sessions=[await signIn("yt"),await signIn("yt"),await signIn("yt",otherPassword)];
  const unaffected=await signIn("kr");
  assert.equal((await call(entry,sessions[0])).status,403);
  assert.equal((await call(entry,sessions[0],block)).status,403);
  assert.equal((await change(block)).status,200);
  for(const session of sessions){
    assert.equal((await call("/api/teams/office-status",session)).status,401);
    assert.equal((await call("/team",session)).status,302);
    assert.equal((await call("/team.rsc",session)).status,401);
  }
  assert.equal((await call("/team",unaffected)).status,200);
  for(const route of ["/api/company/login","/api/teams/login"]){
    assert.equal((await call(route,"",{id:"yt",password})).status,403);
  }
  const locked=await read("yt");
  assert.equal(locked.allowed,false);
  assert.equal((await change({...block,allowed:true})).status,409);
  assert.equal((await change({...block,allowed:true,revision:locked.revision})).status,200);
  for(const session of sessions)assert.equal((await call("/team",session)).status,302);
  await signIn("yt");
  const roster={id:"yt",action:"people",revision:"",names:["가","나"]};
  assert.equal((await change(roster)).status,200);
  assert.equal((await change(roster)).status,409);
  const saved=await read("yt");
  assert.deepEqual(saved.names,roster.names);
  assert.equal((await change({...roster,names:[],revision:saved.peopleRevision})).status,200);
  await signIn("yt");
  const rename={id:"yt",action:"rename",name:"수정 사무실",previous:saved.displayName};
  assert.equal((await change(rename)).status,200);
  const district=async()=> (await (await call("/api/teams/district")).json()).flatMap(b=>b.floors);
  assert.equal((await district()).find(f=>f.id==="yt").name,rename.name);
  const {id}=await (await call("/api/teams/create",admin,{id:"yt",name:"신규 사무실"})).json();
  const created=await read(id);
  assert.equal(created.displayName,"신규 사무실");
  assert.deepEqual(created.names,[]);
  assert.equal((await call("/api/teams/floor-display-name",admin,{id,name:"거리 사무실"})).status,200);
  assert.equal((await read(id)).displayName,"거리 사무실");
});

test("handoff exports office settings for HQ and restores them only on an enabled destination", async () => {
  const route = "/api/teams/office-handoff";
  const source = { DB: database() };
  const destination = { DB: database() };
  const request = (env, path, session, data) => worker.fetch(new Request(host + path, {
    method: data === undefined ? "GET" : "POST",
    headers: { origin: host, "content-type": "application/json", cookie: session ?? "" },
    body: data === undefined ? undefined : JSON.stringify(data),
  }), env, { waitUntil() {} });
  const setUp = async env => {
    const password = crypto.randomUUID();
    assert.equal((await request(env, "/api/company/owner", "", { label: "Owner", password })).status, 201);
    return (await request(env, "/api/company/login", "", { id: "hq", password })).headers.get("set-cookie").split(";")[0];
  };
  const sourceAdmin = await setUp(source);
  const destinationAdmin = await setUp(destination);
  const teamPassword = crypto.randomUUID();
  assert.equal((await request(source, "/api/teams/key", sourceAdmin, { id: "yt", password: teamPassword })).status, 201);
  const teamSession = (await request(source, "/api/company/login", "", { id: "yt", password: teamPassword })).headers.get("set-cookie").split(";")[0];
  const fixture = { memory: "Prioritize the source notes", manual: "Read the release checklist before starting", skills: [], plugins: [] };
  await source.DB.prepare("INSERT INTO office_agent_profiles VALUES(?,?,?,1)").bind("yt", "agent-a", JSON.stringify(fixture)).run();
  assert.equal((await request(source, route)).status, 401);
  assert.equal((await request(source, route, teamSession)).status, 403);
  await source.DB.prepare("INSERT OR REPLACE INTO office_agent_roster VALUES('hq','[]')").run();
  const downloaded = await request(source, route, sourceAdmin);
  assert.match(downloaded.headers.get("content-disposition"), /settings\.private\.json/);
  const backup = await downloaded.json();
  assert.equal(backup.format,"yc-office-settings/v2");
  assert.equal(backup.tables.office_floor_snapshot.length,3);
  for (const {team,rooms} of backup.tables.office_floor_snapshot) {
    const agents=JSON.parse(rooms).flatMap(r=>r.agents);
    assert.ok(agents.length>0);
    const roster=JSON.parse(backup.tables.office_agent_roster.find(r=>r.team===team).agents);
    assert.deepEqual(roster.map(a=>a.id).sort(),agents.map(a=>a.id).sort());
    for(const agent of agents){
      const match=r=>r.team===team&&r.agent===agent.id;
      assert.ok(["auto","chatgpt","claude"].includes(agent.ai));
      assert.equal(backup.tables.office_access.filter(match).length,1);
      const profile=JSON.parse(backup.tables.office_agent_profiles.find(match).profile);
      assert.ok(profile.manual);
      assert.ok(Array.isArray(profile.skills)&&Array.isArray(profile.plugins));
      assert.equal(typeof profile.memory,"string");
    }
  }
  const office=backup.tables.office_floor_snapshot.find(r=>r.team==="yt");
  const rooms=JSON.parse(office.rooms);
  const dept=rooms.find(r=>r.agents.length && r.kind==="desks");
  const emp=dept.agents[0];
  dept.rules="Always review";
  dept.memory=["Private context"];
  emp.ai="chatgpt";
  office.rooms=JSON.stringify(rooms);
  const match=r=>r.team==="yt"&&r.agent===emp.id;
  backup.tables.office_agent_profiles.find(match).profile=JSON.stringify({...fixture,skills:["editor"],plugins:[{name:"test",keywords:["draft"],provider:"chatgpt"}]});
  backup.tables.office_access.find(match).grants='["apps"]';
  backup.tables.office_tools.push({id:"test",team:"yt",agent:emp.id,agent_name:emp.name,service:"test",provider:"codex",plugin:"test",access:"read",updated_at:1,version:1});

  assert.deepEqual(JSON.parse(backup.tables.office_agent_profiles.find(r=>r.agent==="agent-a").profile), fixture);
  assert.equal(Object.hasOwn(backup.tables, "office_keys"), false);
  assert.equal(Object.hasOwn(backup.tables, "office_notion_calendar_oauth"), false);
  assert.equal((await request(destination, route, destinationAdmin, backup)).status, 405);
  destination.OFFICE_SETTINGS_IMPORT = "1";
  const restored = await request(destination, route, destinationAdmin, backup);
  assert.equal(restored.status, 200);
  assert.deepEqual((await (await request(destination, route, destinationAdmin)).json()).tables, backup.tables);
  assert.equal((await destination.DB.prepare("SELECT state FROM office_tools WHERE id='test'").first()).state,"expired");
  const incomplete = structuredClone(backup);
  incomplete.tables.office_agent_profiles = incomplete.tables.office_agent_profiles.filter(r=>!match(r));
  assert.equal((await request(destination, route, destinationAdmin, incomplete)).status,400);
  const invalid = structuredClone(backup);
  invalid.tables.office_agent_profiles.push(invalid.tables.office_agent_profiles[0]);
  assert.equal((await request(destination, route, destinationAdmin, invalid)).status, 400);
});

test("Login sync preserves local profiles without replacing server settings or resurrecting removed staff", async () => {
  const route = "/api/teams/office-handoff";
  const source = { DB: database() };
  const destination = { DB: database() };
  const request = (env, path, session, data) => worker.fetch(new Request(host + path, {
    method: data === undefined ? "GET" : "POST",
    headers: { origin: host, "content-type": "application/json", cookie: session ?? "" },
    body: data === undefined ? undefined : JSON.stringify(data),
  }), env, { waitUntil() {} });
  const setUp = async env => {
    const password = crypto.randomUUID();
    assert.equal((await request(env, "/api/company/owner", "", { label: "Owner", password })).status, 201);
    return (await request(env, "/api/company/login", "", { id: "hq", password })).headers.get("set-cookie").split(";")[0];
  };
  const sourceAdmin = await setUp(source);
  const destinationAdmin = await setUp(destination);
  const teamPassword = crypto.randomUUID();
  assert.equal((await request(source, "/api/teams/key", sourceAdmin, { id: "yt", password: teamPassword })).status, 201);
  const teamSession = (await request(source, "/api/company/login", "", { id: "yt", password: teamPassword })).headers.get("set-cookie").split(";")[0];
  const sync="/api/teams/local-settings?team=yt";
  const layout=async()=> (await request(source,"/api/teams/layout?team=yt",teamSession)).json();
  const dept=(await layout()).rooms.find(r=>r.agents.length);
  const {id,name}=dept.agents[0];
  const item={kind:"agent",id,name,ai:"chatgpt",context:{memory:"private",manual:"instructions",skills:["audit"],plugins:[{name:"example",provider:"chatgpt",keywords:["check"]}]}};
  assert.equal((await request(source,sync,"",item)).status,401);
  assert.equal((await request(source,sync.replace("=yt","=kr"),teamSession,item)).status,403);
  assert.equal((await request(source,sync,teamSession,{...item,ai:"unknown"})).status,400);
  const post=async data=>{const r=await request(source,sync,teamSession,data);assert.equal(r.status,200);return r.json()};
  assert.deepEqual(await post(item),{conflict:false,archived:false,changed:true});
  assert.deepEqual(await post(item),{conflict:false,archived:false,changed:false});
  assert.equal((await post({kind:"department",id:dept.id,name:dept.name,memory:["dept"],rules:"review"})).changed,true);
  const stale={...item,ai:"claude",context:{memory:"different"}};
  assert.deepEqual(await post(stale),{conflict:true,archived:true,changed:false});
  assert.deepEqual(await post(stale),{conflict:true,archived:false,changed:false});
  const newConflict={...stale,context:{memory:"concurrent"}};
  const concurrent=await Promise.all([post(newConflict),post(newConflict)]);
  assert.equal(concurrent.filter(result=>result.archived).length,1);
  assert.equal((await post({...item,id:"old-desk"})).conflict,true);
  const current=(await layout()).rooms.find(r=>r.id===dept.id);
  assert.equal(current.rules,"review");
  assert.equal(current.agents[0].ai,"chatgpt");
  assert.ok(!current.agents.some(a=>a.id==="old-desk"));
  const profile="/api/teams/agent-profile?team=yt&agent="+id;
  assert.deepEqual((await (await request(source,profile,teamSession)).json()).context,item.context);
  const blank={memory:"",manual:"",skills:[],plugins:[]};
  assert.equal((await request(source,profile,teamSession,{version:1,context:blank})).status,200);
  assert.equal((await post(item)).conflict,true);
  const file=await (await request(source,route,sourceAdmin)).json();
  assert.equal(file.tables.office_profile_recovery.length,4);
  assert.deepEqual(JSON.parse(file.tables.office_agent_profiles.find(r=>r.team==="yt"&&r.agent===id).profile),blank);
  destination.OFFICE_SETTINGS_IMPORT="1";
  assert.equal((await request(destination,route,destinationAdmin,file)).status,200);
  assert.deepEqual((await (await request(destination,route,destinationAdmin)).json()).tables,file.tables);
});

test("Saved office service limits combine with staff and connections before a Bridge app run", async () => {
  const db = database();
  const env = {DB:db};
  const call = (path, session="", data) => worker.fetch(new Request(host + path,{
    method:data===undefined?"GET":"POST",
    headers:{origin:host,"content-type":"application/json",cookie:session},
    body:data===undefined?undefined:JSON.stringify(data)
  }),env,{});
  const password = crypto.randomUUID();
  assert.equal((await call("/api/company/owner","",{label:"Owner",password})).status,201);
  const signIn = async id => (await call("/api/company/login","",{id,password})).headers.get("set-cookie").split(";")[0];
  const admin = await signIn("hq");
  assert.equal((await call("/api/teams/key",admin,{id:"yt",password})).status,201);
  const member = await signIn("yt");
  const layout = await (await call("/api/teams/layout?team=yt",member)).json();
  const employee = layout.rooms.find(room=>room.agents.length).agents[0];
  const request = {agent:employee.id,plugins:[{name:"Gmail"}]};
  const resolve = (session=member, team="yt") => call("/api/teams/office-app-access?team="+team,session,request);
  const save = (permissions,session=admin,id="yt") => call("/api/teams/permissions",session,{id,permissions});
  const scope = async value => assert.deepEqual(await (await resolve()).json(),{appAccess:{Gmail:value}});
  const staff = {agent:employee.id,agentName:employee.name,service:"Gmail",plugin:"",provider:"codex",state:"connected",access:"write"};

  assert.equal((await save({gmail:"write"},member)).status,403);
  assert.equal((await resolve(member,"kr")).status,403);
  assert.equal((await save({gmail:"write"})).status,200);
  assert.equal((await resolve()).status,403, "employee must be granted apps");
  const grants = "/api/teams/office-access?team=yt&agent="+employee.id;
  assert.equal((await call(grants,admin,{grants:["apps"],version:0})).status,200);
  assert.equal((await resolve()).status,403, "recorded connection is required");
  const connections = "/api/teams/office-tools?team=yt";
  assert.equal((await call(connections,admin,staff)).status,201);
  await scope("write");
  assert.equal((await save({gmail:"read"})).status,200);
  await scope("read");
  assert.equal((await save({gmail:"none"})).status,200);
  assert.equal((await resolve()).status,403, "office denial overrides employee and connected app");
  assert.equal((await save({gmail:"write",chatgpt:"read"})).status,200);
  await scope("read");
  assert.equal((await save({chatgpt:"none"})).status,200);
  assert.equal((await resolve()).status,403, "provider's app policy is also a ceiling");
  assert.equal((await save({chatgpt:"write"})).status,200);

  const record = (await (await call(connections,admin)).json())[0];
  assert.equal((await call(connections,admin,{...staff,id:record.id,version:record.version,access:"read"})).status,200);
  await scope("read");
  assert.equal((await call(connections,admin,{...staff,id:record.id,version:record.version+1,state:"disconnected"})).status,200);
  assert.equal((await resolve()).status,403);
  assert.equal((await save({gmail:"read"},admin,"hq")).status,200);
  assert.deepEqual(await (await call("/api/teams/permissions?team=hq",admin)).json(),{gmail:"read"});
  assert.equal((await call("/api/teams/permissions?team=hq",member)).status,403);
});
