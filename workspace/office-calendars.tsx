"use client";

import { useState, type FormEvent } from "react";
import { easternDateTime } from "./attendance";
import { officeTimestamp, type OfficeEvent } from "./office-management";
import { managementApi, useManagementData } from "./use-office-management";
import { officeInfo, useDirectory, type OfficeId } from "./team-directory";
import "./office-management.css";

export function OfficeCalendars({admin=false,team}:{admin?:boolean;team?:OfficeId}) {
  const teams=useDirectory();
  const [period,setPeriod]=useState(()=>easternDateTime(Date.now()).slice(0,7));
  const [selected,setSelected]=useState<OfficeId>("hq");
  const choices=[...new Set<OfficeId>(["hq","yt","kr",...teams.map(t=>t.id)])];
  return <div className="stack">
    <div className="om-controls">
      <label>캘린더 조회 월<input aria-label="캘린더 조회 월" type="month" value={period} onChange={e=>{if(e.target.value)setPeriod(e.target.value);}}/></label>
      <span className="muted">토론토 동부 시간</span>
    </div>
    {admin?<div className="stack">
      <CalendarSection title="내 관리자 캘린더" team="hq" period={period} personal/>
      <CalendarSection title="전체 캘린더" team="all" period={period}/>
      <section className="stack" aria-label="팀별 세부 캘린더">
        <div className="om-controls">
          <h2>팀별 세부 캘린더</h2>
          <label>사무실 <select aria-label="팀별 캘린더 사무실" value={selected} onChange={e=>setSelected(e.target.value as OfficeId)}>
            {choices.map(id=><option key={id} value={id}>{officeInfo(id).label}</option>)}
          </select></label>
        </div>
        <CalendarSection key={selected} title={officeInfo(selected).label} team={selected} period={period}/>
      </section>
    </div>:team && <CalendarSection key={team} title={officeInfo(team).label+" 캘린더"} team={team} period={period}/>}
  </div>;
}

function CalendarSection({title,team,period,personal=false}:{title:string;team:OfficeId|"all";period:string;personal?:boolean}) {
  const {data,error}=useManagementData<OfficeEvent[]>("office-calendar",{team,period,...(personal?{private:"1"}:{})});
  const [form,setForm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy) return;
    const fields=new FormData(event.currentTarget);
    setBusy(true);setNotice("");
    try{
      await managementApi("office-calendar",{team},{title:fields.get("title"),local:fields.get("local"),private:personal});
      setForm(false);
      setNotice("일정을 저장했어요.");
      window.dispatchEvent(new Event("yc-office-updated:office-calendar"));
    }catch(error){setNotice(error instanceof Error?error.message:"일정을 저장하지 못했어요.");}
    finally{setBusy(false);}
  }
  return <section className="panel" aria-label={title}>
    <header className="panel-head"><h2>{title}</h2>
      {team!=="all"&&<button type="button" className="btn-s" aria-expanded={form} onClick={()=>setForm(!form)}>＋ 일정 추가</button>}
    </header>
    <div className="panel-body stack">
      {personal&&<small className="muted">이 계정에서만 볼 수 있는 일정</small>}
      {form&&<form className="om-form" onSubmit={save}>
        <label>일정 이름<input name="title" maxLength={160} required/></label>
        <label>토론토 날짜·시각<input name="local" type="datetime-local" required/></label>
        <button type="submit" className="btn-s primary" disabled={busy}>저장</button>
      </form>}
      {error&&<p role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
      {!data&&!error&&<p role="status">일정을 불러오는 중…</p>}
      {data&&!data.length&&<p className="muted">이 달에 등록된 일정이 없어요.</p>}
      {data&&data.length>0&&<ul className="stack om-event-list">{data.map(event=><li className="om-entry" key={event.id}>
        <div className="between om-wrap"><b>{event.title}</b><time dateTime={new Date(event.startsAt).toISOString()}>{officeTimestamp.format(event.startsAt)}</time></div>
        {!personal&&<small className="muted">{officeInfo(event.team as OfficeId).label} · {event.creator}</small>}
      </li>)}</ul>}
    </div>
  </section>;
}
