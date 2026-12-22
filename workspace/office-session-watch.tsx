"use client";

import { syncLocal, takeLocalSyncNotice } from "./local-settings";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { sharePreview } from "../share-preview";
import { inDemo } from "../demo-view";
import { syncOfficeNames } from "./team-directory";

// The server revokes sessions synchronously. This also closes already-rendered pages.
export function OfficeSessionWatch() {
  const [notice,setNotice]=useState("");
  const path=usePathname();
  useEffect(()=>{
    if (!path || path==="/" && !location.search.includes("add") || path==="/login" || sharePreview || inDemo()) return;
    let stopped=false, pending=false;
    let synced=false, next=0;
    setNotice("");
    const check=async()=>{
      if(stopped || pending)return;
      pending=true;
      try{
        const res=await fetch("/api/teams/office-status",{cache:"no-store",signal:AbortSignal.timeout(6000)});
        if(stopped)return;
        if(res.status===401){
          stopped=true;
          location.replace("/login?expired=1");
        }else if(res.ok){
          const status=await res.json();
          if(!stopped)syncOfficeNames(status.offices);
          if(!stopped && !synced && Date.now()>=next){
            const ids:string[]=status.office==="hq"?status.offices.map((o:{id:string})=>o.id):[status.office];
            try{
              await Promise.all(ids.map(syncLocal));
              synced=true;
              if(!stopped)setNotice(takeLocalSyncNotice(ids)?"기기 설정 중 일치하지 않는 항목을 따로 보관했어요. 관리자 설정 백업에서 확인하세요.":"");
            }catch{
              next=Date.now()+30000;
              if(!stopped)setNotice("기기 설정을 동기화하지 못했어요. 잠시 후 다시 시도합니다.");
            }
          }
        }
      }catch{ /* A network outage alone is not a logout. */ }
      finally{pending=false;}
    };
    void check();
    const timer=setInterval(check,2500);
    window.addEventListener("pageshow",check);
    window.addEventListener("focus",check);
    document.addEventListener("visibilitychange",check);
    return ()=>{
      stopped=true;
      clearInterval(timer);
      window.removeEventListener("pageshow",check);
      window.removeEventListener("focus",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[path]);
  return notice ? <aside role="status" style={{position:"fixed",bottom:20,left:16,zIndex:10000,maxWidth:"min(420px,85vw)",padding:14,borderRadius:12,background:"#172334",color:"white",fontSize:14}}>
    {notice} <button type="button" onClick={()=>setNotice("")}>닫기</button>
  </aside> : null;
}
