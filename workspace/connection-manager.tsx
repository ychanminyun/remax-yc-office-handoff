"use client";
import { inDemo } from "../demo-view";
import { OfficePassword } from "./office-password";
import {BridgeDownload} from "./bridge-download";
import {AccessPanel} from "./access-panel";

import { useEffect, useState, type FormEvent } from "react";
import { accessLevels, connectionStatuses, officeTimestamp, type OfficeConnection } from "./office-management";
import { managementApi, useManagementData } from "./use-office-management";
import { useFloorRooms } from "./team-office";
import { officeInfo, teamApi, useDirectory, type OfficeId } from "./team-directory";
import "./office-management.css";
import { SERVICES, servicePermission, type Permission, type ServicePermissions } from "./service-permissions";
import { PersonalAI } from "./personal-ai";

const providers={claude:"Claude Cowork",codex:"ChatGPT Codex",web:"웹 서비스"} as const;
type Draft = Pick<OfficeConnection,"agent"|"agentName"|"service"|"provider"|"plugin"|"state"|"access"> & { id?:string; version?:number };
const empty:Draft={agent:"",agentName:"",service:"",provider:"web",plugin:"",state:"disconnected",access:"none"};

import {ExecutionPolicyPanel} from "./execution-policy-panel";

export function ConnectionManager({ admin=false, team }: {admin?:boolean;team?:OfficeId}) {
  const directory=useDirectory();
  const options=[...new Set<OfficeId>(["hq","yt","kr",...directory.map(item=>item.id)])];
  const picked = team ?? "hq";
  function selectOffice(id:OfficeId) {
    if (id === picked) return;
    const url = new URL(window.location.href);
    url.searchParams.set(url.pathname === "/connections" ? "team" : "as",id);
    window.history.pushState(window.history.state,"",url);
  }
  return <div className="stack">
    {admin&&<nav className="tabs yc-offices" aria-label="사무실별 연결 및 권한">
      {options.map(id=><button type="button" key={id} className={id===picked?"on":""} aria-pressed={id===picked} onClick={()=>selectOffice(id)}>{officeInfo(id).label}</button>)}
    </nav>}
    {admin && <OfficePassword key={"password:"+picked} team={picked}/>}
    {(!admin || picked==="hq") && <ExecutionPolicyPanel key={"execution:"+picked} team={picked} scope="personal"/>}
    {admin && <ExecutionPolicyPanel key={"team-execution:"+picked} team={picked} scope="team"/>}
    <BridgeDownload/>
    <ConnectionOffice key={picked} team={picked}/>
    <TeamServicePolicy key={"policy:"+picked} team={picked} admin={admin}/>
  </div>;
}

function ConnectionOffice({team}:{team:OfficeId}) {
  const [rooms]=useFloorRooms(team);
  const {data,error,refresh}=useManagementData<OfficeConnection[]>("office-tools",{team});
  const {data:remoteAgents}=useManagementData<Array<{id:string;name:string}>>("office-roster",{team});
  const [tab,setTab]=useState<"people"|"agents">("people");
  const [draft,setDraft]=useState<Draft|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [filter,setFilter]=useState("");
  const agents=new Map([
    ...(remoteAgents??[]).map(agent=>[agent.id,agent.name] as const),
    ...rooms.filter(room=>room.kind==="desks").flatMap(room=>room.agents.map(agent=>[agent.id,agent.name] as const)),
  ]);
  const shown=(data??[]).filter(record=>tab==="people"?!record.agent:record.agent&&(!filter||record.agent===filter));
  async function change(input:Record<string,unknown>){
    if(busy) return;
    setBusy(true);setNotice("");
    try {
      await managementApi("office-tools",{team},input);
      setDraft(null);
      await refresh();
    } catch(error) {setNotice(error instanceof Error?error.message:"연결 정보를 저장하지 못했어요.");}
    finally{setBusy(false);}
  }
  return <><section className="panel">
    <header className="panel-head"><h2>직원별 실행 권한</h2></header>
    <div style={{padding:16}}><label>직원 선택 <select aria-label="권한 설정 직원" value={filter} onChange={e=>{setFilter(e.target.value);setDraft(null)}}>
      <option value="">직원을 선택하세요</option>{[...agents].map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>
    {filter&&agents.has(filter)&&<AccessPanel team={team} agent={filter} name={agents.get(filter)!}/>}</div>
  </section>
      <PersonalAI team={team} rooms={rooms}/><section className="panel" aria-label="앱과 플러그인 연결 현황">
    <header className="panel-head"><h2>{officeInfo(team).label} · 앱 및 플러그인</h2></header>
    <div className="panel-body stack">
      <p className="muted">Claude Cowork, ChatGPT Codex 또는 웹 서비스에서 확인한 연결과 권한을 기록해요. 저장한 내용은 사무실에서 공유됩니다.</p>
      <div className="om-controls">
        <div className="row" role="group" aria-label="연결 대상">
          <button type="button" className="btn-s" aria-pressed={tab==="people"} onClick={()=>{setTab("people");setDraft(null);}}>인간 사용자 연결</button>
          <button type="button" className="btn-s" aria-pressed={tab==="agents"} onClick={()=>{setTab("agents");setDraft(null);}}>에이전트 사용 권한</button>
        </div>
        {tab==="agents"&&<label>에이전트 <select aria-label="에이전트 필터" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="">전체 직원</option>{[...agents].map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select></label>}
        <button type="button" className="btn-s primary" disabled={busy} onClick={()=>{
          const agent=tab==="agents" ? filter || agents.keys().next().value || "" : "";
          setDraft({...empty,agent,agentName:agents.get(agent)||""});
        }}>＋ 추가</button>
      </div>
      {draft&&<form className="om-entry" onSubmit={(e:FormEvent)=>{e.preventDefault();if(tab==="agents"&&!draft.agent)return;void change(draft);}}>
        <div className="om-form">
          {tab==="agents"&&<label>담당 에이전트<select aria-label="담당 에이전트" required disabled={!!draft.id} value={draft.agent}
            onChange={e=>setDraft({...draft,agent:e.target.value,agentName:agents.get(e.target.value)||""})}>
            <option value="">직원 선택</option>{[...agents].map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select></label>}
          <label>앱 또는 서비스<input required maxLength={100} value={draft.service} onChange={e=>setDraft({...draft,service:e.target.value})}/></label>
          <label>앱 유형<select aria-label="앱 유형" value={draft.provider} onChange={e=>setDraft({...draft,provider:e.target.value})}>
            {Object.entries(providers).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>플러그인 이름 또는 ID<input maxLength={160} value={draft.plugin} onChange={e=>setDraft({...draft,plugin:e.target.value})}/></label>
          <label>연결 상태<select aria-label="연결 상태" value={draft.state} onChange={e=>setDraft({...draft,state:e.target.value as Draft["state"]})}>
            {Object.entries(connectionStatuses).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          <label>권한<select aria-label="권한" value={draft.access} onChange={e=>setDraft({...draft,access:e.target.value as Draft["access"]})}>
            {Object.entries(accessLevels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select></label>
          <button type="submit" className="btn-s primary" disabled={busy}>저장</button>
          <button type="button" className="btn-s" disabled={busy} onClick={()=>setDraft(null)}>취소</button>
        </div>
      </form>}
      {(error||notice)&&<p role="alert">{error||notice}</p>}
      {!data&&!error&&<p role="status">연결 목록을 불러오는 중…</p>}
      {!!data&&!shown.length&&<p className="muted">등록된 연결이 없어요.</p>}
      <div className="om-grid">
        {shown.map(item=><article className="om-entry" key={item.id}>
          <h3>{item.service}</h3>
          <span>{item.agentName || item.ownerName} · {providers[item.provider as keyof typeof providers]}</span>
          {item.plugin&&<span className="muted">{item.plugin}</span>}
          <div className="row"><span className="badge tone-neutral">{connectionStatuses[item.state]}</span><span>{accessLevels[item.access]}</span></div>
          <small className="muted">수동 확인 · {officeTimestamp.format(item.updatedAt)}</small>
          {item.editable&&<div className="row">
            <button type="button" className="btn-s" disabled={busy} aria-label={item.service+" 수정"} onClick={()=>setDraft(item)}>✎ 수정</button>
            <button type="button" className="btn-s danger" disabled={busy} aria-label={item.service+" 삭제"} onClick={()=>{
              if(window.confirm(item.service+" 연결 기록을 삭제할까요?")) void change({action:"delete",id:item.id,version:item.version});
            }}>− 삭제</button>
          </div>}
        </article>)}
      </div>
    </div>
  </section></>;
}

export function TeamServicePolicy({team,admin}:{team:OfficeId;admin:boolean}) {
  const [saved,setSaved]=useState<ServicePermissions|null>(null);
  const [draft,setDraft]=useState<ServicePermissions>({});
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    teamApi<ServicePermissions>("permissions?"+new URLSearchParams({team}))
      .then(data=>{if(active)setSaved(data);})
      .catch(()=>{if(active)setMessage("팀 권한을 불러오지 못했어요.");});
    return ()=>{active=false;};
  },[team]);
  const demo=inDemo();
  return <section className="panel" aria-label="팀 서비스 허용 범위">
    <header className="panel-head"><h2>{officeInfo(team).label} · 앱 연동 권한</h2></header>
    <form className="panel-body stack" onSubmit={async e=>{
      e.preventDefault();
      if(!admin||!saved||busy||demo||!Object.keys(draft).length) return;
      setBusy(true);setMessage("");
      try {
        const result = await teamApi<{permissions:ServicePermissions}>("permissions",{id:team,permissions:draft});
        setSaved(result.permissions);
        setDraft({});setMessage("팀 권한을 저장했어요.");
      } catch(error) {
        setMessage(error instanceof Error?error.message:"팀 권한을 저장하지 못했어요.");
      } finally {setBusy(false);}
    }}>
      <p className="muted">사무실 설정과 직원별 앱 권한 중 더 제한적인 범위를 적용합니다. 앱은 실행 기기의 AI 계정에도 연결되어 있어야 합니다.</p>
      <p className="small muted">Claude와 Codex 행은 각 AI의 연결 앱 사용 범위입니다. 일반 텍스트 업무에는 별도의 AI 실행 권한이 적용됩니다. 현재 Bridge의 앱 자동 실행은 Codex에서 지원합니다.</p>
      <table className="yc-permission-table"><thead><tr><th scope="col">서비스</th><th scope="col">접근 범위</th></tr></thead><tbody>
      {(Object.keys(SERVICES) as (keyof typeof SERVICES)[]).map(key=>
        <tr key={key}><th scope="row">{SERVICES[key]}</th><td>
          <select aria-label={SERVICES[key]+" 접근 범위"} disabled={busy||!admin||!saved||demo}
            value={servicePermission({...saved,...draft},key)}
            onChange={e=>setDraft({...draft,[key]:e.target.value as Permission})}>
            {Object.entries(accessLevels).map(([value,text])=><option key={value} value={value}>{text}</option>)}
          </select>
        </td></tr>
      )}
      </tbody></table>
      {admin&&<div><button type="submit" className="btn-s primary" disabled={busy||!saved||demo||!Object.keys(draft).length}>서비스 범위 저장</button></div>}
      {message&&<span role="status">{message}</span>}
    </form>
  </section>;
}
