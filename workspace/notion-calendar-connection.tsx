import {useEffect,useState,type FormEvent} from "react";
import type {NotionUploadCalendar} from "./notion-upload-types";
import {officeTimestamp} from "./office-management";
import {managementApi} from "./use-office-management";

export function NotionCalendarConnection({calendar,onSynced}:{
  calendar?:NotionUploadCalendar; onSynced:()=>Promise<unknown>;
}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [callback,setCallback]=useState("");
  const [returned,setReturned]=useState("");
  const [editApp,setEditApp]=useState(false);
  useEffect(()=>{
    const location = new URL(window.location.href);
    setCallback(location.origin+"/api/teams/notion-calendar-callback");
    const status=location.searchParams.get("notionCalendar");
    if (!status) return;
    const messages: Record<string,string> = {
      connected:"Notion 읽기 권한을 확인했어요. 캘린더에 일정을 불러오는 중이에요.",
      denied:"Notion에서 연결 승인이 취소됐어요.",
      invalid:"승인 요청이 만료됐거나 로그인 세션이 바뀌었어요. 다시 연결해 주세요.",
      access:"원본 YC Youtube Schedule을 읽지 못했어요. 승인 화면에서 원본 일정표를 선택해 주세요.",
      "exchange-401":"Notion이 OAuth 앱 자격 증명을 거부했어요. 클라이언트 ID와 시크릿을 확인해 주세요.",
      "exchange-400":"Notion에서 승인 코드를 교환하지 못했어요. 승인 화면을 다시 열어 주세요.",
      "exchange-403":"Notion이 연결을 차단했어요. 연결의 워크스페이스 설정을 확인해 주세요.",
      exchange:"Notion 승인 정보를 받지 못했어요. 잠시 후 다시 연결해 주세요.",
    };
    const exchangeStage = /^exchange-(transport|response|config|[1-5][0-9]{2})$/.exec(status)?.[1];
    setReturned(messages[status] ?? (exchangeStage ? messages.exchange+" ("+exchangeStage+")" : ""));
    location.searchParams.delete("notionCalendar");
    window.history.replaceState(window.history.state,"",location.href);
  },[]);
  async function authorize() {
    const result=await managementApi<{url:string}>("notion-upload-calendar",{},{action:"authorize"});
    window.location.assign(result.url);
  }
  async function connect(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setBusy(true);
    setError("");
    setReturned("");
    try {
      if (event) {
        const form=event.currentTarget;
        const fields=new FormData(form);
        await managementApi("notion-upload-calendar",{},{
          action:"configure",clientId:fields.get("clientId"),clientSecret:fields.get("clientSecret"),
        });
        form.reset();
      }
      await authorize();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Notion 연결을 시작하지 못했어요.");
      setBusy(false);
    }
  }
  async function sync() {
    setBusy(true);
    setError("");
    try {
      const result=await managementApi<NotionUploadCalendar>("notion-upload-calendar",{},{action:"sync"});
      setError(result.issue);
      await onSynced();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "일정을 동기화하지 못했어요.");
    } finally { setBusy(false); }
  }
  return <details id="notion-calendar-connection" open={returned ? true : undefined}>
    <summary>노션 계정 연동</summary>
    <p className="muted">일정 관리 AI · YC Youtube Schedule</p>
    {calendar?.connected ? <>
      <p>{calendar.lastSync ? "마지막 동기화 "+officeTimestamp.format(calendar.lastSync)+" · "+calendar.entries.length+"건" : "첫 동기화 대기 중"}</p>
      <button type="button" className="btn-s" disabled={busy} onClick={()=>void sync()}>{busy ? "일정 읽는 중…" : "지금 동기화"}</button>
    </> : !calendar ? <p>Notion 연결 상태를 불러오는 중…</p> :
      !calendar.oauthAvailable ? <p>사이트의 Notion 읽기 연결 설정을 기다리고 있어요.</p> : null}
    {calendar?.oauthAvailable && <>
      {calendar.oauthConfigured && !editApp && <button type="button" className="btn-s" disabled={busy}
        onClick={()=>void connect()}>{calendar.connected ? "Notion 다시 연결" : "Notion에서 읽기 승인"}</button>}
      {!calendar.connected && (!calendar.oauthConfigured || editApp) && <form onSubmit={event=>void connect(event)}>
        <p>Notion 개발자 설정에서 Remax YC Realty 전용 OAuth 연결을 만들고 읽기 권한을 설정하세요.</p>
        <label className="field">Redirect URI
          <input readOnly value={callback} onFocus={event=>event.currentTarget.select()}/>
        </label>
        <label className="field">OAuth 클라이언트 ID<input name="clientId" required autoComplete="off"/></label>
        <label className="field">OAuth 클라이언트 시크릿<input name="clientSecret" type="password" required autoComplete="off"/></label>
        <button type="submit" className="btn-s primary" disabled={busy}>앱 설정 저장 후 Notion에서 승인</button>
      </form>}
      {!calendar.connected && calendar.oauthConfigured && !editApp && <button type="button" className="btn-s"
        onClick={()=>setEditApp(true)}>OAuth 앱 설정 변경</button>}
    </>}
    {returned && !calendar?.lastSync && <p role="status">{returned}</p>}
    {(error || calendar?.issue) && <p role="alert">{error || calendar?.issue}</p>}
    {calendar?.scheduleUrl && <a className="btn-s" href={calendar.scheduleUrl}
      target="_blank" rel="noreferrer">Notion 일정표 열기</a>}
  </details>;
}
