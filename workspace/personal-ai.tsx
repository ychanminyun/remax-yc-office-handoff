"use client";
import { bridgeTaskWithCalendar, readBridgeCalendar } from "./bridge-calendar-context";
import {accessMessage} from "./check-access";
import {useEffect,useRef,useState} from "react";
import type {OfficeId} from "./team-directory";
import type {Room} from "./team-floor";
import "./personal-ai.css";
import {CodexQueue} from "./codex-queue";

const bridge="http://127.0.0.1:37881";
const providers=[
  {id:"codex",name:"ChatGPT",app:"Codex",url:"https://chatgpt.com/",login:"codex login"},
  {id:"claude",name:"Claude",app:"Claude Code",url:"https://claude.ai/",login:"claude auth login"},
] as const;
type Provider=typeof providers[number]["id"];
type Status=Record<Provider,boolean>;
export function PersonalAI({team,rooms}:{team:OfficeId;rooms:Room[]}) {
  const roster=rooms.filter(r=>r.kind==="desks"&&!r.hidden).flatMap(r=>r.agents.map(a=>({
    team,id:a.id,lead:a.lead,room:r.name,name:a.name,role:a.role||"",manual:a.manual||"",ai:a.ai
  })));
  const [selected,pick]=useState("");
  const employee=roster.find(a=>a.id===selected)??roster[0];
  const [task,edit]=useState("");
  const [status,setStatus]=useState<Status>();
  const [checking,setChecking]=useState(false);
  const [message,notify]=useState("");
  const [output,show]=useState("");
  const [manual,setManual]=useState(false);
  const active=useRef<AbortController|null>(null);
  const pending=useRef<Window|null>(null);
  const cleanup=useRef<()=>void>(()=>{});
  useEffect(()=>()=>{active.current?.abort();cleanup.current()},[]);
  async function check(){
    active.current?.abort();
    const control=active.current=new AbortController();
    setChecking(true);notify("");setStatus(undefined);
    if(location.protocol==="https:"){
      const popup=window.open(bridge+"/#status=1&origin="+encodeURIComponent(location.origin),"_blank","popup,width=520,height=430");
      if(!popup){setChecking(false);notify("팝업을 허용하고 다시 확인하세요.");return}
      const timeout=setTimeout(()=>{control.abort();setChecking(false);notify("응답이 없습니다. 위에서 Bridge를 설치한 뒤 다시 확인하세요.")},19000);
      control.signal.addEventListener("abort",()=>clearTimeout(timeout),{once:true});
      window.addEventListener("message",e=>{
        if(e.origin!==bridge||e.source!==popup||e.data?.type!=="availability"||typeof e.data.codex!=="boolean"||typeof e.data.claude!=="boolean")return;
        setStatus({codex:e.data.codex,claude:e.data.claude});
        control.abort();setChecking(false);popup.close();
      },{signal:control.signal});
      return;
    }
    const timer=setTimeout(()=>control.abort(),18000);
    try{
      const r=await fetch(bridge+"/availability",{signal:control.signal,cache:"no-store",credentials:"omit"});
      const data=await r.json();
      if(!r.ok||typeof data.codex!=="boolean"||typeof data.claude!=="boolean")throw Error();
      setStatus(data);
    }catch{notify("Bridge를 설치하고 로컬 연결을 허용한 뒤 다시 확인하세요.")}
    finally{clearTimeout(timer);setChecking(false)}
  }
  function launch(provider:Provider){
    if(!employee)return;
    if(pending.current&&!pending.current.closed){pending.current.focus();notify("열려 있는 실행 창을 먼저 닫아 주세요.");return}
    cleanup.current();
    const child=window.open(bridge+"/#profile=1&team="+team+"&origin="+encodeURIComponent(location.origin),"_blank");
    if(!child){notify("팝업을 허용하고 다시 열어 주세요.");return}
    pending.current=child;
    const calendar=readBridgeCalendar(team);
    let handedOff=false;
    const timer=setTimeout(()=>notify("Bridge 응답이 없습니다. 이 컴퓨터에서 Bridge를 시작하고 다시 열어 주세요."),8000);
    async function receive(e:MessageEvent){
      if(e.origin!==bridge||e.source!==child)return;
      if(e.data?.type==="yc-access"){void accessMessage(e,team,employee!.id,child!);return}
      if(e.data?.type==="ready"){
        if(!e.data.access){child?.close();notify("Bridge 0.8.0으로 업데이트하세요.");return}
        clearTimeout(timer);
        if (handedOff) return;
        handedOff=true;
        const taskWithCalendar=bridgeTaskWithCalendar(task,await calendar);
        if (!child || child.closed || pending.current!==child) return;
        child.postMessage({type:"employee",employee,provider,task:taskWithCalendar},bridge);
        notify("Bridge 창에서 계정과 업무를 확인하고 실행을 누르세요.");
      }
      if(e.data?.type==="availability"&&typeof e.data.codex==="boolean"&&typeof e.data.claude==="boolean")
        setStatus({codex:e.data.codex,claude:e.data.claude});
      if(e.data?.type==="result"&&e.data.team===team&&e.data.id===employee.id&&typeof e.data.result==="string"){
        show(employee.name+" · "+(e.data.provider==="claude"?"Claude Code · 직접 입력":"Codex")+"\n\n"+e.data.result);
        notify("결과를 받았습니다. 페이지를 나가기 전에 복사하세요.");
      }
    }
    window.addEventListener("message",receive);
    cleanup.current=()=>{clearTimeout(timer);window.removeEventListener("message",receive)};
  }
  const prompt=employee?[employee.room+" · "+employee.name,employee.role,employee.manual,task.trim()].filter(Boolean).join("\n\n"):"";
  async function copy(text:string){
    try{await navigator.clipboard.writeText(text);notify("복사했습니다. 원하는 웹사이트나 앱에 붙여넣으세요.")}
    catch{notify("클립보드 접근이 차단됐습니다. 아래 내용을 직접 복사하세요.");setManual(true)}
  }
  return <section className="panel yc-personal" aria-label="내 AI 구독">
    <header className="panel-head"><h2>내 AI 구독</h2><button className="btn-s" type="button" disabled={checking} onClick={check}>{checking?"확인 중…":"로그인 확인"}</button></header>
    <div className="panel-body stack">
      <p className="muted">이 컴퓨터에 로그인한 개인 계정으로 실행합니다. 사무실을 바꿔도 계정은 바뀌지 않습니다. 로그인 확인은 사용량을 차감하지 않습니다.</p>
      <div className="yc-assign">
        <label>담당 직원<select value={employee?.id??""} onChange={e=>pick(e.target.value)}>
          {roster.map(a=><option key={a.id} value={a.id}>{a.room} · {a.name}</option>)}
        </select></label>
        <label>업무 지시<textarea maxLength={12000} rows={2} placeholder="직원에게 요청할 내용을 입력하세요." value={task} onChange={e=>edit(e.target.value)}/></label>
      </div>
      <CodexQueue team={team} rooms={rooms} employee={employee} task={task} edit={edit}/>
      <div className="yc-pair">{providers.map(p=><section key={p.id} className="yc-account">
        <div><strong>{p.name}</strong><span data-ok={!!status?.[p.id]}>{p.app} · {checking?"확인 중":!status?"미확인":status[p.id]?"로그인 확인":"설치·로그인 확인 필요"}</span></div>
        <div><button type="button" className="btn-s primary" disabled={!employee} onClick={()=>launch(p.id)}>{p.app} 실행 창</button>
        <a target="_blank" rel="noopener noreferrer" href={p.url}>{p.name} 웹 열기 ↗</a></div>
        {status&&!status[p.id]&&<small>터미널에서 <code>{p.login}</code> 실행 후 구독으로 로그인하세요.</small>}
      </section>)}</div>
      <b>데모에서도 실행하면 실제 구독 한도나 크레딧을 사용합니다.</b>
      <small>API 키는 사용하지 않습니다. 잔여량과 추가 결제 설정은 각 서비스에서 확인하세요. 웹·데스크톱 앱과 CLI의 로그인은 다를 수 있습니다. Claude Code는 터미널에서 직접 전송하고 답변을 붙여넣으세요. 자동 검토와 결재는 Codex 전용입니다.</small>
      <div className="yc-actions"><button type="button" className="btn-s" disabled={!employee||!task.trim()} onClick={()=>copy(prompt)}>웹·앱용 지시문 복사</button>
        <button className="btn-s" type="button" aria-expanded={manual} onClick={()=>setManual(!manual)}>웹·앱 결과 직접 입력</button></div>
      {manual&&<><pre>{prompt}</pre><textarea aria-label="웹 또는 앱에서 받은 결과" placeholder="답변을 여기에 붙여넣으세요." rows={4} value={output} onChange={e=>show(e.target.value)}/></>}
      <div role="status">{message}</div>
      {output&&<div><h3>내 실행 결과</h3><pre>{output}</pre><button type="button" className="btn-s" onClick={()=>copy(output)}>결과 복사</button> <button type="button" className="btn-s" onClick={()=>{show("");notify("")}}>지우기</button></div>}
    </div>
  </section>
}
