"use client";
import {useEffect,useRef,useState} from "react";
import {pluginLink,requestedApps,type Service} from "./app-requests";
import "./app-request-dialog.css";

const labels = {
  ready:"연결됨", missing:"연결 필요", restricted:"사용 제한", unknown:"상태 확인 불가"
};
type State = keyof typeof labels;
type Row = {name:Service; state:State};
async function check(name:Service):Promise<Row>{
  try {
    const res=await fetch("http://127.0.0.1:37881/app-status?name="+encodeURIComponent(name),{
      cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(17000)
    });
    const state=res.ok?(await res.json()).state:null;
    if(typeof state==="string" && Object.hasOwn(labels,state)) return {name,state:state as State};
  } catch { /* Older or unavailable local Bridge. */ }
  return {name,state:"unknown"};
}

export function useAppRequests(){
  const dialog=useRef<HTMLDialogElement>(null);
  const revision=useRef(0);
  const [rows,setRows]=useState<Row[]>([]);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [sender,setSender]=useState("");
  const returning=useRef(false);
  async function inspect(names:Service[],who:string,manual=false){
    if(!names.length)return;
    const id=++revision.current;
    setBusy(true);
    setNotice("");
    setSender(who);
    const result=await Promise.all(names.map(check));
    if(id!==revision.current)return;
    setBusy(false);
    setRows(result);
    if(!manual && result.every(r=>r.state==="ready")){
      setNotice(names.join(", ")+" 연결됨 · 사무실 실행 권한은 별도입니다.");
      return;
    }
    if(dialog.current && !dialog.current.open)dialog.current.showModal();
  }
  useEffect(()=>{
    const focus=()=>{
      if(!returning.current || !dialog.current?.open)return;
      returning.current=false;
      void inspect(rows.map(r=>r.name),sender,true);
    };
    window.addEventListener("focus",focus);
    return ()=>window.removeEventListener("focus",focus);
  },[rows,sender]);
  function action(text:string,who:string){
    const names=requestedApps(text);
    if(names.length)return <button type="button" className="btn-s sm app-check" onClick={()=>inspect(names,who,true)}>{names.join(" · ")} 연결 확인</button>;
  }
  const view=<>
    {(busy||notice)&&<small role="status" className="app-check-note">{busy?"앱 연결 확인 중…":notice}</small>}
    <dialog className="yc-app-dialog" ref={dialog} aria-label="앱 연결 요청" onClose={()=>{returning.current=false;revision.current++;setBusy(false)}}>
      <small>{sender} · Codex</small>
      <h2>앱 연결 요청</h2>
      <p>이 Mac의 Codex에서 사용할 수 있는 앱을 확인합니다. 연결은 공식 플러그인 화면에서 직접 승인하세요.</p>
      <div aria-live="polite">
        {rows.map(({name,state})=><div className="yc-app-row" key={name}>
          <div><strong>{name}</strong><span data-state={state}>{labels[state]}</span></div>
          {state!=="ready"&&<a href={pluginLink(name)} target="_blank" rel="noopener noreferrer" onClick={()=>{returning.current=true}}>{state==="missing"?"연결하기":"플러그인 확인"} ↗</a>}
        </div>)}
        {rows.some(r=>r.state==="unknown")&&<p>YC Office Bridge 0.6.1 이상과 Codex 로그인을 확인한 뒤 다시 시도하세요.</p>}
        {busy&&<p>다시 확인 중…</p>}
      </div>
      <p>앱을 연결해도 사무실에서 파일을 수정하거나 메일을 보낼 수는 없습니다. 공유 폴더와 페이지 권한은 해당 서비스에서 확인하세요.</p>
      <footer><button type="button" disabled={busy} onClick={()=>inspect(rows.map(r=>r.name),sender,true)}>다시 확인</button><button type="button" onClick={()=>dialog.current?.close()}>닫기</button></footer>
    </dialog>
  </>;
  return {view,action,inspect};
}

export function connectionReply(names:Service[]){
  return names.join(", ")+" 연결 권한을 요청합니다. 연결 상태를 먼저 확인해 주세요. 업무는 실행하지 않았습니다.";
}
