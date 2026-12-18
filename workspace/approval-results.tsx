"use client";
import {useEffect,useState,useCallback} from "react";
import {managementApi} from "./use-office-management";
import { ForwardApprovalButton } from "./approval-request-ui";
import type {BridgeJob} from "./bridge-jobs";

export function useResultInbox(team:string, requestTeam: "yt" | "kr" | null = null){
 const [items,set]=useState<BridgeJob[]>([]);
 const [error,notice]=useState("");
 const [busy,lock]=useState(false);
 const refresh=useCallback(async()=>{
   const list=await managementApi<BridgeJob[]>("office-jobs",{team},{action:"bridge",step:"list"});
   return list.filter(j=>j.result&&j.review&&["awaiting_approval","needs_input","human_approved","canceled"].includes(j.status));
 },[team]);
 useEffect(()=>{
   let serial=0;
   const read=()=>{const id=++serial;refresh().then(rows=>{if(id===serial){set(rows);notice("")}}).catch(()=>{if(id===serial)notice("결재 내역을 불러오지 못했습니다.")})};
   set([]);read();
   window.addEventListener("yc-office-updated:office-jobs",read);
   window.addEventListener("focus",read);
   return ()=>{serial++;window.removeEventListener("yc-office-updated:office-jobs",read);window.removeEventListener("focus",read)};
 },[refresh]);
 async function decide(j:BridgeJob,step:"approve"|"reject"){
   if(busy)return;
   lock(true);
   try{
    const decided=await managementApi<BridgeJob>("office-jobs",{team},{action:"bridge",step,id:j.id,version:j.version});
    set(rows=>rows.map(row=>row.id===decided.id ? decided : row));
    window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
   }catch(e){notice(e instanceof Error?e.message:"결재에 실패했습니다.")}
   finally{lock(false)}
 }
 const pending=items.filter(j=>j.status==="awaiting_approval"||j.status==="needs_input");
 const history=items.filter(j=>!pending.includes(j));
 function card(j:BridgeJob){
   const active=pending.includes(j);
   return <details className="pc-row yc-result" key={j.id} style={{display:"block",overflowWrap:"anywhere"}}>
     <summary style={{cursor:"pointer"}}><b>{j.agentName} · {j.status==="needs_input"?"팀장 보완 요청":j.status==="awaiting_approval"?"결재 대기":j.status==="human_approved"?"승인 완료":"반려·취소"}</b> {j.prompt.slice(0,55)}</summary>
     <p>{j.prompt}</p><p style={{whiteSpace:"pre-wrap",userSelect:"text"}}>{j.result}</p>
     <p><b>{j.lead} · 검토 의견</b> {j.review}</p>
     {active&&<><small>결과물만 승인합니다. 외부 게시나 발송은 실행하지 않습니다.</small>
     <div style={{display:"flex",gap:8,marginTop:8}}>
      <button className="btn-s primary" disabled={busy} onClick={()=>decide(j,"approve")}>결과 승인</button>
      <button className="btn-s" disabled={busy} onClick={()=>decide(j,"reject")}>반려</button>
      {requestTeam && j.status === "awaiting_approval" && <ForwardApprovalButton key={j.version}
        team={requestTeam} source={{kind:"job",id:j.id,version:j.version}}/>}
     </div></>}
   </details>
 }
 return {items,error,card,count:pending.length,view:<>{error&&<p role="alert">{error}</p>}{pending.map(card)}
  {history.length>0&&<details><summary>처리한 결과 {history.length}건</summary>{history.map(card)}</details>}</>};
}
