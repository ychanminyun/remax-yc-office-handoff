"use client";

import { useState, type FormEvent } from "react";
import { officeTimestamp } from "./office-management";
import type { OfficeStaff } from "./office-staff";
import { managementApi, useManagementData } from "./use-office-management";
import { type NotionShortsSettings, type NotionShortsStatus } from "./work-calendar";

export function NotionShortsForm() {
  const [open,setOpen] = useState(false);
  const settings = useManagementData<NotionShortsStatus>("notion-shorts",{team:"yt"},open);
  const staff = useManagementData<OfficeStaff>("office-staff",{team:"yt"},open);
  const agents = (staff.data?.departments ?? []).filter(department => !department.hidden).flatMap(department => department.agents);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Notion 게시일로 쇼츠 설명란 초안 준비</summary>
    {open && <p className="muted">연결된 Notion 데이터베이스의 게시일을 읽어 지정한 시점에 설명란 초안 업무를 준비해요. 예를 들어 게시 2주 전 오전 9시에 지정 에이전트에게 초안 작업을 맡길 수 있어요.</p>}
    {settings.error && <p className="err-text" role="alert">{settings.error}</p>}
    {open && settings.data && <Settings status={settings.data} agents={agents} refresh={settings.refresh}/>}
    {open && !settings.data && !settings.error && <p className="muted" role="status">설정을 불러오는 중…</p>}
  </details>;
}

function Settings({status,agents,refresh}:{status:NotionShortsStatus;agents:{id:string;name:string}[];refresh:()=>Promise<void>}) {
  const [draft,setDraft] = useState(status.settings);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState<{text:string;error?:boolean}>();
  const change = (patch:Partial<NotionShortsSettings>) => setDraft(value => ({...value,...patch}));
  async function run(action:"save"|"sync") {
    if (busy) return;
    setBusy(true);setNotice(undefined);
    try {
      const result = await managementApi<NotionShortsStatus>("notion-shorts",{team:"yt"},{action,settings:draft});
      await refresh();
      setNotice({text:result.issue || (action === "save" ? "설정을 저장했어요." : "Notion 게시 일정을 동기화했어요."),error:Boolean(result.issue)});
      window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
    } catch (error) {setNotice({text:error instanceof Error ? error.message : "Notion 설정을 처리하지 못했어요.",error:true});}
    finally {setBusy(false);}
  }
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("save");
  }
  return <form className="pc-calendar-form pc-notion-form" onSubmit={save}>
    <label className="pc-calendar-span">쇼츠 Notion 데이터베이스 링크 또는 데이터 소스 ID
      <input required value={draft.source} maxLength={450} onChange={event => change({source:event.target.value})}/>
    </label>
    <label>게시일 속성 이름<input required value={draft.dateProperty} maxLength={100} onChange={event => change({dateProperty:event.target.value})}/></label>
    <label>브리프 속성 이름 (선택)<input value={draft.briefProperty} maxLength={100} onChange={event => change({briefProperty:event.target.value})}/></label>
    <label>쇼츠 설명란 담당 에이전트 <select required value={agents.some(agent => agent.id === draft.agent) ? draft.agent : ""}
      onChange={event => change({agent:event.target.value})}>
      <option value="" disabled>선택</option>{agents.map(agent => <option value={agent.id} key={agent.id}>{agent.name}</option>)}
    </select></label>
    <label>기본 사전 작업 마감<select value={draft.leadDays} onChange={event => change({leadDays:event.target.value === "7" ? 7 : 14})}>
      <option value={14}>게시 2주 전</option><option value={7}>게시 1주 전</option>
    </select></label>
    <label>작업 시각 (토론토)<input type="time" required value={draft.time} onChange={event => change({time:event.target.value})}/></label>
    <label className="row"><input type="checkbox" checked={draft.enabled} onChange={event => change({enabled:event.target.checked})}/>자동화 사용</label>
    <p className="muted pc-calendar-span">특정 쇼츠의 마감일은 캘린더에서 옮길 수 있어요.</p>
    {(!status.notionReady || !status.modelReady) && <p className="muted pc-calendar-span">서버 연결 필요 · {[!status.notionReady && "Notion 읽기",!status.modelReady && "AI 초안 작성"].filter(Boolean).join(" · ")}</p>}
    {status.lastSync && <p className="muted pc-calendar-span">마지막 동기화 {officeTimestamp.format(status.lastSync)}</p>}
    <div className="row pc-calendar-span">
      <button type="submit" className="btn-s primary" disabled={busy}>설정 저장</button>
      <button type="button" className="btn-s" disabled={busy || !status.settings.enabled || !status.notionReady} onClick={() => void run("sync")}>지금 동기화</button>
    </div>
    {notice && <p className={notice.error ? "err-text pc-calendar-span" : "pc-calendar-span"} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    {!notice && status.issue && <p className="err-text pc-calendar-span" role="alert">{status.issue}</p>}
  </form>;
}
