"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { sharePreview } from "../share-preview";
import { inDemo } from "../demo-view";
import { syncOfficeNames } from "./team-directory";

// The server revokes sessions synchronously. This also closes already-rendered pages.
export function OfficeSessionWatch() {
  const path=usePathname();
  useEffect(()=>{
    if (!path || path==="/" || path==="/login" || sharePreview || inDemo()) return;
    let stopped=false, pending=false;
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
  return null;
}
