"use client";

import {useCallback,useEffect,useState,type FormEvent} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {assetKinds,assetLimitLabel,assetMaxBytes,assetPageSize,type AssetVisibility,type SharedAsset} from "./shared-assets";
import {officeTimestamp} from "./office-management";
import {officeId,officeInfo,useDirectory} from "./team-directory";
import {PageHead,Panel} from "./ui";
import "./shared-assets.css";

const endpoint="/api/teams/shared-assets";
const trashEvent="yc-office-trash-change";
const imageTypes = new Set(["image/jpeg","image/png","image/webp","image/gif"]);
type AssetView = "list" | "icons";

function AssetThumbnail({asset,previewUrl}:{asset:SharedAsset;previewUrl?:string}) {
  const [failed,setFailed] = useState(false);
  return previewUrl && !failed
    ? <a className="shared-asset-thumbnail" href={previewUrl} target="_blank" rel="noreferrer" aria-label={asset.title+" 이미지 보기"}>
        {/* Direct authenticated request preserves the asset's access checks. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={previewUrl} alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>
      </a>
    : <div className="shared-asset-thumbnail shared-asset-placeholder" aria-hidden="true">
        <span>{asset.filename?.split(".").at(-1)?.slice(0,6).toUpperCase() || "LINK"}</span>
      </div>;
}
type AssetList={items:SharedAsset[];more:boolean;uploadsAvailable:boolean};
async function request(visibility:AssetVisibility,query:Record<string,string>={},body?:FormData):Promise<AssetList> {
  const response=await fetch(endpoint+"?"+new URLSearchParams({visibility,...query}),{cache:"no-store",...(body?{method:"POST",body}:{})});
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw Error(result?.error??"자료실에 연결하지 못했어요.");
  return result;
}

export function SharedAssetsPanel({visibility="shared"}:{visibility?:AssetVisibility}){
  useDirectory();
  const params=useSearchParams();
  const restricted=visibility==="admin";
  const trash=params.get("assetTrash")===visibility;
  const previous = new URLSearchParams(params);
  previous.delete("assetTrash");
  const trashParams = new URLSearchParams(previous);
  trashParams.set("assetTrash",visibility);
  const label=restricted?"관리자 전용 자료":"공용 자료";
  return <AssetCollection key={visibility+"-"+Number(trash)} visibility={visibility} trash={trash}
    title={restricted ? label : "자료실"} label={label} trashHref={"?"+trashParams} backHref={"?"+previous}/>;
}

function AssetCollection({visibility,trash,title,label,trashHref,backHref}:{
  visibility:AssetVisibility;trash:boolean;title:string;label:string;trashHref:string;backHref:string;
}){
  const [page,setPage]=useState(0);
  const [view,setView]=useState<AssetView>("list");
  const viewKey="yc-asset-view:"+visibility;
  useEffect(()=>{
    try { if (window.localStorage.getItem(viewKey)==="icons") setView("icons"); }
    catch { /* The view switch still works when storage is unavailable. */ }
  },[viewKey]);
  function chooseView(next:AssetView) {
    setView(next);
    try { window.localStorage.setItem(viewKey,next); } catch { /* Session-only preference. */ }
  }
  const [result,setResult]=useState<AssetList>();
  const [active,setActive]=useState<SharedAsset|"new">();
  const [confirm,setConfirm]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const refresh=useCallback(async(signal?:AbortSignal)=>{
    try {
      const next=await request(visibility,{trash:String(Number(trash)),offset:String(page*assetPageSize)});
      if(signal?.aborted)return;
      setResult(next);
      if(page>0&&!next.items.length)setPage(page-1);
    } catch(err) {
      if(!signal?.aborted)setError(err instanceof Error?err.message:"목록을 불러오지 못했어요.");
    }
  },[trash,page,visibility]);
  useEffect(()=>{
    const controller=new AbortController();
    const read=()=>void refresh(controller.signal);
    read();
    const timer=window.setInterval(read,6000);
    window.addEventListener("focus",read);
    return ()=>{controller.abort();window.clearInterval(timer);window.removeEventListener("focus",read);};
  },[refresh]);
  async function mutate(form:FormData,message:string){
    if(busy)return;
    setBusy(true);setError("");setNotice("");
    try {
      await request(visibility,{},form);
      setActive(undefined);setConfirm("");setNotice(message);
      window.dispatchEvent(new Event(trashEvent));await refresh();
    } catch(err) {setError(err instanceof Error?err.message:"저장하지 못했어요.");}
    finally {setBusy(false);}
  }
  function change(asset:SharedAsset,action:"remove"|"restore"){
    const body=new FormData();
    body.set("action",action);body.set("id",asset.id);body.set("version",String(asset.version));
    return mutate(body,action==="remove"?"휴지통으로 옮겼어요.":"자료를 복구했어요.");
  }
  function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const body=new FormData(event.currentTarget);
    const upload=body.get("file");
    if(upload instanceof File && upload.size>assetMaxBytes){setError("파일은 "+assetLimitLabel+"까지 올릴 수 있어요.");return;}
    body.set("action",active==="new"?"create":"edit");
    if(active&&active!=="new"){body.set("id",active.id);body.set("version",String(active.version));}
    return mutate(body,active==="new"?label+"를 등록했어요.":"자료를 수정했어요.");
  }
  const edit=active!=="new"?active:undefined;
  return <div className="page stack">
    <PageHead title={trash ? label+" 휴지통" : title}>
      {trash ? <Link className="btn-s" href={backHref} replace>뒤로가기</Link> : <>
        <Link className="btn-s shared-asset-trash-button" href={trashHref} aria-label={label+" 휴지통"} title={label+" 휴지통"}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>
          </svg>
        </Link>
        <button className="btn-s primary" onClick={()=>{setActive("new");setError("");}} disabled={busy||active==="new"}>＋ 자료 등록</button>
      </>}
    </PageHead>
    {!trash && <p className="muted">{visibility==="admin" ? "관리자 계정에서만 열람할 수 있어요." : "로그인한 사무실 구성원 모두 이용할 수 있어요."} 파일 형식 제한 없이 {assetLimitLabel}까지 올리거나 Google Drive·Dropbox 원본 링크를 등록할 수 있어요.</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert" className="err-text">{error}</p>}
    {active&&<Panel title={edit?"자료 수정":label+" 등록"}>
      <form key={edit?.id??"new"} className="stack" onSubmit={save}>
        <div className="shared-assets-fields">
          <label className="field">이름<input name="title" required maxLength={160} defaultValue={edit?.title}/></label>
          <label className="field">유형<select name="kind" defaultValue={edit?.kind??"doc"}>
            {Object.entries(assetKinds).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select></label>
        </div>
        <label className="field">{edit?.filename?"파일 교체":"파일 첨부"} · 최대 {assetLimitLabel}<input type="file" name="file" disabled={result?.uploadsAvailable===false}/></label>
        {result?.uploadsAvailable===false&&<p className="muted">파일 저장소 연결이 필요해요. 원본 링크는 지금 등록할 수 있어요.</p>}
        {edit?.filename&&<p className="muted">현재 파일 {edit.filename} · 새 파일을 선택하지 않으면 유지됩니다.</p>}
        <label className="field">원본 링크<input type="url" name="url" placeholder="https:// · Google Drive, Dropbox 등" maxLength={2400} defaultValue={edit?.url}/></label>
        <label className="field">사용 범위 및 메모<textarea name="note" rows={3} maxLength={2000} defaultValue={edit?.note}/></label>
        <div className="row">
          <button className="btn-s primary" disabled={busy}>{busy?"저장 중…":"저장"}</button>
          <button type="button" className="btn-s" disabled={busy} onClick={()=>{setActive(undefined);setError("");}}>취소</button>
        </div>
      </form>
    </Panel>}
    <Panel title={trash?"삭제된 자료":label+" 목록"}>
      <div className="stack">
        {trash&&<p className="muted">삭제한 날짜부터 3개월 동안 복구할 수 있어요. 기간이 지나면 파일과 등록 정보가 자동으로 영구 삭제됩니다.</p>}
        {!trash && <div className="row shared-asset-views" role="group" aria-label={label+" 보기 방식"}>
          <button type="button" className="btn-s" aria-pressed={view==="icons"} onClick={()=>chooseView("icons")}>아이콘 보기</button>
          <button type="button" className="btn-s" aria-pressed={view==="list"} onClick={()=>chooseView("list")}>목록 보기</button>
        </div>}
        {!result&&!error&&<p role="status">자료를 불러오는 중…</p>}
        {result?.items.length===0&&<p className="muted">{trash?"휴지통이 비어 있어요.":"아직 등록된 자료가 없어요."}</p>}
        <div className={!trash && view==="icons" ? "shared-assets-items is-grid" : "shared-assets-items"}>
        {result?.items.map(asset=>{
          const fileUrl=endpoint+"?"+new URLSearchParams({visibility,file:asset.id});
          const previewUrl=fileUrl+"&preview=1&v="+asset.version;
          return <article className="shared-asset" key={asset.id}>
          {!trash && <AssetThumbnail key={asset.version} asset={asset}
            previewUrl={asset.filename && imageTypes.has(asset.mediaType) ? previewUrl : undefined}/>}
          <div className="shared-asset-info">
            <span className="badge">{assetKinds[asset.kind]}</span>
            <h3>{asset.title}</h3>
            <p className="muted">{officeInfo(officeId(asset.team)).label} · {officeTimestamp.format(asset.deletedAt??asset.updatedAt)}</p>
            {asset.filename&&<p>{asset.filename} · {asset.size>=1048576?(asset.size/1048576).toFixed(1)+" MB":Math.max(1,Math.round(asset.size/1024))+" KB"}</p>}
            {asset.note&&<p className="prewrap">{asset.note}</p>}
            {asset.purgeAt&&<p className="muted">영구 삭제 예정 {officeTimestamp.format(asset.purgeAt)}</p>}
          </div>
          <div className="row shared-asset-actions">
            {trash?<button type="button" className="btn-s" disabled={busy} onClick={()=>void change(asset,"restore")}>복구</button>:<>
              {asset.url&&<a className="btn-s" target="_blank" rel="noreferrer" href={asset.url}>원본 링크 열기</a>}
              {asset.filename&&<>
                {["image/jpeg","image/png","image/webp","image/gif","application/pdf","video/mp4","video/webm"].includes(asset.mediaType)&&
                  <a className="btn-s" target="_blank" rel="noreferrer" href={previewUrl}>파일 보기</a>}
                <a className="btn-s" href={fileUrl}>다운로드</a>
              </>}
              <button type="button" className="btn-s" disabled={busy} onClick={()=>{setActive(asset);setError("");}}>수정</button>
              <button type="button" className="btn-s" disabled={busy} onClick={()=>setConfirm(asset.id)}>삭제</button>
            </>}
          </div>
          {confirm===asset.id&&<div className="row shared-asset-confirm">
            <span>이 자료를 휴지통으로 옮길까요?</span>
            <button type="button" className="btn-s danger" disabled={busy} onClick={()=>void change(asset,"remove")}>휴지통으로 이동</button>
            <button type="button" className="btn-s" disabled={busy} onClick={()=>setConfirm("")}>취소</button>
          </div>}
        </article>;})}
        </div>
        {(page>0||result?.more)&&<div className="row">
          <button type="button" className="btn-s" disabled={page===0||busy} onClick={()=>{setResult(undefined);setPage(page-1);}}>이전</button>
          <button type="button" className="btn-s" disabled={!result?.more||busy} onClick={()=>{setResult(undefined);setPage(page+1);}}>다음</button>
        </div>}
      </div>
    </Panel>
  </div>;
}
