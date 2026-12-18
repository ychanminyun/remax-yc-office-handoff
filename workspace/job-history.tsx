"use client";

import { useState, type ReactNode } from "react";
import { easternDateTime } from "./attendance";
import { jobStatuses, officeTimestamp, type JobStatus, type OfficeJob } from "./office-management";
import { managementApi, useManagementData } from "./use-office-management";
import { officeInfo, useDirectory, type OfficeId } from "./team-directory";
import "./office-management.css";

export function JobHistory({ team, admin=false, agent, overview=false, teamWork=false, children }: {
  team?:OfficeId;admin?:boolean;agent?:string;overview?:boolean;teamWork?:boolean;children?:ReactNode;
}) {
  const teams=useDirectory();
  const today=easternDateTime(Date.now()).slice(0,10);
  const [mode,setMode]=useState<"active"|"day"|"month">(overview?"active":"day");
  const [day,setDay]=useState(today);
  const [month,setMonth]=useState(today.slice(0,7));
  const [scope,setScope]=useState(team ?? "all");
  const [page,setPage]=useState(0);
  const [pending,setPending]=useState("");
  const [notice,setNotice]=useState("");
  const period=mode==="day"?day:month;
  const {data,error}=useManagementData<{items:OfficeJob[];more:boolean;modelReady?:boolean}>("office-jobs",{
    team:scope,...(mode==="active"?{active:"1"}:{period}),offset:String(page*100),...(agent?{agent}:{}),
    ...(teamWork?{board:"1"}:{}),
  });
  async function change(item:OfficeJob,status:JobStatus){
    if(pending) return;
    if(status==="canceled" && !window.confirm("이 업무를 취소할까요?")) return;
    setPending(item.id);setNotice("");
    try{
      await managementApi("office-jobs",{team:item.team},{action:"status",id:item.id,version:item.version,status});
      window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
    }catch(error){setNotice(error instanceof Error?error.message:"상태를 저장하지 못했어요.");}
    finally{setPending("");}
  }
  const title = teamWork ? "활동 기록" : "에이전트 지시 기록";
  return <section id={teamWork ? "activity" : undefined} className="panel om-job-history" aria-label={title}>
    <header className="panel-head"><h2>{title}</h2></header>
    <div className="panel-body stack">
      <div className="om-controls">
        <div className="row" role="group" aria-label="조회 단위">
          {overview&&<button type="button" className="btn-s" aria-pressed={mode==="active"} onClick={()=>{setMode("active");setPage(0);}}>대기·진행 중</button>}
          <button type="button" className="btn-s" aria-pressed={mode==="day"} onClick={()=>{setMode("day");setPage(0);}}>일별</button>
          <button type="button" className="btn-s" aria-pressed={mode==="month"} onClick={()=>{setMode("month");setPage(0);}}>월별</button>
        </div>
        {mode==="day"?<label>조회일 <input aria-label="조회일" type="date" value={day} onChange={e=>{if(e.target.value){setDay(e.target.value);setPage(0);}}}/></label>
          :mode==="month"&&<label>조회 월 <input aria-label="조회 월" type="month" value={month} onChange={e=>{if(e.target.value){setMonth(e.target.value);setPage(0);}}}/></label>}
        {admin&&<label>사무실 <select aria-label="기록 사무실" value={scope} onChange={e=>{setScope(e.target.value as OfficeId|"all");setPage(0);}}>
          <option value="all">전체 사무실</option><option value="hq">{officeInfo("hq").label}</option>
          {teams.map(t=><option key={t.id} value={t.id}>{officeInfo(t.id).label}</option>)}
        </select></label>}
        <span className="muted">토론토 동부 시간{mode!=="active"&&" · 지시일 기준"}</span>
      </div>
      {(error||notice)&&<p role="alert">{error||notice}</p>}
      {!data&&!error&&<p role="status">기록을 불러오는 중…</p>}
      {data&&!data.items.length&&<p className="muted">{mode==="active"?"대기 중이거나 진행 중인 업무가 없어요.":"이 기간에 기록된 지시가 없어요."}</p>}
      {data?.modelReady === false && data.items.some(item => !item.bridge && item.automated && ["queued","running","team_review"].includes(item.status))
        && <p className="banner warn">모델이 연결되면 대기 중인 업무를 자동 실행하고 팀장이 검토해요.</p>}
      {data?.items.map(item=><article key={item.id} className="om-entry">
        <div className="between om-wrap">
          <h3>{item.agentName} <small className="muted">· {officeInfo(item.team as OfficeId).label}</small></h3>
          <span className={`badge tone-${item.status==="completed"||item.status==="human_approved"?"ok":item.status==="canceled"?"bad":item.status==="running"||item.status==="team_review"?"work":item.status==="needs_input"||item.status==="awaiting_approval"?"warn":"neutral"}`}>{jobStatuses[item.status]}</span>
        </div>
        <dl className="om-times">
          <div><dt>지시한 사용자</dt><dd>{item.actor}</dd></div>
          <div><dt>지시 시각</dt><dd><time dateTime={new Date(item.assignedAt).toISOString()}>{officeTimestamp.format(item.assignedAt)}</time></dd></div>
          {teamWork && item.startedAt != null && <div><dt>시작 시각</dt><dd>
            <time dateTime={new Date(item.startedAt).toISOString()}>{officeTimestamp.format(item.startedAt)}</time>
          </dd></div>}
          <div><dt>{item.status==="canceled"?"취소 시각":"완료 시각"}</dt><dd>{item.closedAt
            ?<time dateTime={new Date(item.closedAt).toISOString()}>{officeTimestamp.format(item.closedAt)}</time>:"—"}</dd></div>
        </dl>
        <b>프롬프트 원문</b><pre>{item.prompt}</pre>
        {item.assignment && item.assignment!==item.prompt && <><b>에이전트 배정 내용</b><pre>{item.assignment}</pre></>}
        {item.result && <><b>에이전트 결과</b><pre>{item.result}</pre></>}
        {item.review && <><b>팀장 검토 · {item.lead}</b><pre>{item.review}</pre></>}
        {item.issue && <p className="muted">{item.issue}</p>}
        {!overview && !item.bridge && !item.automated && (item.status === "queued" || item.status === "running") && <div className="row">
          <label>상태 변경 <select aria-label={item.agentName+" 상태 변경"} value={item.status} disabled={!!pending}
            onChange={e=>void change(item,e.target.value as JobStatus)}>
            {Object.entries(jobStatuses).filter(([value]) => ["queued","running","completed","canceled"].includes(value)).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select></label>
        </div>}
        {!overview && (!!item.automated||!!item.bridge) && ["queued","running","team_review","needs_input"].includes(item.status)
          && <div><button type="button" className="btn-s" disabled={!!pending} onClick={() => void change(item,"canceled")}>업무 취소</button></div>}
      </article>)}
      {(page>0||data?.more)&&<div className="row">
        <button type="button" className="btn-s" disabled={page===0} onClick={()=>setPage(page-1)}>이전 기록</button>
        <button type="button" className="btn-s" disabled={!data?.more} onClick={()=>setPage(page+1)}>다음 기록</button>
      </div>}
      {children}
    </div>
  </section>;
}
