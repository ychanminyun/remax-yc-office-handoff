"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { easternDateTime } from "./attendance";
import { CHANNELS, CHANNEL_META, canChangeTaskSchedule, cancelScheduledTask, changeTaskDeadline, editScheduledTask, planPublication, taskDisplayTitle, visibleTasks, type Channel } from "./domain";
import { officeTimestamp, jobStatuses, type OfficeEvent } from "./office-management";
import { archiveLocalItem } from "./office-trash-client";
import type { Room } from "./team-floor";
import type { OfficeStaff } from "./office-staff";
import {NotionCalendarConnection} from "./notion-calendar-connection";
import {canReadUploadCalendar,type NotionUpload,type NotionUploadCalendar} from "./notion-upload-types";
import { useOrg } from "./org";
import { PubModal } from "./publication-editor";
import { useOffice } from "./store";
import { officeInfo, officeTabLabel, useDirectory, type OfficeId } from "./team-directory";
import { Panel } from "./ui";
import { managementApi, useManagementData } from "./use-office-management";
import { calendarDate, calendarDay, calendarDays, dayTime, queuedDeadline, shiftDay, shiftMonth, type CalendarMode, type OfficeDeadline } from "./work-calendar";
import "./publishing-calendar.css";

type Move =
  | { kind: "office"; deadline: OfficeDeadline }
  | { kind: "task"; id: string; dueAt: number; version: number }
  | { kind: "queue"; id: string; dueAt: number }
  | { kind: "publication"; id: string; taskId: string; versionId: string; plannedAt: string };

type Entry = {
  id: string; timestamp: number; title: string; label: string; kind: "due" | "publication" | "event";
  move?: Move; taskId?: string; publicationId?: string; sourceUrl?: string; report?: string; allDay?: boolean; event?: OfficeEvent; job?: OfficeDeadline; canceled?: boolean; notion?:NotionUpload;
};
const cancelableOfficeStatuses = ["queued","running","team_review","needs_input"];
const weekdays = ["일","월","화","수","목","금","토"];
const labelDay = new Intl.DateTimeFormat("ko-KR",{timeZone:"UTC",month:"numeric",day:"numeric",weekday:"short"});
const labelMonth = new Intl.DateTimeFormat("ko-KR",{timeZone:"UTC",year:"numeric",month:"long"});

const viewModes: {id:CalendarMode;label:string}[] = [
  {id:"day",label:"일간"}, {id:"nearby",label:"전날 · 다음날"}, {id:"week",label:"주간"}, {id:"month",label:"월간"},
];

export function PublishingCalendar({ team, admin, rooms, schedulePage=false }: {
  team: OfficeId; admin: boolean; rooms: Room[]; schedulePage?:boolean;
}) {
  const allOffices = admin && team === "hq";
  const scope = allOffices ? "all" : team;
  const showsUploads = canReadUploadCalendar(team);
  const { state, me, now, act } = useOffice();
  const { state: org, rescheduleTask, editTaskSchedule, deleteTask } = useOrg();
  const [mode, setMode] = useState<CalendarMode>(schedulePage ? "nearby" : "week");
  const [anchor, setAnchor] = useState(() => calendarDay(Date.now()));
  const [channel, setChannel] = useState<Channel | "all">("all");
  const [showCanceled, setShowCanceled] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [editDay, setEditDay] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingTask, setEditingTask] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [notice, setNotice] = useState<{message:string; error?:boolean}>();
  const [dragTarget, setDragTarget] = useState("");
  const dragged = useRef<Entry | null>(null);
  const saving = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const today = calendarDay(now);
  const days = calendarDays(anchor,mode);
  const from = days[0], until = shiftDay(days[days.length-1],1);
  const canMoveCampaign = allOffices && me.role === "manager";
  const deadlines = useManagementData<OfficeDeadline[]>("office-deadlines",{team:scope,from,until,canceled:showCanceled ? "1" : "0"});
  const events = useManagementData<OfficeEvent[]>("office-calendar",{team:scope,from,until});
  const personal = useManagementData<OfficeEvent[]>("office-calendar",{team:"hq",private:"1",from,until},allOffices);
  const uploads = useManagementData<NotionUploadCalendar>("notion-upload-calendar",{},showsUploads,30000);
  const entries: Entry[] = [];

  useEffect(() => {
    if (window.location.hash !== "#publishing-calendar") return;
    const taskId = new URLSearchParams(window.location.search).get("publication");
    const pub = state.publications.find(item => item.taskId === taskId && !item.canceledAt);
    if (pub) setAnchor(calendarDay(Date.parse(pub.publishedAt ?? pub.plannedAt)));
    const target = root.current;
    if (!target) return;
    // The home grid reflows after the saved office layout and room data arrive.
    const align = () => {
      if (window.location.hash === "#publishing-calendar") target.scrollIntoView({block:"start",behavior:"instant"});
    };
    const frame = requestAnimationFrame(align);
    const observer = new IntersectionObserver(([entry]) => {
      if (entry && !entry.isIntersecting) align();
    });
    observer.observe(target);
    const inputs = ["wheel","touchstart","pointerdown","keydown"];
    const stop = () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      inputs.forEach(type => window.removeEventListener(type,stop));
    };
    inputs.forEach(type => window.addEventListener(type,stop,{passive:true}));
    const timer = window.setTimeout(stop,3000);
    return () => { window.clearTimeout(timer); stop(); };
  }, []);

  const channels = allOffices ? CHANNELS : CHANNELS.filter(item =>
    team === "yt" ? item !== "instagram" : team === "kr" && item === "instagram");
  const channelOptions = showsUploads && team==="kr" ? CHANNELS : channels;
  const tasks = visibleTasks(state,me.id).filter(task =>
    channels.includes(task.channel) && (channel === "all" || task.channel === channel));
  const taskById = new Map(tasks.map(task => [task.id,task]));
  for (const task of tasks) {
    const timestamp = Date.parse(task.dueAt);
    const canceled = task.status === "CANCELED";
    if (!Number.isFinite(timestamp) || (canceled && !showCanceled) || (!canceled && !canChangeTaskSchedule(task.status))) continue;
    entries.push({id:"task:"+task.id,timestamp,title:taskDisplayTitle(state,task),
      label:(canceled ? "업무 취소 · " : "마감 · ")+(state.members.find(member => member.id === task.assigneeId)?.name ?? CHANNEL_META[task.channel].label),
      kind:"due",taskId:task.id,canceled,move:canMoveCampaign && !canceled ? {kind:"task",id:task.id,dueAt:timestamp,version:task.lockVersion} : undefined});
  }
  for (const pub of state.publications) {
    const task = taskById.get(pub.taskId);
    if (!task || (pub.canceledAt && !showCanceled)) continue;
    entries.push({id:"publication:"+pub.id,timestamp:Date.parse(pub.publishedAt ?? pub.plannedAt),title:taskDisplayTitle(state,task),
      label:(pub.canceledAt ? "게시 취소" : pub.publishedAt ? "게시 완료" : "게시 예정")+" · "+CHANNEL_META[task.channel].label,kind:"publication",publicationId:pub.id,
      move:canMoveCampaign && !pub.canceledAt && !pub.publishedAt && task.approvedVersionId === pub.versionId
        ? {kind:"publication",id:pub.id,taskId:task.id,versionId:pub.versionId,plannedAt:pub.plannedAt} : undefined});
  }
  if (channel === "all") for (const task of org.tasks) {
    if (!allOffices && task.agentId !== officeInfo(team).agentId) continue;
    const timestamp = queuedDeadline(task);
    if (timestamp === null || task.held) continue;
    entries.push({id:"queue:"+task.id,timestamp,title:task.title,label:"마감 · "+(org.agents.find(agent => agent.id === task.agentId)?.name ?? task.agentId),
      kind:"due",taskId:task.id,move:canMoveCampaign ? {kind:"queue",id:task.id,dueAt:timestamp} : undefined});
  }
  for (const job of deadlines.data ?? []) {
    const notion = Boolean(job.sourceUrl || job.publishAt);
    if (channel !== "all" && !(channel === "youtube_shorts" && notion)) continue;
    const canceled = job.status === "canceled";
    const movable = job.status === "queued" || (job.status === "running" && !notion);
    entries.push({id:"job:"+job.id,timestamp:job.dueAt,title:job.title,label:`${notion ? "쇼츠 사전 작업" : "마감"} · ${job.agentName} · ${jobStatuses[job.status]}`,
      kind:"due",job,canceled,taskId:job.id,sourceUrl:job.sourceUrl ?? undefined,report:job.report ?? undefined,move:movable ? {kind:"office",deadline:job} : undefined});
    if (job.publishAt && !canceled) entries.push({id:"notion:"+job.id,timestamp:job.publishAt,title:job.title,label:"게시 예정 · Notion",kind:"publication",sourceUrl:job.sourceUrl ?? undefined,allDay:Boolean(job.allDay)});
  }
  for (const event of [...(events.data ?? []),...(personal.data ?? [])]) {
    entries.push({id:"event:"+event.id,timestamp:event.startsAt,title:event.title,label:event.private ? "개인 일정" : officeInfo(event.team as OfficeId).label,kind:"event",event});
  }
  for (const item of uploads.data?.entries ?? []) {
    if (!days.includes(calendarDay(item.startsAt))) continue;
    const itemChannel = item.category.some(category=>category.includes("쇼츠")) ? "youtube_shorts" : "youtube_long";
    if (channel !== "all" && channel !== itemChannel) continue;
    entries.push({id:"notion-upload:"+item.id,timestamp:item.startsAt,title:item.title,
      label:item.category.join(" · ") || "Notion 게시 일정",kind:"publication",notion:item,
      sourceUrl:item.url,allDay:item.allDay});
  }

  const byDate = new Map<string,Entry[]>();
  for (const entry of entries.sort((a,b) => a.timestamp-b.timestamp)) {
    const key = calendarDay(entry.timestamp);
    if (!byDate.has(key)) byDate.set(key,[]);
    byDate.get(key)!.push(entry);
  }

  function select(entry: Entry) {
    setConfirmDelete(false);
    setEditingTask(false);
    setConfirmCancel(false);
    setNotice(undefined);
    setSelected(entry);
    setEditDay(calendarDay(entry.timestamp));
  }

  async function move(entry: Entry, day: string) {
    if (!entry.move || saving.current || day === calendarDay(entry.timestamp)) return;
    const local = day + "T" + easternDateTime(entry.timestamp).slice(11,16);
    const timestamp = dayTime(day,local.slice(11,16));
    if (timestamp === null) {
      setNotice({message:"해당 날짜에 이 시각을 사용할 수 없어요.",error:true});
      return;
    }
    saving.current = true;
    setNotice(undefined);
    try {
      if (entry.move.kind === "office") {
        const {id,team,version} = entry.move.deadline;
        await managementApi("office-deadlines",{team},{action:"move",id,version,local});
        await deadlines.refresh();
      } else if (entry.move.kind === "task") {
        const {id,version} = entry.move;
        const outcome = act((s,actor,at) => changeTaskDeadline(s,actor,id,version,new Date(timestamp).toISOString(),at));
        if (!outcome.ok) throw Error(outcome.message);
      } else if (entry.move.kind === "publication") {
        const plan = entry.move;
        const outcome = act((s,actor,at) => {
          const active = s.publications.find(pub => pub.id === plan.id && !pub.canceledAt && !pub.publishedAt);
          if (!active || active.plannedAt !== plan.plannedAt)
            return {ok:false as const,code:409 as const,message:"게시 일정이 바뀌었어요. 최신 일정에서 다시 이동해 주세요."};
          return planPublication(s,actor,plan.taskId,{versionId:plan.versionId,plannedAt:new Date(timestamp).toISOString()},at);
        });
        if (!outcome.ok) throw Error(outcome.message);
      } else rescheduleTask(entry.move.id,day);
      setSelected(null);
      if (!days.includes(day)) setAnchor(day);
      setNotice({message:entry.move.kind === "publication" ? "게시 예정일을 변경했어요." : "업무 마감일을 변경했어요."});
    } catch (cause) {
      setNotice({message:cause instanceof Error ? cause.message : "마감일을 변경하지 못했어요.",error:true});
      await deadlines.refresh();
    } finally {
      saving.current = false;
    }
  }

  async function saveTask(event: FormEvent<HTMLFormElement>, entry: Entry) {
    event.preventDefault();
    if (saving.current || !entry.move) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title") ?? "").trim();
    const local = String(fields.get("local") ?? "");
    const day = local.slice(0,10);
    const time = local.slice(11,16);
    const timestamp = dayTime(day,time);
    if (!title || timestamp === null) {
      setNotice({message:"업무 제목과 토론토 날짜·시각을 확인해 주세요.",error:true});
      return;
    }
    saving.current = true;
    setNotice(undefined);
    try {
      const target = entry.move;
      if (target.kind === "office") {
        const { id, team, version, jobVersion } = target.deadline;
        await managementApi("office-deadlines",{team},{action:"edit",id,version,jobVersion,title,local,instructions:fields.get("instructions")});
        window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
        await deadlines.refresh();
      } else if (target.kind === "task") {
        const result = act((state,actor,at) => editScheduledTask(state,actor,target.id,target.version,{title,dueAt:new Date(timestamp).toISOString()},at));
        if (!result.ok) throw Error(result.message);
      } else if (target.kind === "queue") editTaskSchedule(target.id,title,day,time);
      setSelected(null);
      if (!days.includes(day)) setAnchor(day);
      setNotice({message:"업무를 수정했어요."});
    } catch (cause) {
      setNotice({message:cause instanceof Error ? cause.message : "업무를 수정하지 못했어요.",error:true});
    } finally { saving.current = false; }
  }

  async function cancelWork(entry: Entry) {
    if (saving.current) return;
    saving.current = true;
    setNotice(undefined);
    try {
      if (entry.job) {
        const { id, team, jobVersion } = entry.job;
        await managementApi("office-jobs",{team},{action:"status",id,version:jobVersion,status:"canceled"});
        window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
        await deadlines.refresh();
      } else if (entry.move?.kind === "task") {
        const { id, version } = entry.move;
        const result = act((state,actor,at) => cancelScheduledTask(state,actor,id,version,at));
        if (!result.ok) throw Error(result.message);
        const task = result.value;
        archiveLocalItem({
          kind:"task", team:task.channel === "instagram" ? "kr" : "yt", title:entry.title,
          detail:`${entry.label}\n기존 마감 ${officeTimestamp.format(entry.timestamp)} (토론토)`,
        }, {source:"campaign", id, version:version+1, status:task.status});
      } else if (entry.move?.kind === "queue") {
        deleteTask(entry.move.id,{team,timestamp:entry.timestamp});
      }
      setSelected(null);
      setNotice({message:"업무를 취소했어요. 휴지통의 업무 탭에서 되돌릴 수 있어요."});
    } catch (cause) {
      setNotice({message:cause instanceof Error ? cause.message : "업무를 취소하지 못했어요.",error:true});
    } finally { saving.current = false; }
  }

  async function removeEvent(event: OfficeEvent) {
    if (saving.current) return;
    saving.current = true;
    try {
      await managementApi("office-calendar", { team: event.team }, { action: "delete", id: event.id });
      setSelected(null);
      setConfirmDelete(false);
      setNotice({message:"일정을 휴지통으로 이동했어요."});
      await Promise.all([events.refresh(), personal.refresh()]);
    } catch (cause) {
      setNotice({message:cause instanceof Error ? cause.message : "일정을 삭제하지 못했어요.",error:true});
    } finally { saving.current = false; }
  }

  const allowEditTask = selected?.move && (selected.move.kind !== "office" || Boolean(selected.job?.editable));
  const allowCancelTask = selected?.job ? cancelableOfficeStatuses.includes(selected.job.status) : Boolean(selected?.move);

  return <div id="publishing-calendar" ref={root}>
    <Panel title="캘린더">
      <div className="pc-calendar stack">
        <div className="pc-calendar-toolbar">
          <div className="row">
            <button type="button" className="btn-s sm" aria-label="이전 기간" onClick={() => setAnchor(mode === "month" ? shiftMonth(anchor,-1) : shiftDay(anchor,mode === "week" ? -7 : -1))}>‹</button>
            <button type="button" className="btn-s sm" onClick={() => setAnchor(today)}>오늘</button>
            <button type="button" className="btn-s sm" aria-label="다음 기간" onClick={() => setAnchor(mode === "month" ? shiftMonth(anchor,1) : shiftDay(anchor,mode === "week" ? 7 : 1))}>›</button>
            <b>{mode === "month" ? labelMonth.format(calendarDate(anchor)) : mode === "day" ? labelDay.format(calendarDate(anchor)) : `${labelDay.format(calendarDate(from))} – ${labelDay.format(calendarDate(days[days.length-1]))}`}</b>
          </div>
          <div className="row">
            <span className="muted">토론토 시간</span>
            {viewModes.map(({id,label}) => <button key={id} type="button" className="btn-s sm pc-view" aria-pressed={mode === id}
              onClick={() => setMode(id)}>{schedulePage && id==="month" ? "전체 캘린더" : label}</button>)}
          </div>
        </div>
        <div className="pc-calendar-toolbar">
          <label>채널 <select value={channel} onChange={event => setChannel(event.target.value as Channel | "all")}>
            <option value="all">전체</option>{channelOptions.map(item => <option value={item} key={item}>{CHANNEL_META[item].label}</option>)}
          </select></label>
          {schedulePage && <label>조회 날짜 <input type="date" value={anchor} onChange={event=>{if(event.currentTarget.value)setAnchor(event.currentTarget.value);}}/></label>}
          <label className="row"><input type="checkbox" checked={showCanceled} onChange={event => setShowCanceled(event.target.checked)}/>취소 일정 표시</label>
        </div>
        {notice && <p className={notice.error ? "err-text" : "muted"} role={notice.error ? "alert" : "status"}>{notice.message}</p>}
        {showsUploads && uploads.error && <p role="alert">Notion 게시 일정을 불러오지 못했어요.</p>}
        {deadlines.error && <p className="err-text" role="alert">{deadlines.error}</p>}
        <div className="pc-calendar-scroll">
          <div className={`pc-calendar-grid ${mode === "day" ? "pc-calendar-single" : `pc-calendar-${mode}`}`}>
            {mode === "month" && weekdays.map(text => <span key={text} className="pc-calendar-weekday">{text}</span>)}
            {days.map(day => <section key={day} aria-label={labelDay.format(calendarDate(day))} data-day={day}
              className={`pc-calendar-day ${day === today ? "today" : ""} ${day === dragTarget ? "drop" : ""} ${mode === "month" && day.slice(0,7) !== anchor.slice(0,7) ? "outside" : ""}`}
              onDragOver={event => {
                if (!dragged.current?.move || calendarDay(dragged.current.timestamp) === day) return;
                event.preventDefault();
                event.dataTransfer.dropEffect="move";
                setDragTarget(day);
              }}
              onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragTarget(""); }}
              onDrop={event => {
                event.preventDefault();
                const entry = dragged.current;
                dragged.current = null;
                setDragTarget("");
                if (entry) void move(entry,day);
              }}>
              {mode==="nearby" && <small className="muted">{day===anchor ? "선택한 날" : day<anchor ? "전날" : "다음날"}</small>}
              <button className="pc-calendar-date" type="button" title="일간 일정 보기" onClick={() => {setAnchor(day);setMode("day");}}>
                {mode === "month" ? calendarDate(day).getUTCDate() : labelDay.format(calendarDate(day))}
              </button>
              <ul>{(byDate.get(day) ?? []).map(entry => <li key={entry.id}>
                <button className={`pc-calendar-entry ${entry.kind}${entry.canceled ? " canceled" : ""}`} type="button" draggable={Boolean(entry.move)}
                  onClick={() => select(entry)} onDragStart={event => {
                    dragged.current = entry;
                    event.dataTransfer.setData("text/plain",entry.id);
                    event.dataTransfer.effectAllowed="move";
                  }} onDragEnd={() => {dragged.current=null;setDragTarget("");}}>
                  <b>{entry.title}</b><small>{entry.label}{entry.allDay ? "" : " · "+easternDateTime(entry.timestamp).slice(11,16)}</small>
                </button>
              </li>)}</ul>
              {(mode === "day" || mode==="nearby") && !byDate.has(day) && <p className="muted">등록된 일정이 없어요.</p>}
            </section>)}
          </div>
        </div>
        <div className="pc-calendar-options">
          <ScheduleForm day={anchor} office={team} allOffices={allOffices} rooms={rooms} defaultEvent={schedulePage && !allOffices} onSaved={day => {
            if (!days.includes(day)) setAnchor(day);
            void deadlines.refresh();void events.refresh();void personal.refresh();
          }}/>
          {allOffices ? <NotionCalendarConnection calendar={uploads.data} onSynced={uploads.refresh}/> :
            showsUploads && <p className="muted">Notion · YC Youtube Schedule
              {uploads.data?.lastSync ? " · "+officeTimestamp.format(uploads.data.lastSync)+" 동기화" : ""}
              {uploads.data?.scheduleUrl && <> · <a href={uploads.data.scheduleUrl} target="_blank" rel="noreferrer">Notion 일정표 열기</a></>}
            </p>}
        </div>
      </div>
    </Panel>
    {selected?.publicationId && <PubModal pubId={selected.publicationId} readOnly={!canMoveCampaign} onClose={() => setSelected(null)}/>}
    {selected && !selected.publicationId && <div className="modal-bg" onClick={() => setSelected(null)}>
      <section className="modal pc-calendar-detail" role="dialog" aria-modal="true" aria-label="일정 상세" onClick={event => event.stopPropagation()}>
        <header className="panel-head"><h2>{selected.title}</h2><button type="button" className="btn-s sm" onClick={() => setSelected(null)}>닫기</button></header>
        <div className="panel-body stack">
          <p className="muted">{selected.label} · {selected.allDay ? labelDay.format(calendarDate(calendarDay(selected.timestamp))) : officeTimestamp.format(selected.timestamp)}</p>
          {selected.taskId && admin && <div><Link className="pc-open-work" href={`/tasks/${encodeURIComponent(selected.taskId)}`}>업무 열기</Link></div>}
          {selected.sourceUrl && <a href={selected.sourceUrl} target="_blank" rel="noreferrer">Notion 원본 열기</a>}
          {selected.notion && <dl className="pc-notion-fields">
            <dt>Schedule Date</dt><dd>{selected.notion.allDay ? calendarDay(selected.notion.startsAt) : officeTimestamp.format(selected.notion.startsAt)}
              {selected.notion.endsAt && " ~ " + (selected.notion.allDay ? calendarDay(selected.notion.endsAt) : officeTimestamp.format(selected.notion.endsAt))}</dd>
            <dt>Category</dt><dd>{selected.notion.category.join(" · ") || "—"}</dd>
            <dt>Job Status</dt><dd>{selected.notion.status.join(" · ") || "—"}</dd>
            <dt>Sort</dt><dd>{selected.notion.sort.join(" · ") || "—"}</dd>
            <dt>Link</dt><dd>{selected.notion.links.length ? selected.notion.links.map((url,index)=>
              <div key={url}><a href={url} target="_blank" rel="noreferrer">자료 링크{selected.notion!.links.length > 1 ? " "+(index+1) : ""} 열기</a></div>) : "—"}</dd>
          </dl>}
          {selected.report && <pre className="pc-calendar-report">{selected.report}</pre>}
          {selected.job?.instructions && !editingTask && <p className="pc-calendar-report">{selected.job.instructions}</p>}
          {editingTask && allowEditTask && <form className="pc-calendar-edit stack" onSubmit={event => void saveTask(event,selected)}>
            <label className="field">업무 제목<input name="title" defaultValue={selected.title} maxLength={160} required/></label>
            {selected.job && <label className="field">업무 내용<textarea name="instructions" defaultValue={selected.job.instructions ?? ""} maxLength={4000} rows={3}/></label>}
            <label className="field">토론토 마감 일시<input name="local" type="datetime-local" defaultValue={easternDateTime(selected.timestamp)} required/></label>
            <div className="row">
              <button type="submit" className="btn-s primary">업무 수정 저장</button>
              <button type="button" className="btn-s" onClick={() => setEditingTask(false)}>수정 취소</button>
            </div>
          </form>}
          {selected.move && !allowEditTask && <form className="row" onSubmit={event => {event.preventDefault();void move(selected,editDay);}}>
            <label>새 마감일 <input autoFocus type="date" required value={editDay} onChange={event => setEditDay(event.target.value)}/></label>
            <button type="submit" className="btn-s primary">날짜 변경</button>
          </form>}
          {!editingTask && (allowEditTask || allowCancelTask) && <div className="row">
            {allowEditTask && !confirmCancel && <button type="button" className="btn-s" onClick={() => setEditingTask(true)}>업무 수정</button>}
            {allowCancelTask && (confirmCancel ? <>
              <button type="button" className="btn-s danger" onClick={() => void cancelWork(selected)}>업무 취소 확인</button>
              <button type="button" className="btn-s" onClick={() => setConfirmCancel(false)}>돌아가기</button>
            </> : <button type="button" className="btn-s" onClick={() => setConfirmCancel(true)}>업무 취소</button>)}
          </div>}
          {selected.event?.editable ? <div className="row">
            {confirmDelete ? <>
              <button type="button" className="btn-s danger" onClick={() => void removeEvent(selected.event!)}>일정 삭제 확인</button>
              <button type="button" className="btn-s" onClick={() => setConfirmDelete(false)}>취소</button>
            </> : <button type="button" className="btn-s" onClick={() => setConfirmDelete(true)}>일정 삭제</button>}
          </div> : null}
          {notice?.error && <p className="err-text" role="alert">{notice.message}</p>}
        </div>
      </section>
    </div>}
  </div>;
}

function ScheduleForm({day,office,allOffices,rooms,defaultEvent,onSaved}: {
  day:string; office:OfficeId; allOffices:boolean; rooms:Room[]; defaultEvent:boolean; onSaved:(day: string)=>void;
}) {
  const directory = useDirectory();
  const [team,setTeam] = useState<OfficeId>(office);
  const [type,setType] = useState(defaultEvent ? "shared" : "deadline");
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState("");
  const staff = useManagementData<OfficeStaff>("office-staff",{team},allOffices && type === "deadline");
  const agents = allOffices ? (staff.data?.departments ?? []).filter(department => !department.hidden).flatMap(department => department.agents)
    : rooms.filter(room => room.kind === "desks" && !room.hidden).flatMap(room => room.agents);
  const teams = [...new Set<OfficeId>(["hq","yt","kr",...directory.map(item => item.id)])];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = fields.get("title"), local = fields.get("local");
    setBusy(true);
    try {
      if (type === "deadline") {
        const agent = agents.find(item => item.id === fields.get("agent"));
        if (!agent) throw Error("담당 에이전트를 선택해 주세요.");
        await managementApi("office-deadlines",{team},{action:"create",title,local,instructions:fields.get("instructions"),agent:agent.id,agentName:agent.name});
        window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
      } else await managementApi("office-calendar",{team:type === "private" ? "hq" : team},{title,local,private:type === "private"});
      setFeedback("일정을 저장했어요.");
      form.reset();
      onSaved(String(local).slice(0,10));
    } catch (cause) { setFeedback(cause instanceof Error ? cause.message : "일정을 저장하지 못했어요."); }
    finally {setBusy(false);}
  }
  return <details><summary>＋ 일정 또는 업무 마감 등록</summary>
    <p className="muted">업무 마감은 담당 에이전트와 마감 시각을 대기열과 캘린더에 등록합니다. 일반 일정은 업무 배정 없이 캘린더에 등록할 수 있어요.</p>
    <form className="pc-calendar-form" onSubmit={save}>
      <label>유형 <select value={type} onChange={event => setType(event.target.value)}>
        <option value="deadline">업무 마감</option><option value="shared">공용 일정</option>{allOffices && <option value="private">관리자 개인 일정</option>}
      </select></label>
      {allOffices && type !== "private" && <label>사무실 <select value={team} onChange={event => setTeam(event.target.value as OfficeId)}>
        {teams.map(id => <option key={id} value={id}>{officeTabLabel(id)}</option>)}
      </select></label>}
      {type === "deadline" && <label>담당 에이전트 <select key={team} name="agent" defaultValue="" required>
        <option value="" disabled>선택</option>{agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
      </select></label>}
      <label>{type === "deadline" ? "업무 제목" : "일정 이름"}<input name="title" maxLength={160} required/></label>
      {type === "deadline" && <label>업무 내용<input name="instructions" maxLength={4000}/></label>}
      <label>토론토 날짜와 시각<input key={day} name="local" type="datetime-local" defaultValue={day+"T09:00"} required/></label>
      <button type="submit" className="btn-s primary" disabled={busy}>저장</button>
      {feedback && <p role="status">{feedback}</p>}
    </form></details>;
}
