import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const compiled = await build({
  entryPoints: ["workspace/direct-office.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
  plugins: [{
    name: "office-runtime-fixture",
    setup(context) {
      const dependencies = {
        "../demo-view": "export const inDemo=()=>false;",
        "../share-preview": "export const sharePreview=false;",
        "./publish-floor": "export const fetchFloor=(...args)=>globalThis.fixtureFloor(...args);",
        "./team-directory": "export const teamApi=(...args)=>globalThis.fixtureProfile(...args);",
        "./check-access": "export const askOnce=()=>true;",
        "./bridge-calendar-context": "export const readBridgeCalendar=()=>null; export const bridgeTaskWithCalendar=(task)=>task;",
        "./use-office-management": "export const managementApi=(...args)=>globalThis.fixtureManagement(...args);",
        "./agent-capabilities": "export const manualOf=a=>a.manual??'default'; export const planAgentTask=(task,agent)=>({plan:{plugins:agent.plugins?.map(plugin=>plugin.name)??[]}}); export const skillsOf=agent=>agent.skills??[];",
      };
      context.onResolve({filter:/./}, request => Object.hasOwn(dependencies,request.path)
        ? {path:request.path,namespace:"office-runtime-fixture"} : undefined);
      context.onLoad({filter:/./,namespace:"office-runtime-fixture"}, request => ({contents:dependencies[request.path]}));
    },
  }],
});
const { directOrder } = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64"));

test("Bridge work loads current profiles, uses separate draft and review providers and scopes apps per employee", async t => {
  const rooms = [{name:"Design",rules:"check",memory:["context"],kind:"desks",agents:[
    {id:"worker",name:"Editor",role:"Draft",ai:"claude"},
    {id:"lead",name:"Lead",role:"Review",ai:"chatgpt",lead:true},
  ]}];
  const confirmed = [{...rooms[0],agents:rooms[0].agents.map(agent=>({...agent,ai:agent.id==="worker"?"chatgpt":"claude"}))}];
  globalThis.fixtureFloor=()=>({rooms:confirmed});
  let liveConnection = "ready";
  let allowed = true;
  t.mock.method(globalThis,"fetch",async input=>{
    const url = new URL(input);
    assert.equal(url.pathname,"/app-status");
    assert.equal(url.searchParams.get("name"),"Notion");
    return Response.json({state:liveConnection});
  });
  globalThis.fixtureProfile=async (route,data)=>{
    if (route.startsWith("office-app-access?")) {
      assert.equal(route,"office-app-access?team=yt");
      assert.deepEqual(data,{agent:"worker",plugins:[{name:"Notion",nativeId:undefined}]});
      if (!allowed) throw Error("office policy denied");
      return {appAccess:{Notion:"read"}};
    }
    return {context:{
      manual:"saved manual",memory:"saved memory",skills:["checklist"],plugins:route.endsWith("=worker")
        ? [{name:"Notion",keywords:[],provider:"chatgpt"}] : [],
    }};
  };
  const transitions=[];
  globalThis.fixtureManagement=async (resource,_query,data)=>{
    if (resource==="execution-policy") return {effective:{approval:false,files:true,web:true}};
    if (resource==="office-access") return {grants:["apps"]};
    if (resource==="office-jobs" && !data) return {items:[{id:"job",status:"running"}]};
    transitions.push(data.step);
    return {id:"job",version:transitions.length,status:({create:"queued",start:"running",draft:"team_review",review:"awaiting_approval"})[data.step]};
  };
  globalThis.location={origin:"https://office.test"};
  const messages=[];
  const browser=new EventTarget();
  const popup={closed:false,close(){this.closed=true;},postMessage(message){
    messages.push(message);
    if (message.trackStart) emit({type:"yc-started",id:message.id});
    emit({type:"yc-output",id:message.id,result:message.review?'{"pass":true,"review":"Checked"}':"Draft"});
  }};
  function emit(data) {
    const event = new Event("message");
    Object.assign(event,{data,origin:"http://127.0.0.1:37881",source:popup});
    browser.dispatchEvent(event);
  }
  globalThis.window=Object.assign(browser,{focus(){},open(){
    popup.closed=false;
    queueMicrotask(()=>emit({type:"yc-ready",profileContext:true,web:true,apps:true,executionStart:true,providers:{codex:true,claude:true}}));
    return popup;
  }});
  await directOrder("yt","Draft notes",[{id:"worker",name:"Editor"}],rooms);
  assert.deepEqual(transitions,["create","start","draft","review"]);
  assert.deepEqual(messages.map(message=>message.provider),["codex","claude"]);
  assert.ok(messages.every(m=>m.employee.departmentRules==="check" && m.employee.departmentMemory[0]==="context"));
  assert.ok(messages.every(message=>message.employee.manual==="saved manual"&&message.employee.memory==="saved memory"));
  assert.deepEqual(messages[0].appAccess,{Notion:"read"});
  assert.equal(messages[1].appAccess,undefined);
  liveConnection = "missing";
  await assert.rejects(directOrder("yt","Draft notes",[{id:"worker",name:"Editor"}],rooms), /Notion/);
  allowed = false;
  liveConnection = "ready";
  await assert.rejects(directOrder("yt","Draft notes",[{id:"worker",name:"Editor"}],rooms), /office policy denied/);
  assert.equal(messages.length,2,"blocked app calls never reach the Bridge");
});
