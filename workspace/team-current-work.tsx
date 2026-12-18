"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AdminApprovalRequest } from "./approval-request-ui";
import { AgentPortrait } from "./agent-portrait";
import { looksFor } from "./office-art";
import { jobStatuses, officeTimestamp, type JobStatus, type OfficeJob } from "./office-management";
import { officePageHref } from "./office-windows";
import { useOrg } from "./org";
import type { FloorAgent } from "./team-floor";
import { useFloorRooms } from "./team-office";
import type { OfficeId } from "./team-directory";
import { managementApi, useManagementData } from "./use-office-management";
import { Panel } from "./ui";
import { queuedDeadline } from "./work-calendar";
import "./team-current-work.css";

type Work = {
  id: string;
  title: string;
  detail?: string;
  status: JobStatus;
  assignedAt?: number;
  startedAt?: number | null;
  dueAt?: number | null;
  desk?: boolean;
  bridge?: OfficeJob["bridge"];
  prompt?: string;
  version?: number;
};
type Staff = { agent: FloorAgent; department: string; work: Work[] };
type Assignment = { agent: FloorAgent; work?: Work };
type Sort = "due" | "started" | "status" | "name";
const activeStatuses = ["awaiting_approval", "running", "team_review", "needs_input", "queued"] as const;
const labels = { ...jobStatuses, awaiting_approval: "승인 대기" };
const tones: Record<JobStatus, string> = {
  queued:"neutral", running:"work", team_review:"review", needs_input:"bad",
  awaiting_approval:"warn", completed:"ok", human_approved:"ok", canceled:"bad",
};
const legacyStatuses = { wait:"queued", sched:"queued", run:"running", review:"team_review",
  approval:"awaiting_approval", blocked:"needs_input" } as const;
const nameOrder = new Intl.Collator("ko");
const normalizeWork = (value?: string) => value?.trim().replace(/\s+/g, " ");

async function loadJobs(_: string, query: Record<string,string>) {
  const jobs = new Map<string, OfficeJob>();
  for (let offset = 0;; offset += 100) {
    const page = await managementApi<{ items: OfficeJob[]; more: boolean }>("office-jobs", {...query,offset:String(offset)});
    for (const item of page.items) jobs.set(item.id,item);
    if (!page.more) return Array.from(jobs.values());
  }
}

function compareWork(a: Work | undefined, b: Work | undefined, sort: Sort): number {
  if (!a || !b) return Number(!a) - Number(!b);
  if (sort === "due") return (a.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.dueAt ?? Number.MAX_SAFE_INTEGER);
  if (sort === "started") return (b.startedAt ?? 0) - (a.startedAt ?? 0);
  if (sort === "status") {
    const rank = (status: JobStatus) => activeStatuses.findIndex(item => item === status);
    return rank(a.status) - rank(b.status);
  }
  return 0;
}

export function TeamCurrentWork({ team, canRequestApproval }: { team: OfficeId; canRequestApproval: boolean }) {
  const [rooms,,,floor] = useFloorRooms(team);
  const { state: org } = useOrg();
  const { data, error, refresh } = useManagementData<OfficeJob[]>("office-jobs", {team,active:"1",board:"1"}, true, 12000, loadJobs);
  const [view, setView] = useState<"list" | "cards">("list");
  const [sort, setSort] = useState<Sort>("due");
  const [status, setStatus] = useState<"all" | JobStatus>("all");
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [notice, setNotice] = useState("");
  const jobsByAgent = new Map<string, Work[]>();
  function add(agent: string, item: Work) {
    const items = jobsByAgent.get(agent) ?? [];
    items.push(item);
    jobsByAgent.set(agent,items);
  }
  for (const job of data ?? []) {
    const title = job.title || (job.prompt.length > 110 ? job.prompt.slice(0,107).trimEnd() + "…" : job.prompt);
    add(job.agent,{ ...job,title,detail:[job.prompt !== title ? job.prompt : "", job.assignment !== job.prompt ? job.assignment : ""].filter(Boolean).join("\n\n") });
  }
  for (const task of org.tasks) {
    if (task.held) continue;
    add(task.agentId,{id:task.id,title:task.title,detail:task.brief?.goal || task.reason || task.next,
      status:legacyStatuses[task.status],dueAt:queuedDeadline(task)});
  }

  const staff: Staff[] = rooms.filter(room => room.kind === "desks" && !room.hidden).flatMap(room =>
    room.agents.map(agent => {
      const work = jobsByAgent.get(agent.id) ?? [];
      const deskWork = agent.log?.trim();
      const normalized = normalizeWork(deskWork);
      if (deskWork && (agent.status === "run" || agent.status === "approval") &&
          !work.some(item => normalizeWork(item.title) === normalized || normalizeWork(item.prompt) === normalized)) {
        work.push({id:"desk-"+agent.id,title:deskWork,desk:true,status:legacyStatuses[agent.status]});
      }
      return {agent,department:room.name,work:work.filter(item => status === "all" || item.status === status)
        .sort((a,b) => compareWork(a,b,sort) || (b.assignedAt ?? 0) - (a.assignedAt ?? 0))};
    }));
  const visible = staff.filter(item => status === "all" || item.work.length);
  const compare = (a: Staff, b: Staff) => nameOrder.compare(a.agent.name,b.agent.name);
  const rows = visible.flatMap(entry => (entry.work.length ? entry.work : [undefined]).map(work => ({entry,work})))
    .sort((a,b) => compareWork(a.work,b.work,sort) || compare(a.entry,b.entry));
  const cards = [...visible].sort((a,b) => compareWork(a.work[0],b.work[0],sort) || compare(a,b));
  const count = visible.reduce((total,item)=>total+item.work.length,0);
  const loading = !floor.ready || !data;

  const profileHref = (agent: FloorAgent) => officePageHref(team,false,"profile",{agent:agent.id,fromStaff:true});
  function showAssignment(agent: FloorAgent, work?: Work) {
    setNotice("");
    setAssignment({agent,work});
  }
  function assignmentEditor(agent: FloorAgent, work?: Work) {
    if (!assignment || assignment.agent.id !== agent.id || assignment.work?.id !== work?.id) return null;
    return <AssignmentEditor key={agent.id + ":" + (work?.id ?? "new")} team={team} assignment={assignment}
      onClose={()=>setAssignment(null)} onSaved={()=>{
        setAssignment(null);
        setNotice(work ? "업무 변경을 저장했어요." : `${agent.name}에게 업무를 배정했어요.`);
        setStatus("all");
        window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
      }}/>;
  }
  function emptyWork(agent: FloorAgent) {
    return <>
      <div className="row team-work-empty"><span className="muted">배정된 업무 없음</span>
        {canRequestApproval && <button type="button" className="btn-s sm" onClick={()=>showAssignment(agent)}>업무 배정하기</button>}
      </div>
      {assignmentEditor(agent)}
    </>;
  }
  function workActions(agent: FloorAgent, work: Work) {
    return canRequestApproval && <div className="team-work-actions">
      <div className="row">
        <WorkApproval team={team} agent={agent} work={work}/>
        {work.bridge && work.status === "queued" && <button type="button" className="btn-s sm"
          onClick={()=>showAssignment(agent,work)}>업무 수정</button>}
      </div>
      {assignmentEditor(agent,work)}
    </div>;
  }

  return <Panel title="현재 담당 업무" className="team-current-work"
    action={!loading && <span className="muted">{visible.length}명 · 업무 {count}건</span>}>
    <div className="team-work-controls">
      <div className="row" role="group" aria-label="보기 방식">
        <button type="button" className="btn-s" aria-pressed={view==="list"} onClick={()=>setView("list")}>텍스트 목록</button>
        <button type="button" className="btn-s" aria-pressed={view==="cards"} onClick={()=>setView("cards")}>프로필 카드</button>
      </div>
      <label>업무 상태 <select aria-label="업무 상태" value={status} onChange={event=>setStatus(event.target.value as JobStatus | "all")}>
        <option value="all">전체</option>
        {activeStatuses.map(value=><option key={value} value={value}>{labels[value]}</option>)}
      </select></label>
      <label>정렬 <select aria-label="정렬" value={sort} onChange={event=>setSort(event.target.value as Sort)}>
        <option value="due">마감 임박순</option><option value="started">최근 시작순</option>
        <option value="status">진행 상태순</option><option value="name">에이전트 이름순</option>
      </select></label>
    </div>
    {(error || floor.error) && <div className="row"><p role="alert">{error || floor.error}</p>
      <button type="button" className="btn-s sm" onClick={()=>void refresh()}>다시 불러오기</button>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {loading ? (!error && !floor.error && <p role="status">업무 목록을 불러오는 중…</p>)
      : !visible.length ? <p className="muted">{staff.length ? "선택한 상태의 업무가 없어요." : "등록된 에이전트가 없어요."}</p>
      : view === "list" ? <div className="team-work-table-scroll" role="region" aria-label="에이전트 업무 목록" tabIndex={0}>
        <table className="org-table team-work-table" role="table">
          <colgroup><col className="team-work-agent-col"/><col/><col className="team-work-status-col"/>
            <col className="team-work-time-col"/><col className="team-work-time-col"/></colgroup>
          <thead role="rowgroup"><tr role="row">
            <th scope="col" role="columnheader">담당 에이전트</th><th scope="col" role="columnheader">업무</th>
            <th scope="col" role="columnheader">진행 상태</th><th scope="col" role="columnheader">시작 시각</th>
            <th scope="col" role="columnheader">마감 시각</th>
          </tr></thead>
          <tbody role="rowgroup">{rows.map(({entry,work})=><tr role="row" data-assigned={Boolean(work)} key={entry.agent.id+":"+(work?.id ?? "empty")}>
            <th scope="row" role="rowheader"><Link href={profileHref(entry.agent)}><b>{entry.agent.name}</b></Link><small>{entry.department}</small></th>
            <td role="cell" className="team-work-task-cell">{work ? <>
              <WorkText work={work}/>
              {workActions(entry.agent,work)}
            </> : emptyWork(entry.agent)}</td>
            <td role="cell" className="team-work-state-cell">{work ? <WorkStatus status={work.status}/> : "—"}</td>
            <td role="cell" className="team-work-time-cell">
              <span className="team-work-mobile-label" aria-hidden="true">시작 시각</span>
              {work ? <StartTime work={work} splitDate/> : "—"}
            </td>
            <td role="cell" className="team-work-time-cell">
              <span className="team-work-mobile-label" aria-hidden="true">마감 시각</span>
              {work && work.dueAt != null ? <WorkTime value={work.dueAt} splitDate/> : <span className="muted">{work ? "미정" : "—"}</span>}
            </td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="team-work-cards">{cards.map(({agent,department,work})=>
        <article key={agent.id} className="team-work-card">
          <header><Link href={profileHref(agent)} className="team-work-profile" aria-label={agent.name+" 직원 프로필"}>
            <AgentPortrait look={looksFor(agent.id,agent.look)}/><div><h3>{agent.name}</h3><small>{department}</small></div>
          </Link></header>
          {work.length ? <ul>{work.map(item=><li key={item.id}>
            <WorkText work={item}/><WorkStatus status={item.status}/>
            {workActions(agent,item)}
            <dl><div><dt>시작</dt><dd><StartTime work={item}/></dd></div>
              {item.dueAt != null && <div><dt>마감</dt><dd><WorkTime value={item.dueAt}/></dd></div>}
            </dl>
          </li>)}</ul>  : emptyWork(agent)}
        </article>)}
      </div>}
  </Panel>;
}

function AssignmentEditor({team, assignment, onClose, onSaved}: {
  team: OfficeId; assignment: Assignment; onClose: () => void; onSaved: () => void;
}) {
  const {agent,work} = assignment;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  useEffect(()=>{ textarea.current?.focus(); },[]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = textarea.current?.value.trim();
    if (!prompt || busy) return;
    setError("");
    setBusy(true);
    try {
      await managementApi("office-jobs",{team},{
        action:"bridge",prompt,
        ...(work ? {step:"edit",id:work.id,version:work.version} : {step:"create",agent:agent.id,agentName:agent.name}),
      });
      onSaved();
    } catch (value) {
      setError(value instanceof Error ? value.message : "업무를 저장하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="team-work-editor" onSubmit={save}>
    <label>{agent.name} 업무 내용
      <textarea ref={textarea} required maxLength={12000} rows={4} defaultValue={work?.prompt} disabled={busy}/>
    </label>
    {error && <p role="alert">{error}</p>}
    <div className="row">
      <button type="submit" className="btn-s primary sm" disabled={busy}>{work ? "변경 저장" : "배정 저장"}</button>
      <button type="button" className="btn-s sm" disabled={busy} onClick={onClose}>취소</button>
    </div>
  </form>;
}

function WorkApproval({ team, agent, work }: { team: OfficeId; agent: FloorAgent; work: Work }) {
  const detail = [
    `담당 에이전트 · ${agent.name}`,
    `업무 · ${work.title}`,
    `요청 당시 진행 상태 · ${labels[work.status]}`,
    work.dueAt != null ? `마감 · ${officeTimestamp.format(work.dueAt)} (토론토)` : "",
    work.detail,
  ].filter(Boolean).join("\n");
  return <AdminApprovalRequest team={team} draft={{ title: work.title.slice(0, 160), detail: detail.slice(0, 24000) }}/>;
}

function WorkText({ work }: { work: Work }) {
  return <div className="team-work-text">
    <b>{work.title}</b>
    {work.desk && <small>데스크 기록</small>}
    {work.detail && (work.detail.length > 180
      ? <details><summary>업무 내용</summary><p>{work.detail}</p></details>
      : <p>{work.detail}</p>)}
  </div>;
}
function WorkStatus({ status }: { status: JobStatus }) {
  return <span className={`badge tone-${tones[status]}`}>{labels[status]}</span>;
}
function WorkTime({ value, splitDate = false }: { value: number; splitDate?: boolean }) {
  const iso = new Date(value).toISOString();
  if (!splitDate) return <time dateTime={iso}>{officeTimestamp.format(value)}</time>;
  const parts = officeTimestamp.formatToParts(value);
  const hour = parts.findIndex(part => part.type === "hour");
  const date = parts.slice(0,hour).map(part => part.value).join("").trim();
  const clock = parts.slice(hour).map(part => part.value).join("");
  return <time dateTime={iso} className="team-work-moment">
    <span>{date}</span>{" "}<b>{clock}</b>
  </time>;
}
function StartTime({ work, splitDate = false }: { work: Work; splitDate?: boolean }) {
  return work.startedAt != null ? <WorkTime value={work.startedAt} splitDate={splitDate}/> : <>
    <span className={splitDate ? "muted" : undefined}>
      {work.status === "queued" ? "시작 전" : splitDate ? "미기록" : "시작 시각 미기록"}
    </span>
    {work.assignedAt != null && <small className={splitDate ? "team-work-assignment-time" : undefined}>
      배정 <WorkTime value={work.assignedAt}/>
    </small>}
  </>;
}
