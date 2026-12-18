"use client";
import {useEffect,useState} from "react";
import {accessOptions,type AccessKey,type Access} from "./agent-access";
import {managementApi} from "./use-office-management";
import "./access-panel.css";

export function AccessPanel({team,agent,name}:{team:string;agent:string;name:string}){
 return <Editor key={JSON.stringify([team,agent])} team={team} agent={agent} name={name}/>;
}
function Editor({team,agent,name}:{team:string;agent:string;name:string}){
 const [record,set]=useState<Access>();
 const [draft,edit]=useState<AccessKey[]>([]);
 const [busy,lock]=useState(false);
 const [status,tell]=useState("");
 const [retry,refresh]=useState(0);
 const changed=!!record&&(draft.length!==record.grants.length||draft.some(k=>!record.grants.includes(k)));
 useEffect(()=>{
   let active=true;
   const read=()=>managementApi<Access>("office-access",{team,agent}).then(r=>{
     if(active){set(r);edit(r.grants);tell("")}
   }).catch(()=>{if(active)tell("권한을 불러오지 못했습니다.")});
   void read();
   return ()=>{active=false};
 },[team,agent,retry]);
 async function save(){
   if(!record||busy)return;
   lock(true);
   try{
     const r=await managementApi<Access>("office-access",{team,agent},{grants:draft,version:record.version});
     set(r);edit(r.grants);tell(name+" 권한을 저장했습니다.");
   }catch(err){tell(err instanceof Error?err.message:"저장하지 못했습니다.")}
   finally{lock(false)}
 }
 function row(k:keyof typeof accessOptions){
   const [title,mode,hint]=accessOptions[k];
   return <label key={k}><input type="checkbox" checked={draft.includes(k)} disabled={!record||busy} onChange={e=>{
    edit(e.target.checked?[...draft,k]:draft.filter(x=>x!==k));tell("");
   }}/><span><strong>{title}</strong><small>{hint}</small></span><b>{draft.includes(k)?mode:"차단"}</b></label>
 }
 return <section className="yc-access" aria-label="직원 실행 권한">
  <h3>{name} · 실행 권한</h3>
  <p>직원 프로필과 연결 센터에 함께 저장됩니다. 다음 업무부터 적용됩니다.</p>
  <label><span><strong>공개 웹 · 유튜브 검색</strong><small>{accessOptions.web[2]} 지시문에 ‘웹 검색’을 적으면 검색을 요청합니다.</small></span>
  <select aria-label="공개 웹 검색 권한" disabled={!record||busy} style={{marginLeft:"auto",width:"auto",padding:8}} value={draft.includes("web")?"web":draft.includes("denyWeb")?"denyWeb":"ask"} onChange={e=>{
    const next:AccessKey[]=draft.filter(k=>k!=="web"&&k!=="denyWeb");
    if(e.target.value!=="ask")next.push(e.target.value as AccessKey);
    edit(next);tell("");
  }}><option value="ask">매번 승인</option><option value="web">허용</option><option value="denyWeb">차단</option></select></label>
  <details><summary>외부 도구 및 승인 설정 · 미연동</summary>
   <p>아래 항목은 정책만 저장합니다. 도구 연결과 실행 기능이 준비될 때까지 사용할 수 없습니다. 승인 항목은 자동으로 실행되지 않습니다.</p>
   {(Object.keys(accessOptions) as (keyof typeof accessOptions)[]).slice(1).map(row)}
  </details>
  <div><button className="btn-s primary" type="button" disabled={!changed||busy} onClick={save}>{busy?"저장 중…":"권한 저장"}</button>
  <button type="button" className="btn-s" disabled={busy} onClick={()=>{set(undefined);edit([]);tell("");refresh(retry+1)}}>다시 불러오기</button>
  <small role="status">{status||(!record?"불러오는 중…":changed?"저장 전 변경 사항":"")}</small></div>
 </section>
}
