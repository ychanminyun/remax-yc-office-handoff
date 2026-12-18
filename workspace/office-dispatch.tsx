"use client";
import {useState} from "react";
import {useManagementData} from "./use-office-management";
import type {Policy} from "./execution-policy";
import {directOrder} from "./direct-office";
import type {Room} from "./team-floor";
import {jobStatuses,type OfficeJob} from "./office-management";

export function OfficeDispatch({team,rooms,jobs,agent}:{team:string;rooms:Room[];jobs:OfficeJob[];agent?:string}){
 const {data: access}=useManagementData<{effective:Policy}>("execution-policy",{team,scope:"effective"});
 const [files,setFiles]=useState<File[]>([]);
 const [fileIndex,setFileIndex]=useState("");
 const [chosen,choose]=useState<string[]>(agent?[agent]:[]);
 const [draft,edit]=useState("");
 const [busy,setBusy]=useState(false);
 const [notice,tell]=useState("");
 const [saved,save]=useState<OfficeJob[]>([]);
 const roster=rooms.filter(r=>!r.hidden&&r.kind==="desks").flatMap(r=>r.agents.map(a=>({...a,dept:r.name})));
 const targets=roster.filter(a=>chosen.includes(a.id));
 const items=[...jobs,...saved.filter(x=>!jobs.some(j=>j.id===x.id))].filter(j=>j.bridge&&(!agent||j.agent===agent)).slice(0,6);
 return <div className="yc-dispatch">
  <form onSubmit={async e=>{
    e.preventDefault();
    if(busy||!targets.length||!draft.trim())return;
    setBusy(true);tell("이 컴퓨터의 Bridge로 실행 중…");
    try{
      const results=await directOrder(team,draft,targets,rooms,fileIndex!==""?files[Number(fileIndex)]:undefined);
      save(results);
      tell(results.map(j=>j.agentName+" · "+jobStatuses[j.status]).join(" / "));edit("");setFileIndex("");
    }catch(err){tell(err instanceof Error?err.message:"실행할 수 없습니다.")}
    finally{setBusy(false)}
  }}>
  {!agent&&<details><summary>담당 직원 선택 · {targets.length}명 {targets.map(a=>a.name).join(", ")}</summary>
   <div className="yc-people">{roster.map(a=><label key={a.id}><input type="checkbox" disabled={busy} checked={chosen.includes(a.id)} onChange={e=>choose(e.target.checked?[...chosen,a.id]:chosen.filter(id=>id!==a.id))}/>{a.name} <small>{a.dept}</small></label>)}</div></details>}
  {access?.effective.files && <div className="row">
    <label>참고 폴더 선택 <input type="file" {...{webkitdirectory:""}} disabled={busy} onChange={e=>{
      setFiles(Array.from(e.target.files ?? []).filter(f=>f.size<=16000&&/\.(txt|md|csv|json|log)$/i.test(f.name)).slice(0,500));
      setFileIndex("");
    }}/></label>
    {files.length>0 && <label>첨부할 텍스트 파일 <select disabled={busy} value={fileIndex} onChange={e=>setFileIndex(e.target.value)}>
      <option value="">첨부 안 함</option>
      {files.map((file,index)=><option key={file.webkitRelativePath||file.name} value={String(index)}>{file.webkitRelativePath||file.name}</option>)}
    </select></label>}
  </div>}
  <div className="yc-line"><textarea disabled={busy} aria-label="업무 지시" maxLength={12000} rows={2} placeholder="선택한 직원에게 맡길 업무를 입력하세요." value={draft} onChange={e=>edit(e.target.value)}/>
  <button className="btn-s primary" type="submit" disabled={!targets.length||!draft.trim()||busy}>{busy?"실행 중…":"업무 지시"}</button></div>
  {notice&&<p role="status">{notice}</p>}
  </form>
  {items.map(j=><details className="yc-receipt" key={j.id}>
   <summary><b>{j.agentName} · {jobStatuses[j.status]}</b> {j.prompt.slice(0,58)}</summary>
   <pre>{j.result||j.prompt}</pre>{j.review&&<p>{j.lead} · {j.review}</p>}{j.issue&&<p>{j.issue}</p>}
  </details>)}
 </div>
}
