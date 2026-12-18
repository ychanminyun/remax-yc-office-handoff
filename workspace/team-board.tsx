"use client";

// 사무실 — 팀 계정(/team)과 관리자(관리자 홈 · /agents/[id]) 모두 이 화면을 씀
// 숫자 요약 · 팀 사무실 라이브(출근시키기 · 일시정지 · 더보기) · 채팅함 · 부서 데스크(대표실 = 결재함) · 남긴 메모

import {OfficeDispatch} from "./office-dispatch";
import {reviewer} from "./direct-office";
import Link from "next/link";
import { isContentTeam } from "../app/street/district";
import { easternDateTime, workTimerToday, workTimerElapsed, type WorkTimer } from "./attendance";
import { jobStatuses, type OfficeJob, type OfficeJobSummary } from "./office-management";
import { useManagementData } from "./use-office-management";
import { officeInfo } from "./team-directory";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {usePathname,useSearchParams} from "next/navigation";
import { OfficeDashboard } from "./office-dashboard";
import type { AgentStatusQuestion } from "./office-agent-profile";
import { OfficeApprovalPanels, useOfficeApprovalSummary } from "./office-approval-summary";
import { BlockGrid, type BlockDef } from "./block-grid";
import { officePageHref, type OfficeBoardView, type OfficeWindowKind } from "./office-windows";
import { timeAgo, useOrg, type LogItem, type OrgTask, type TeamId, type TeamNote } from "./org";
import { Kpis, StatusChip } from "./org-ui";
import { TeamAutomation } from "./team-auto";
import { TeamChat } from "./team-chat";
import { DepartmentApprovalInbox, DepartmentDesks, DepartmentHierarchy, FloorPlan, RoomCreationDialog, useTeamOffice } from "./team-office";
import { useOffice } from "./store";
import { OfficeLounge } from "./office-lounge-panel";
import { PublishingCalendar } from "./publishing-calendar";
import { Panel } from "./ui";
import "./team-office.css";

const LIVE_TASK_GROUPS = [
  { id: "running", label: "진행", statuses: ["run"] },
  { id: "scheduled", label: "예약", statuses: ["sched"] },
  { id: "blocked", label: "막힘", statuses: ["blocked"] },
  { id: "review", label: "검수 · 승인 대기", statuses: ["review", "approval"] },
] as const;

function OfficeWorkTimer({ timer, ready, checkedIn }: { timer: WorkTimer | null; ready: boolean; checkedIn: boolean }) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    refresh();
    const tick = window.setInterval(refresh, 250);
    return () => window.clearInterval(tick);
  }, []);
  const today = now ? workTimerToday(timer, now) : null;
  const seconds = today ? Math.floor(workTimerElapsed(today, now) / 1000) : 0;
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(unit => String(unit).padStart(2, "0")).join(":");
  const status = !ready ? "확인 중" : !today ? "출근 대기" : !checkedIn ? "퇴근"
    : today.startedAt === null ? "일시정지" : "근무 중";
  return <div className="tb-office-clock" role="group" aria-label="출근 타이머">
    <span>출근 타이머</span>
    <time role="timer" dateTime={`PT${seconds}S`} title="오늘 누적 근무 시간 (시:분:초)">{time}</time>
    <span role="status">{status}</span>
  </div>;
}

type LiveGroup = (typeof LIVE_TASK_GROUPS)[number];

function LiveTaskWidget({ group, tasks, agentName, admin }: {
  group: LiveGroup; tasks: OrgTask[]; agentName: (id: string) => string; admin: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  return <div className="live-task-summary">
    <Kpis items={[{
      label: group.label, value: tasks.length,
      tone: group.id === "blocked" && tasks.length > 0 ? "bad" : undefined,
      action: { onClick: () => setExpanded(!expanded), expanded, controls: listId },
    }]}/>
    <section id={listId} hidden={!expanded} aria-labelledby={`${listId}-title`}>
      {expanded && <Panel title={<span id={`${listId}-title`}>{group.label} 업무</span>}>
        {tasks.length > 0 ? <ul className="live-task-list">
          {tasks.map(task => {
            const row = <><b>{task.title}</b><StatusChip status={task.status}/>
              <span className="live-task-meta muted">{agentName(task.agentId)} · {task.reason ?? task.next}</span></>;
            return <li key={task.id}>{admin
              ? <Link className="live-task-link" href={`/tasks/${encodeURIComponent(task.id)}`}>{row}</Link>
              : <div className="live-task-link">{row}</div>}</li>;
          })}
        </ul> : <p className="muted live-task-empty">이 상태의 업무가 없어요.</p>}
      </Panel>}
    </section>
  </div>;
}

function LiveActivity({ jobs, logs, limit = 12 }: { jobs: OfficeJob[]; logs: LogItem[]; limit?: number }) {
  const records = [
    ...logs.map(log => ({ id: log.id, at: log.at, text: log.text })),
    ...jobs.flatMap(job => [
      { id: job.id, at: job.assignedAt, text: `${job.agentName} · 업무 배정 · ${job.prompt}` },
      ...(job.closedAt ? [{ id: job.id + "-closed", at: job.closedAt,
        text: `${job.agentName} · ${jobStatuses[job.status]} · ${job.prompt}` }] : []),
    ]),
  ].sort((a,b) => b.at - a.at).slice(0, limit);
  return <Panel title="실시간 기록">
    {records.length ? <ul className="tb-activity">{records.map(record => <li key={record.id}>
      <time className="muted" dateTime={new Date(record.at).toISOString()}>{easternDateTime(record.at).slice(11,16)}</time>
      <span>{record.text}</span>
    </li>)}</ul> : <p className="muted live-task-empty">오늘 기록된 활동이 없어요.</p>}
  </Panel>;
}

function OfficeNotes({ team, notes }: { team: TeamId; notes: TeamNote[] }) {
  const { editNote, deleteNote } = useOrg();
  const [action, setAction] = useState<{ id: string; kind: "edit" | "delete" } | null>(null);
  const [draft, setDraft] = useState("");
  return <Panel title="남긴 메모">
    <ul className="tb-notes">
      {notes.map(note => <li key={note.id}>
        {action?.id === note.id && action.kind === "edit" ? <form className="stack" onSubmit={event => {
          event.preventDefault();
          if (!draft.trim()) return;
          editNote(team, note.id, draft);
          setAction(null);
        }}>
          <label className="field"><span>메모 내용</span>
            <textarea rows={3} autoFocus required value={draft} onChange={event => setDraft(event.target.value)}/>
          </label>
          <div className="row">
            <button type="submit" className="btn-s primary" disabled={!draft.trim()}>메모 저장</button>
            <button type="button" className="btn-s" onClick={() => setAction(null)}>취소</button>
          </div>
        </form> : <div className="tb-note-row">
          <p><small className="muted">{timeAgo(note.at)}</small><span>{note.text}</span></p>
          {action?.id === note.id && action.kind === "delete" ? <div className="row">
            <button type="button" className="btn-s danger" onClick={() => { deleteNote(team, note.id); setAction(null); }}>메모 삭제 확인</button>
            <button type="button" className="btn-s" onClick={() => setAction(null)}>취소</button>
          </div> : <div className="row">
            <button type="button" className="btn-s sm" onClick={() => { setDraft(note.text); setAction({ id: note.id, kind: "edit" }); }}>수정</button>
            <button type="button" className="btn-s sm" onClick={() => setAction({ id: note.id, kind: "delete" })}>삭제</button>
          </div>}
        </div>}
      </li>)}
    </ul>
  </Panel>;
}

export function TeamOfficeBoard({ team, head, heroActions, controls, admin = false }: {
  team: TeamId; head?: ReactNode; heroActions?: ReactNode; controls?: ReactNode; admin?: boolean;
}) {
  const { state: org, agent, addNote } = useOrg();
  const a = agent(officeInfo(team).agentId);
  const office = useTeamOffice(team);
  const { now } = useOffice();
  const { setSel } = office;
  const params=useSearchParams();
  const path=usePathname();
  const hq = team === "hq";
  const linkedRoom = admin && hq && path === "/hq" ? params.get("room") : null;
  const canOpenLinkedRoom = office.visibleRooms.some(room => room.id === linkedRoom);
  const from=path==="/live"?"live":path?.startsWith("/agents/")?"agent":admin?"home":"team";
  const requestedView = params.get("view");
  const view: OfficeBoardView = requestedView === "dashboard" || requestedView === "lounge" ? requestedView : "office";
  const [loungeVisited, setLoungeVisited] = useState(view === "lounge");
  useEffect(() => {
    if (view === "lounge") setLoungeVisited(true);
  }, [view]);
  function showView(next: OfficeBoardView) {
    const url = new URL(window.location.href);
    if (next === "office") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    if (url.href !== window.location.href) window.history.pushState(window.history.state, "", url);
  }
  const navigate = (kind: OfficeWindowKind, agent?: string, dashboard = false) => {
    if (kind === "lounge") showView("lounge");
    else window.location.assign(officePageHref(team, admin, kind, { from, agent, dashboard }));
  };

  const rooms = office.rooms;
  const floorRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const [desksElement, setDesksElement] = useState<HTMLDivElement | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [roomCreation, setRoomCreation] = useState<"cell" | "department" | null>(null);
  const addCell = () => setRoomCreation("cell");
  const addDepartment = () => setRoomCreation("department");
  const [note, setNote] = useState("");
  const [talk, setTalk] = useState<string | null>(params.get("talk"));
  const chatRef = useRef<HTMLDivElement>(null);
  const [statusQuestion, setStatusQuestion] = useState<AgentStatusQuestion>();
  const approvalSummary = useOfficeApprovalSummary(team, admin);
  const inboxId = useId();
  // 평면도 · 직원 관리에서 직원을 고르면 채팅함에서 그 직원과 1:1 대화
  const talkTo = (id: string | null) => {
    setTalk(id);
    if (!id) return;
    chatRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const scrollToDesks = useCallback(() => {
    desksElement?.focus({ preventScroll: true });
    desksElement?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  }, [desksElement]);
  const pick = (id: string) => {
    setSel(id);
    scrollToDesks();
  };
  useEffect(() => {
    if (!linkedRoom || !canOpenLinkedRoom || !desksElement) return;
    setSel(linkedRoom);
    let timer = 0;
    function scheduleScroll() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        observer.disconnect();
        scrollToDesks();
      }, 220);
    }
    // The saved office grid repositions the desk panel after measuring its content.
    const observer = new ResizeObserver(scheduleScroll);
    observer.observe(desksElement.closest(".bg-area") ?? desksElement);
    scheduleScroll();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [linkedRoom, canOpenLinkedRoom, desksElement, setSel, scrollToDesks]);
  const liveTitle = isContentTeam(team) ? "라이브" : `${hq ? "관리자" : officeInfo(team).label} 사무실 - 라이브`;
  const localOfficeTime = easternDateTime(now);
  const today = localOfficeTime.slice(0, 10);
  const { data: activity } = useManagementData<{ items: OfficeJob[]; summary?: OfficeJobSummary[] }>("office-jobs", {
    team, period: today, summary: "1",
  });
  const { data: activeJobs } = useManagementData<{ items: OfficeJob[] }>("office-jobs", { team, active: "1" });
  const activeWork = useMemo(() => {
    const byAgent = new Map<string, string>();
    for (const job of activeJobs?.items ?? []) {
      if(job.bridge){
        const task=job.prompt.replace(/\s+/g," ").slice(0,65);
        if(job.status==="running")byAgent.set(job.agent,"작성 중 · "+task);
        if(job.status==="team_review"){
          byAgent.set(job.agent,"검토 요청 · "+task);
          const lead=reviewer(rooms,job.agent);
          if(lead)byAgent.set(lead.id,"팀장 검토 · "+task);
        }
        if(job.status==="awaiting_approval"&&!byAgent.has(job.agent))byAgent.set(job.agent,"결재 대기 · "+task);
        if(job.status==="queued"&&!byAgent.has(job.agent))byAgent.set(job.agent,"실행 대기 · "+task);
        if(job.status==="needs_input"&&!byAgent.has(job.agent))byAgent.set(job.agent,"수정 필요 · "+task);
        continue;
      }
      if (job.status === "queued" || job.status === "completed" || job.status === "canceled"
        || job.status === "human_approved" || byAgent.has(job.agent)) continue;
      const task = (job.assignment.trim() || job.prompt).replace(/\s+/g, " ").trim().slice(0,180);
      if (task) byAgent.set(job.agent, (job.status === "running" ? "작업 중" : jobStatuses[job.status]) + " · " + task);
    }
    for(const j of activity?.items??[]){
      if(!j.bridge||!j.closedAt||now-j.closedAt>16000)continue;
      const lead=reviewer(rooms,j.agent);
      for(const id of [j.agent,lead?.id])if(id&&!byAgent.has(id))byAgent.set(id,(j.status==="canceled"?"업무 취소":"업무 완료")+" · "+j.agentName);
    }
    return byAgent;
  }, [activeJobs,activity,rooms,now]);
  if (!a && !hq) return null;

  // 관리자 사무실은 모든 팀 업무를 한꺼번에 봐요
  const live = org.tasks.filter((t) => (hq || t.agentId === a?.id) && !t.held);
  const notes = org.notes.filter(note => note.team === team);
  const departmentRooms = hq
    ? office.visibleRooms.filter(room => room.id !== "yt" && room.id !== "kr")
    : office.visibleRooms;
  const widgets: BlockDef[] = LIVE_TASK_GROUPS.map((group, index) => ({
    id: group.id, title: group.label, box: { x: index * 3, y: 0, w: 3, h: 3 }, auto: true,
    node: <LiveTaskWidget group={group} tasks={live.filter(task => group.statuses.some(status => task.status === status))}
      agentName={id => agent(id)?.name ?? id} admin={admin}/>,
  }));
  widgets.push(
    {
      id: "hierarchy", title: "조직도 · 부서 · 데스크", auto: "page", box: { x: 0, y: 3, w: 12, h: 16 },
      node: <DepartmentDesks office={office} roomChoices={departmentRooms} onOpen={navigate} inboxId={inboxId} onAddDepartment={addDepartment}
        detailsRef={setDesksElement}
        hierarchy={<Panel title="조직도" className="department-hierarchy-panel"
          action={<button type="button" className="btn-s" onClick={addCell}>+ 부서 추가</button>}>
          <DepartmentHierarchy team={team} rooms={departmentRooms} selected={office.sel} onPick={pick}/>
        </Panel>}/>,
    },
    {
      id: "publishing", title: "캘린더", auto: true, box: { x: 0, y: 19, w: 12, h: 12 },
      node: <PublishingCalendar team={team} admin={admin} rooms={office.visibleRooms}/>,
    },
    {
      id: "inbox", title: "결재함", auto: true, box: { x: 0, y: 40, w: 12, h: 15 },
      node: <DepartmentApprovalInbox summary={approvalSummary} office={office} id={inboxId}/>,
    },
  );
  const todayLogs = org.log.filter(log => easternDateTime(log.at).startsWith(today) && (hq || log.who === officeInfo(team).label));
  const activityPanel = <LiveActivity jobs={activity?.items ?? []} logs={todayLogs}/>;
  widgets.push({
    id: "activity", title: "실시간 기록", auto: true, box: { x: 0, y: 55, w: 12, h: 6 },
    node: activityPanel,
  }, {
    id: "automation", title: "자동화 진행 상황", auto: true, box: { x: 0, y: 61, w: 12, h: 6 },
    node: <TeamAutomation team={team}/>,
  });
  if (notes.length) widgets.push({
    id: "notes", title: "남긴 메모", auto: true, box: { x: 0, y: 67, w: 12, h: 4 },
    node: <OfficeNotes team={team} notes={notes}/>,
  });

  return (
    <>
      <OfficeDashboard key={team} admin={admin} team={team} tasks={live} office={office} activity={activity?.items ?? []}
        activityPanel={activityPanel} approvalSummary={approvalSummary} legacy={path === "/live"}
        onAsk={question => { setTalk(null); setStatusQuestion(question); }}
        onOffice={target => {
          if (target === "chat") chatRef.current?.focus({ preventScroll: true });
          (target === "chat" ? chatRef : target === "start" ? heroRef : floorRef).current?.scrollIntoView({ block: "start" });
        }}
        view={view} onView={showView} resultsHref={officePageHref(team, admin, "results", { from, dashboard: true })}
        intro={<>
          {path === "/live" ? head : <section ref={heroRef} className={heroActions ? "tb-office-hero has-actions" : "tb-office-hero"}>
            <div className="tb-office-intro">{head}</div>
            <OfficeWorkTimer ready={office.attendanceControls.ready} timer={office.attendanceControls.timer ?? null}
              checkedIn={office.attendance.all === true}/>
            {heroActions && <div className="tb-office-hero-actions" role="group" aria-label="팀 업무 바로가기">
              {heroActions}
            </div>}
          </section>}
          {controls}
          {!admin && !isContentTeam(team) && <Link className="btn-s street-return" href="/">거리 보기</Link>}
        </>}
      />
      {(view === "lounge" || loungeVisited) && <div className="tb-lounge" hidden={view !== "lounge"}>
        <OfficeLounge office={office} visible={view === "lounge"}/>
      </div>}
      <div className="tb-office-content" hidden={view === "lounge" || (view === "dashboard" && path !== "/live")}>
      <div className="tb-fixed">
        <div ref={floorRef} className="tb-live"><Panel title={liveTitle}>
          <OfficeDispatch key={team} team={team} rooms={rooms} jobs={activity?.items??[]}/>
          <FloorPlan rooms={rooms} onChange={office.saveRooms} sel={office.sel} onPick={pick} replay={office.replay} teamLabel={officeInfo(team).label}
            jobSummary={activity?.summary} activeWork={activeWork} office={office} onOpen={navigate} onAgent={talkTo}
            onAddRoom={addCell}/>
        </Panel></div>
        <div className="tb-office-sidebar">
          <div ref={chatRef} className="tb-chat" tabIndex={-1}>
            <TeamChat statusQuestion={statusQuestion} team={team} rooms={rooms} onOpenRoom={pick} onSettings={() => navigate("ceo")} talkWith={talk} onTalk={talkTo} onAssign={office.updateAgent} onProfile={id=>navigate("profile",id)} onRoomPatch={office.patchRoom}/>
          </div>
          <OfficeApprovalPanels summary={approvalSummary}/>
          <LiveActivity jobs={activity?.items ?? []} logs={todayLogs} limit={5}/>
        </div>
      </div>
      <BlockGrid key={team} home team={team} storeKey={`${admin && !hq ? "admin:" : ""}${team}:board-v2`} label="홈" blocks={widgets}/>
      <div className="tb-actions">
        <button className="btn-s" onClick={() => setNoteOpen((v) => !v)}>
          + 업무 메모 남기기
        </button>
      </div>
      {noteOpen && (
        <Panel title="업무 메모">
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              addNote(team, note);
              setNote("");
              setNoteOpen(false);
            }}
          >
            <label className="field">
              <span>이 팀 업무에 남길 메모</span>
              <input autoFocus required value={note} onChange={(e) => setNote(e.target.value)} placeholder="B-roll 야경 컷 2개 추가 필요" />
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn-s ghost" onClick={() => setNoteOpen(false)}>
                취소
              </button>
              <button type="submit" className="btn-s primary" disabled={!note.trim()}>
                남기기
              </button>
            </div>
          </form>
        </Panel>
      )}
      </div>
      {roomCreation && <RoomCreationDialog key={`${team}-${roomCreation}`} office={office}
        departmentOnly={roomCreation === "department"} onClose={() => setRoomCreation(null)}/>}
    </>
  );
}
