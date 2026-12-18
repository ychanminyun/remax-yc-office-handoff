"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { districtChanged } from "../app/street/use-building-layout";
import { refreshDirectory, teamApi, type OfficeId } from "./team-directory";
import { Panel } from "./ui";
import "./office-entry.css";

type Office = {
  id:OfficeId; displayName:string; names:string[]; peopleRevision:string;
  allowed:boolean; revision:string; hasPassword:boolean;
};
type Edit = { office:Office; person?:number; value:string };

function Pen(){
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Zm9 0h7"/>
  </svg>;
}

export function OfficeEntryPanel(){
  const [rows,setRows]=useState<Office[]>();
  const [edit,setEdit]=useState<Edit>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [offline,setOffline]=useState(false);
  const [notice,setNotice]=useState("");
  const seq=useRef(0);
  const load=useCallback(async()=>{
    const n=++seq.current;
    try{
      const data=await teamApi<Office[]>("office-entry");
      if(n===seq.current){setRows(data);setOffline(false);}
    }catch{if(n===seq.current)setOffline(true);}
  },[]);
  useEffect(()=>{
    const first=setTimeout(load,0);
    const timer=setInterval(()=>{if(!document.hidden)void load();},3000);
    window.addEventListener("focus",load);
    return ()=>{clearTimeout(first);clearInterval(timer);window.removeEventListener("focus",load);};
  },[load]);

  async function save(office:Office,change:Record<string,unknown>,message:string){
    if(busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      await teamApi("office-entry",{id:office.id,...change});
      setEdit(undefined);setNotice(message);
      if(change.action==="rename"){
        districtChanged();
        void refreshDirectory().catch(()=>{});
      }
    }catch(e){setError(e instanceof Error?e.message:"저장하지 못했습니다.");}
    finally{await load();setBusy(false);}
  }
  function people(office:Office,names:string[]){
    return save(office,{action:"people",names,revision:office.peopleRevision},"사용자 명단을 저장했습니다.");
  }
  function editor(data:Edit){
    const {office,person,value}=data;
    return <form className="oe-edit" onSubmit={event=>{
      event.preventDefault();
      if(!value.trim())return;
      if(person===undefined)void save(office,{action:"rename",name:value.trim(),previous:office.displayName},"사무실 이름을 저장했습니다.");
      else{
        const names=[...office.names];
        names[person]=value.trim();
        void people(office,names);
      }
    }}>
      <input autoFocus required aria-label={person===undefined?"사무실 이름":"사용자 이름"} maxLength={person===undefined?40:60}
        placeholder={person===undefined?"사무실 이름":"사용자 이름"} value={value} disabled={busy}
        onKeyDown={e=>{if(e.key==="Escape"&&!busy)setEdit(undefined);}}
        onChange={e=>setEdit({...data,value:e.target.value})}/>
      <button className="btn-s sm primary" disabled={busy||!value.trim()}>저장</button>
      <button type="button" className="btn-s sm" disabled={busy} onClick={()=>{setEdit(undefined);setError("");}}>취소</button>
    </form>;
  }
  const locked=busy||!!edit||offline;
  return <Panel title="사무실 접근 권한" className="oe-panel" action={<span className="small faint">{rows && rows.length+"개 사무실"}</span>}>
    {offline?<p role="alert">목록을 갱신하지 못했습니다. 다시 연결하는 중입니다.</p>:!rows&&<p>불러오는 중…</p>}
    <div className="oe-row oe-head"><span>사무실</span><span>인간 사용자</span><span>접근 권한</span></div>
    {rows?.map(office=>{
      const {id,displayName:name,names,allowed}=office;
      const current=edit?.office.id===id?edit:undefined;
      const changed=current && (current.person===undefined?current.office.displayName!==name:current.office.peopleRevision!==office.peopleRevision);
      const hq=id==="hq";
      return <section key={id} className="oe-row" aria-label={name}>
        <div>
          {changed&&<p role="alert">다른 화면에서 변경됐습니다. <button className="btn-s sm" onClick={()=>setEdit(undefined)}>다시 열기</button></p>}
          {!changed && current && current.person===undefined?editor(current):<div className="oe-line"><strong>{name}</strong>
            <button className="oe-icon" disabled={locked} aria-label={name+" 이름 수정"} onClick={()=>setEdit({office,value:name})}><Pen/></button></div>}
          {!office.hasPassword&&<small className="muted">비밀번호 미설정</small>}
        </div>
        <div className="oe-people">
          {names.map((person,index)=><div className="oe-line" key={index}>
            {!changed && current?.person===index?editor(current):<>
              <span>{person}</span>
              <button className="oe-icon" disabled={locked} aria-label={person+" 수정"} onClick={()=>setEdit({office,person:index,value:person})}><Pen/></button>
              <button className="oe-icon" disabled={locked} aria-label={person+" 삭제"} onClick={()=>{
                if(confirm(person+" 님을 명단에서 삭제할까요? 공유 비밀번호는 유지됩니다."))void people(office,names.filter((_,i)=>i!==index));
              }}>×</button>
            </>}
          </div>)}
          {!changed && current?.person===names.length?editor(current):<button className="oe-add" disabled={locked} aria-label={name+" 사용자 추가"}
            onClick={()=>setEdit({office,person:names.length,value:""})}>＋ 사용자 추가</button>}
        </div>
        <div className="oe-access">
          <button role="switch" aria-label={name+" 접근 권한"} aria-checked={allowed} disabled={hq||locked}
            onClick={()=>{
              if(allowed&&!confirm(name+"의 접근을 차단할까요? 접속 중인 모든 사용자가 로그아웃되며 다시 허용할 때까지 로그인할 수 없습니다."))return;
              void save(office,{action:"access",revision:office.revision,allowed:!allowed},name+(allowed?" 접근을 차단했습니다.":" 접근을 허용했습니다."));
            }}><i aria-hidden="true"/>{allowed?"허용":"비허용"}</button>
          {hq&&<small className="muted">항상 허용</small>}
        </div>
      </section>;
    })}
    {error?<p role="alert">{error}</p>:notice&&<p role="status">{notice}</p>}
    <p className="small muted">사용자 명단은 관리용입니다. 같은 사무실 비밀번호로 여러 사람이 로그인할 수 있습니다. 비허용 시 해당 사무실의 모든 세션이 종료됩니다.</p>
  </Panel>;
}
