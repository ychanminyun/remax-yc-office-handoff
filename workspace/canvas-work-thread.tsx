"use client";

import {useState} from "react";
import {directOrder} from "./direct-office";
import {useFloorRooms} from "./team-office";
import {contentOfficeNames} from "./team-directory";
import type {Side} from "./canvas-types";
import {peer,type Change,type Work,type WorkMessage} from "./canvas-work";

const labels = {note:"의견", revision:"수정 요청", report:"AI 보고", accept:"검토 승인", reject:"검토 반려"};

export function CanvasWorkThread({work,team,admin,busy,apply}:{
  work:Work;team:Side;admin:boolean;busy:boolean;apply:(change:Change)=>Promise<boolean>;
}) {
  const [rooms]=useFloorRooms(team);
  const [text,setText]=useState("");
  const [kind,setKind]=useState<Exclude<WorkMessage["kind"],"report">>(()=>
    work.deskShare && !admin && team!==work.owner ? "revision" : "note");
  const [report,setReport]=useState("");
  const [running,setRunning]=useState(false);
  const [error,setError]=useState("");
  const assigned = work.owner!==team ? work.assignee : undefined;
  const source=work.sources?.[team];
  const agent=assigned ?? (source ? {id:source.agent,name:source.agentName} : undefined);
  const messages=work.messages ?? [];
  const lastReport=messages.findLastIndex(message=>message.kind==="report");
  const latestDecision=messages.slice(lastReport+1).findLast(message=>message.kind==="accept"||message.kind==="reject");
  const canRun=!admin && agent && (!work.request || work.decision==="approved");
  async function post(kind:WorkMessage["kind"],message:string,reportJob?:string) {
    return apply({action:"message",id:work.id,revision:work.revision,kind,message,reportJob});
  }
  async function run() {
    if (!canRun || !agent || !text.trim() || running) return;
    setRunning(true);setError("");
    try {
      const context = JSON.stringify({
        work:work.title, scope:work[team].text, collaborator:work[peer(team)].text, agreement:work.rule,
        sources:Object.values(work.sources ?? {}).map(job=>({title:job.title,brief:job.prompt.slice(0,800),result:job.result.slice(0,1000)})),
        comments:messages.slice(-5).map(item=>({kind:item.kind,text:item.text.slice(0,450)})),
      });
      const [job]=await directOrder(team,
        text.trim().slice(0,3000)+"\n\n공동 작업 참고 자료입니다. 텍스트 결과만 작성하세요.\n"+context.slice(0,8500),
        [agent],rooms,undefined,{draftOnly:true});
      if (!job?.result) throw Error("업무 결과를 확인할 수 없어요.");
      setReport(job.id);setText("");
    } catch (err) {
      setError(err instanceof Error?err.message:"AI 업무를 실행하지 못했어요.");
    } finally {setRunning(false);}
  }
  return <details className="stack" open={work.deskShare || undefined}>
    <summary>작업별 대화 및 결과 검토 · {messages.length}건</summary>
    {work.deskShare && !canRun && <p className="muted">
      수정 요청은 {contentOfficeNames[work.owner]}에서 확인하고 담당 에이전트에게 전달할 수 있어요.
    </p>}
    {lastReport>=0 && <p className="muted">최근 보고 · {latestDecision ? labels[latestDecision.kind] : "검토 대기"}</p>}
    {messages.map(item=><article key={item.id} className="run-card">
      <b>{labels[item.kind]} · {item.by}</b>
      <p className="prewrap">{item.text}</p>
      {work.deskShare && canRun && item.kind==="revision" && <button type="button" className="btn-s sm"
        onClick={()=>setText(item.text.slice(0,3000))}>이 요청으로 업무 지시 작성</button>}
    </article>)}
    <form className="stack" onSubmit={async event=>{
      event.preventDefault();
      if (!busy && text.trim() && await post(kind,text.trim())) setText("");
    }}>
      <label className="field">메시지 유형
        <select value={kind} onChange={event=>setKind(event.target.value as typeof kind)}>
          <option value="note">의견</option><option value="revision">수정 요청</option>
          {lastReport>=0 && <><option value="accept">최근 보고 승인</option><option value="reject">최근 보고 반려</option></>}
        </select>
      </label>
      <label className="field">이 작업에 전달할 내용
        <textarea rows={3} maxLength={3000} value={text} onChange={event=>setText(event.target.value)}/>
      </label>
      <div className="row">
        <button className="btn-s" disabled={busy||!text.trim()}>공동 작업에 보내기</button>
        {canRun && <button type="button" className="btn-s primary" disabled={busy||running||!text.trim()} onClick={()=>void run()}>
          {running?"Codex 실행 중…":agent?.name+"에게 Codex 업무 요청"}
        </button>}
        {report && <button type="button" className="btn-s" disabled={busy} onClick={async ()=>{
          if(await post("report","",report)) setReport("");
        }}>AI 보고 공유</button>}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
