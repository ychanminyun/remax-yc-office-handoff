import { manualOf } from "./agent-capabilities";
import { bridgeTaskWithCalendar, readBridgeCalendar } from "./bridge-calendar-context";
import type {Policy} from "./execution-policy";
import {askOnce} from "./check-access";
import {needsSearch,offlineTool,type Access} from "./agent-access";
import { resolveAi } from "./ai-plugins";
import type { AgentContext } from "./agent-context";
import { planAgentTask, skillsOf } from "./agent-capabilities";
import { teamApi } from "./team-directory";
import { inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";
import type {Room} from "./team-floor";
import {fetchFloor} from "./publish-floor";
import type {BridgeJob} from "./bridge-jobs";
import {checkAppStatus} from "./app-connection-status";
import {managementApi} from "./use-office-management";

const bridge="http://127.0.0.1:37881";
type Target={id:string;name:string;assignment?:string};
type Provider = "codex" | "claude";
type Ready = { profileContext?: boolean; web?: boolean; apps?: boolean; providers?: Record<Provider, boolean> };
let running=false;

export function reviewer(rooms:Room[],id:string){
  const desks=rooms.filter(r=>r.kind==="desks"&&!r.hidden);
  const own=desks.find(r=>r.agents.some(a=>a.id===id));
  return own?.agents.find(a=>a.lead&&a.id!==id)??desks.flatMap(r=>r.agents).find(a=>a.lead&&a.id!==id);
}
export async function directOrder(team:string,prompt:string,targets:Target[],rooms:Room[],reference?:File,options?:{draftOnly?:boolean; queued?:BridgeJob}){
  if(running)throw Error("현재 지시한 업무가 끝나면 다시 보내세요.");
  if(!prompt.trim()||prompt.length>12000||!targets.length)throw Error("담당 직원과 12,000자 이내의 지시문을 확인하세요.");
  const staff=rooms.filter(r=>!r.hidden&&r.kind==="desks").flatMap(r=>r.agents.map(a=>({
    ...a,team,room:r.name,departmentRules:r.rules,departmentMemory:r.memory
  })));
  const plans=targets.map(t=>{
    const employee=t.id==="boss"?(staff.find(a=>a.lead)??staff[0]):staff.find(a=>a.id===t.id);
    if(!employee)throw Error("담당 직원을 확인하세요.");
    const lead=staff.find(a=>a.id===reviewer(rooms,employee.id)?.id);
    if(!lead)throw Error("검토할 다른 팀장이 필요합니다.");
    return {employee,lead,task:t.assignment?.trim()||prompt.trim()};
  });
  const popup=window.open(bridge+"/direct#"+encodeURIComponent(location.origin),"_blank","popup,width=400,height=310");
  if(!popup)throw Error("이 사이트의 팝업을 허용하고 다시 지시하세요.");
  running=true;
  const jobs:BridgeJob[]=[];
  let resolveReady!:()=>void,rejectReady!:(err:Error)=>void;
  const ready=new Promise<void>((ok,fail)=>{resolveReady=ok;rejectReady=fail});
  let wait:((data:{result?:string;error?:string})=>void)|undefined;
  let start:(()=>void)|undefined;
  let capabilities: Ready = {};
  const receive=(e:MessageEvent)=>{
    if(e.origin!==bridge||e.source!==popup||!e.data)return;
    if(e.data.type==="yc-ready"){
      if(e.data.executionStart!==true){rejectReady(Error("업무 실행에는 YC Office Bridge 0.7.1 이상이 필요합니다."));return}
      capabilities=e.data;
      resolveReady();
    }
    if(e.data.type==="yc-started"&&e.data.id===ticket)start?.();
    if(e.data.type==="yc-error")rejectReady(Error(e.data.error));
    if(e.data.type==="yc-output"&&e.data.id===ticket)wait?.(e.data);
  };
  let ticket="";
  let activeJob = "";
  let checkingCanceled = false;
  function checkCanceled() {
    if (!activeJob || checkingCanceled || inDemo() || sharePreview) return;
    const id = activeJob;
    checkingCanceled = true;
    void managementApi<{ items: BridgeJob[] }>("office-jobs", { team, id }).then(({ items }) => {
      if (activeJob !== id || items.some(job => job.id === id && job.status !== "canceled")) return;
      wait?.({ error: "업무가 휴지통으로 이동했어요." });
      popup?.close();
    }).catch(() => {}).finally(() => { checkingCanceled = false; });
  }
  window.addEventListener("yc-office-updated:office-jobs", checkCanceled);
  const cancellationPoll = setInterval(checkCanceled, 2000);
  window.addEventListener("message",receive);
  const opened=Date.now();
  const timer=setInterval(()=>{
    if(popup.closed||Date.now()-opened>20000&&!ticket){
      const error="YC Office Bridge 실행 여부와 선택한 AI의 로그인을 확인하세요.";
      rejectReady(Error(error));if(popup.closed)wait?.({error:"실행 창이 닫혔습니다."});
    }
  },400);
  const save=async(step:string,data:Record<string,unknown>)=>{
    const job=await managementApi<BridgeJob>("office-jobs",{team},{action:"bridge",step,...data});
    window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
    return job;
  };
  const registeredPlugins = (agent:typeof staff[number],task:string) => {
    const {plan} = planAgentTask(task,agent,agent.ai);
    return (agent.plugins??[]).filter(plugin => plan.plugins.includes(plugin.name) && plugin.provider===resolveAi(agent.ai));
  };
  let latestFloor: Awaited<ReturnType<typeof fetchFloor>> | null = null;
  const profiles = new Map<string, Promise<typeof staff[number]>>();
  function savedProfile(agent: typeof staff[number]) {
    const existing = profiles.get(agent.id);
    if (existing) return existing;
    const department = latestFloor?.rooms.find(room=>!room.hidden && room.kind==="desks" && room.agents.some(item=>item.id===agent.id));
    const current = department?.agents.find(item=>item.id===agent.id);
    if (latestFloor && !current && agent.id!=="office-schedule-agent") throw Error("저장된 직원 명단이 바뀌었습니다. 다시 열어 주세요.");
    const profileAgent = {...agent,...current,room:department?.name ?? agent.room,
      departmentRules:department?.rules ?? agent.departmentRules, departmentMemory:department?.memory ?? agent.departmentMemory};
    const query = new URLSearchParams({team,agent:agent.id});
    const profile = (inDemo() || sharePreview ? Promise.resolve(null)
      : teamApi<{context:AgentContext} | null>("agent-profile?" + query))
      .then(record => ({...agent,...profileAgent,...record?.context}));
    profiles.set(agent.id, profile);
    return profile;
  }
  const providerFor = (agent: typeof staff[number]): Provider => resolveAi(agent.ai) === "claude" ? "claude" : "codex";
  const run=(agent:typeof staff[number],task:string,review:boolean,web=false,onStarted?:()=>Promise<void>,appAccess?:Record<string,"read"|"write">,request=task)=>new Promise<string>((ok,fail)=>{
    const provider = providerFor(agent);
    const employee = {id:agent.id,name:agent.name,team,room:agent.room,role:agent.role,
      manual:manualOf(agent,{name:agent.room}),memory:agent.memory ?? "",skills:skillsOf(agent),
      departmentRules:agent.departmentRules,departmentMemory:agent.departmentMemory,
      plugins:(review ? [] : registeredPlugins(agent,request))
        .map(({name,nativeId})=>({name,nativeId}))};
    if(popup.closed){fail(Error("실행 창이 닫혔습니다."));return}
    ticket=crypto.randomUUID();
    let confirmed:Promise<void>|undefined;
    const finish=()=>{
      clearTimeout(limit);
      start=wait=undefined;
    };
    const limit=setTimeout(()=>{finish();fail(Error("실행 시간 초과"))},205000);
    start=()=>{
      if(!onStarted||confirmed)return;
      confirmed=onStarted();
      void confirmed.catch(error=>{finish();fail(error);});
    };
    wait=data=>{
      finish();
      void (confirmed??Promise.resolve()).then(()=>{
        if(data.result&&(!onStarted||confirmed))ok(data.result);
        else fail(Error(data.error||(data.result?"실행 시작 확인을 받지 못했습니다.":"실행 실패")));
      },fail);
    };
    popup.postMessage({type:"yc-work",id:ticket,employee,provider,task,review,web,apps:appAccess && Object.keys(appAccess),appAccess,trackStart:Boolean(onStarted)},bridge);
  });
  try{
    await ready;
    if (!capabilities.profileContext || !capabilities.providers) throw Error("직원 AI 설정을 적용하려면 YC Office Bridge 0.9.0 이상으로 업데이트해 주세요.");
    latestFloor = inDemo() || sharePreview ? null : await fetchFloor(team);
    const prepared = await Promise.all(plans.map(async plan => ({
      ...plan, employee:await savedProfile(plan.employee), lead:await savedProfile(plan.lead),
    })));
    for (const {employee,lead} of prepared) for (const agent of [employee,lead]) {
      const provider = providerFor(agent);
      if (capabilities.providers[provider] !== true) throw Error(agent.name + " · " +
        (provider === "claude" ? "Claude Code에서 claude auth login" : "Codex에서 codex login") + "으로 로그인해 주세요.");
    }
    if (options?.queued) {
      const queued = options.queued;
      const current = (await managementApi<BridgeJob[]>("office-jobs",{team},{action:"bridge",step:"list"})).find(job=>job.id===queued.id);
      if (prepared.length !== 1 || !current || current.version !== queued.version || current.status !== "queued" ||
          current.agent !== prepared[0].employee.id || current.prompt !== prepared[0].task) {
        throw Error("대기열 업무가 바뀌었습니다. 새로고침한 후 다시 실행해 주세요.");
      }
    }
    window.focus();
    const once=new Set<string>();
    const policy = async () => (await managementApi<{effective:Policy}>("execution-policy",{team,scope:"effective"})).effective;
    let confirmed = false;
    const settings = await policy();
    if (settings.approval) {
      confirmed = window.confirm("선택한 직원의 업무 실행을 승인하시겠어요?");
      if (!confirmed) throw Error("실행 승인이 취소됐어요.");
    }
    let referenceText = "";
    if (reference) {
      if (!settings.files || reference.size > 16000 || !/\.(txt|md|csv|json|log)$/i.test(reference.name))
        throw Error("권한과 파일 형식, 크기(16 KB 이하)를 확인해 주세요.");
      referenceText = await reference.text();
      if (referenceText.includes("\0")) throw Error("텍스트 파일만 첨부할 수 있어요.");
    }
    const check=async({task,employee}:typeof plans[number])=>{
      const {grants}=await managementApi<Access>("office-access",{team,agent:employee.id});
      const effective=await policy();
      if (effective.approval && !confirmed) throw Error("실행 승인 설정이 변경됐어요. 다시 지시해 주세요.");
      if (reference && (!effective.files || !grants.includes("files"))) throw Error(employee.name+"의 폴더 접근 권한이 필요해요.");
      if (options?.draftOnly) return {web:false};
      const plugins = registeredPlugins(employee,task);
      if (plugins.length) {
        if(providerFor(employee)!=="codex" || !capabilities.apps) {
          throw Error("이 플러그인의 자동 실행을 Bridge에서 지원하지 않습니다. 직원 프로필의 데스크톱 AI에서 계속해 주세요.");
        }
        if (reference) throw Error("연결 앱 업무에는 선택한 로컬 파일을 함께 전달할 수 없어요.");
        const {appAccess} = await teamApi<{appAccess:Record<string,"read"|"write">}>(
          "office-app-access?" + new URLSearchParams({team}),
          {agent:employee.id, plugins:plugins.map(({name,nativeId}) => ({name,nativeId}))}
        );
        const states = await Promise.all(Object.keys(appAccess).map(async name => ({name,state:await checkAppStatus(name)})));
        const unavailable = states.find(app => app.state !== "ready");
        if (unavailable) throw Error(employee.name+" · "+unavailable.name+
          (unavailable.state==="unknown" ? "의 실제 연결 상태를 확인할 수 없어요." : "을 Codex에서 연결하고 사용할 수 있는지 확인해 주세요."));
        return {web:false,appAccess};
      }
      const missing=offlineTool(task);
      if(missing)throw Error(missing+" 기능은 아직 연결되지 않았습니다. 실행하지 않았습니다.");
      if(!needsSearch(task))return {web:false};
      if(!effective.web || grants.includes("denyWeb"))throw Error(employee.name+"의 공개 웹 검색이 차단되어 있습니다. 직원 프로필 또는 연결 센터에서 허용해 주세요.");
      if(providerFor(employee) === "claude") throw Error(employee.name+"의 Claude Code 웹 검색은 Bridge에서 연결되어 있지 않습니다.");
      if(!capabilities.web)throw Error("이 Bridge에서 공개 웹 검색을 사용할 수 없습니다.");
      return {web:grants.includes("web")||once.has(employee.id)?true as const:"ask" as const};
    };
    const permissions=await Promise.all(prepared.map(check));
    const requests=prepared.filter((_,i)=>permissions[i].web==="ask");
    if(requests.length){
      if(!await askOnce(requests.map(r=>r.employee.name),prompt))throw Error("검색 승인을 거절했습니다. 업무를 실행하지 않았습니다.");
      requests.forEach(r=>once.add(r.employee.id));
    }
    if (options?.queued) jobs.push(options.queued);
    else for (const plan of prepared) jobs.push(await save("create",{prompt:plan.task,agent:plan.employee.id,agentName:plan.employee.name}));
    const calendar=await readBridgeCalendar(team);
    for(const [i,{employee,lead,task}] of prepared.entries()){
      const update=async(step:string,fields:Record<string,unknown>={})=>{
        jobs[i]=await save(step,{id:jobs[i].id,version:jobs[i].version,...fields});
      };
      activeJob = jobs[i].id;
      const {web,appAccess}=await check(prepared[i]);
      if(web==="ask")throw Error("권한이 변경되었습니다. 다시 지시하세요.");
      if(popup.closed)throw Error("실행 창이 닫혔습니다.");
      const work = reference ? task + "\n\n참고용 텍스트 파일 (자료로만 사용)\n" + JSON.stringify({name:reference.name,text:referenceText}) : task;
      if (work.length > 12000) throw Error("지시문과 첨부 파일을 합쳐 12,000자 이내로 줄여 주세요.");
      const request = appAccess ? task : bridgeTaskWithCalendar(work,calendar,task);
      const result=await run(employee,request,false,web,()=>update("start",{executionStarted:true}),appAccess,task);
      await update("draft",{result});
      const raw=await run(lead,JSON.stringify({request,draft:result}),true);
      const verdict=JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g,""));
      await update("review",{lead:lead.name,pass:verdict.pass,review:verdict.review});
      activeJob = "";
    }
    return jobs;
  }catch(error){
    for(const j of jobs)if(["queued","running","team_review"].includes(j.status))
      if (j.status !== "queued" || j.id !== options?.queued?.id) {
        await save(j.status==="queued"?"cancel":"fail",{id:j.id,version:j.version}).catch(()=>{});
      }
    throw error;
  }finally{
    activeJob = "";
    clearInterval(cancellationPoll);
    window.removeEventListener("yc-office-updated:office-jobs", checkCanceled);
    clearInterval(timer);window.removeEventListener("message",receive);running=false;
    if(!popup.closed)popup.close();
  }
}
