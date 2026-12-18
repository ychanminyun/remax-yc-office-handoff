"use client";
import { directOrder } from "./direct-office";
import type { Room } from "./team-floor";
import { useEffect,useState } from "react";
import { inDemo } from "../demo-view";
import type {BridgeJob} from "./bridge-jobs";
import {managementApi} from "./use-office-management";
import {jobStatuses} from "./office-management";

type Staff={team:string;id:string;name:string;room:string;role:string;manual:string;lead?:boolean};
export function CodexQueue({team,rooms,employee,task,edit}:{team:string;rooms:Room[];employee?:Staff;task:string;edit:(value:string)=>void}){
 const [jobs,setJobs]=useState<BridgeJob[]>([]);
 const [notice,setNotice]=useState("");
 const [busy,setBusy]=useState(false);
 const [demo,setDemo]=useState(false);
 const api=<T,>(step:string,body:Record<string,unknown>={})=>managementApi<T>("office-jobs",{team},{action:"bridge",step,...body});
 const refresh=async()=>setJobs(await api<BridgeJob[]>("list"));
 function error(e:unknown){setNotice(e instanceof Error?e.message:"저장 실패 · 실행 창에서 결과를 복사하세요.")}
 useEffect(()=>{
   setDemo(inDemo());
   void managementApi<BridgeJob[]>("office-jobs",{team},{action:"bridge",step:"list"}).then(setJobs).catch(error);
 },[team]);
 async function mutate(step:string,fields:Record<string,unknown>){
   setBusy(true);
   try{await api(step,fields);await refresh();setNotice(step==="create"?"대기열에 등록했습니다. 실행 창에서 확인하세요.":"취소했습니다. 실행 중인 경우 Bridge에서도 중단하세요.")}
   catch(e){error(e)}finally{setBusy(false)}
 }
 async function launch(job:BridgeJob) {
   if (busy) return;
   setBusy(true);
   try {
     const [result]=await directOrder(team,job.prompt,[{id:job.agent,name:job.agentName}],rooms,undefined,{queued:job});
     setNotice(jobStatuses[result.status]+" · "+result.agentName);
   } catch (err) {
     error(err);
   } finally {
     await refresh().catch(error);
     setBusy(false);
   }
 }
 return <section className="yc-queue stack">
   <h3>업무 대기열 · 팀장 검토</h3>
   <small>{demo?"데모에서는 이 브라우저에만 기록합니다.":"등록한 업무와 결과는 사무실 기록에 공유됩니다."}</small>
   <div className="yc-actions">
     <button type="button" className="btn-s primary" disabled={busy||!employee||!task.trim()} onClick={()=>mutate("create",{agent:employee?.id,agentName:employee?.name,prompt:task})}>대기열에 등록</button>
     <button type="button" className="btn-s" onClick={()=>refresh().catch(error)}>기록 새로고침</button>
     <label className="btn-s">텍스트 첨부<input hidden type="file" accept=".txt,.md,.srt,.vtt,.csv" onChange={async e=>{
       const f=e.target.files?.[0];e.target.value="";if(!f)return;
       if(f.size>48000||!/[.](txt|md|srt|vtt|csv)$/i.test(f.name)){setNotice("48KB 이하 텍스트 파일만 선택하세요.");return}
       try{const next=task+"\n"+await f.text();if(next.length>12000||next.includes("\0"))throw Error("지시문과 첨부 내용을 합쳐 12,000자 이내여야 합니다.");edit(next.trim());setNotice("지시문에 내용을 추가했습니다. 등록 전 개인정보를 확인하세요.")}catch(err){error(err)}
     }}/></label>
   </div>
   {notice&&<div role="status">{notice}</div>}
   {jobs.map(j=><article key={j.id} className="yc-account">
    <div><strong>{j.agentName}</strong><span data-ok={j.status==="completed"}>{jobStatuses[j.status]}</span></div>
    <details><summary>{j.prompt.slice(0,65)}</summary><pre>{j.prompt}</pre></details>
    {j.result&&<pre>{j.result}</pre>}
    {j.review&&<p><b>{j.lead} · 검토</b> {j.review}</p>}
    {j.issue&&<small>{j.issue}</small>}
    {["running","team_review"].includes(j.status)&&<small>실행 창을 닫았다면 업무 취소 후 지시문을 다시 등록하세요. 저장된 초안은 유지됩니다.</small>}
    <div className="yc-actions">
      {j.status==="queued"&&<button type="button" className="btn-s primary" disabled={busy} onClick={()=>void launch(j)}>업무 시작</button>}
      {j.result&&<a download="YC-Office.txt" href={"data:text/plain;charset=utf-8,"+encodeURIComponent([j.prompt,j.result,j.review].filter(Boolean).join("\n\n"))}>결과 저장</a>}
      {["needs_input","canceled"].includes(j.status)&&<button className="btn-s" type="button" onClick={()=>edit(j.prompt)}>지시문 불러오기</button>}
      {!["completed","canceled","human_approved","awaiting_approval"].includes(j.status)&&<button type="button" className="btn-s" disabled={busy} onClick={()=>{if(confirm("이 업무를 취소할까요?"))void mutate("cancel",{id:j.id,version:j.version})}}>업무 취소</button>}
    </div>
   </article>)}
 </section>
}
