"use client";

import Link from "next/link";
import { agentAttendance, nextAttendance } from "./attendance";
import { officeTimestamp, jobStatuses, type OfficeJob } from "./office-management";
import { FRAME, looksFor, sheetUrl } from "./office-art";
import { OfficeApprovalPanels, type OfficeApprovalSummary } from "./office-approval-summary";
import { OfficeAgentProfile, type AgentStatusQuestion } from "./office-agent-profile";
import { EditableOfficeName } from "./office-display-name";
import { useManagementData } from "./use-office-management";
import { useOffice } from "./store";
import { officeInfo, type OfficeId } from "./team-directory";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Panel } from "./ui";
import { loungeRoom } from "./team-floor";
import type { OfficeBoardView } from "./office-windows";
import type { TeamOffice } from "./team-office";
import { STATUS_LABEL,  type OrgTask, type TeamId } from "./org";

export function OfficeDashboard({admin,team,tasks,office,activity,activityPanel,approvalSummary,onOffice,onAsk,view,onView,resultsHref,intro,legacy}:{
  team:TeamId; tasks:OrgTask[]; office:TeamOffice; activity:OfficeJob[]; onOffice:(target: "start" | "floor" | "chat")=>void; view:OfficeBoardView; onView:(view:OfficeBoardView)=>void; intro:ReactNode; legacy:boolean; activityPanel:ReactNode;
  approvalSummary: OfficeApprovalSummary; onAsk: (question: AgentStatusQuestion) => void;
  admin:boolean;
  resultsHref:string;
}) {
  const open = view === "dashboard";
  const { now } = useOffice();
  const rooms = office.visibleRooms;
  const departments = rooms.filter(room => room.kind === "desks");
  const staff = departments.flatMap(room => room.agents.map(agent => ({ agent, room })));
  const { data: outputs } = useManagementData<{ items: OfficeJob[] }>("office-jobs", { team:team === "hq" ? "all" : team, results:"1" }, open);
  const [staffFilter, setStaffFilter] = useState("all");
  const staffLabels = { all:"전체", working:"진행 중", done:"완료", pending:"승인 대기", setup:"연동 대기" } as const;
  const staffRows = staff.map(({ agent, room }) => {
    const jobs = activity.filter(job => job.agent === agent.id);
    const current = jobs.find(job => job.status === "running")
      ?? jobs.find(job => job.status === "team_review" || job.status === "awaiting_approval");
    const status: Exclude<keyof typeof staffLabels, "all"> | "idle" = current
      ? current.status === "awaiting_approval" ? "pending" : "working"
      : agent.status === "approval" ? "pending" : agent.status === "run" ? "working"
      : jobs.some(job => job.status === "completed" || job.status === "human_approved") ? "done" : agent.status === "setup" ? "setup" : "idle";
    return { agent, room, status, task: current?.assignment || current?.prompt || agent.log || agent.role };
  });
  const visibleStaff = staffRows.filter(row => staffFilter === "all" || row.status === staffFilter);
  const next = office.attendanceControls.records.flatMap(record => {
    const pending = nextAttendance(record, now);
    if (!pending) return [];
    return [{ ...pending, name: record.scope === "room" ? departments.find(room => room.id === record.id)?.name
      : record.scope === "agent" ? staff.find(({agent}) => agent.id === record.id)?.agent.name : officeInfo(team).label }];
  }).filter(row => row.name).sort((a,b) => a.at-b.at)[0];
  const { pending, approved, agentWaiting, agentTitle, humanTitle, agentCount, humanCount } = approvalSummary;
  const [metric,setMetric] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const profile = staff.find(({agent}) => agent.id === profileId);
  const finished = activity.filter(job => job.status === "completed" || job.status === "human_approved");
  const working = staffRows.filter(row => row.status === "working");
  const waiting = staffRows.filter(row => row.status === "setup");
  const counters = [
    { id:"staff", label:"직원", rows:staff.map(({agent,room}) => ({title:agent.name,detail:room.name})) },
    { id:"done", label:"완료", rows:finished.map(job => ({title:job.prompt,detail:job.agentName})) },
    { id:"working", label:"진행 중", rows:working.map(({agent,room}) => ({title:agent.name,detail:agent.log || room.name})) },
    { id:"pending", label:team === "hq" ? "대표 확인" : "결재 대기", value:agentCount,
      rows:[...agentWaiting.map(item => ({title:item.title,detail:item.sender})), ...pending.map(item => ({title:item.title,detail:item.who}))] },
    { id:"setup", label:"연동 대기", rows:waiting.map(({agent,room}) => ({title:agent.name,detail:room.name})) },
  ];
  const selected = counters.find(counter => counter.id === metric);
  const results = [
    ...(outputs?.items ?? []).map(job => ({
      id:"job-" + job.id, title:job.prompt, owner:officeInfo(job.team as OfficeId).label, status:jobStatuses[job.status], detail:job.result ?? "",
    })),
    ...approved.map(item => ({
      id:"card-" + item.id, title:item.title, owner:item.who, status:item.status === "toPublish" ? "게시 대기" : "승인 완료", detail:item.body,
    })),
  ];
  const orderedDepartments = [...departments].sort((a, b) => Number(Boolean(a.final)) - Number(Boolean(b.final)) || (a.stage ?? 1) - (b.stage ?? 1));
  const progress = [
    ...tasks.map(task => ({id:task.id,title:task.title,status:task.status,detail:task.reason || task.steps[task.step] || task.next})),
    ...rooms.flatMap(room => room.agents.filter(agent => agent.log && (agent.status === "run" || agent.status === "approval")).map(agent => ({
      id:"desk-" + agent.id, title:agent.log, status:agent.status === "run" ? "run" as const : "approval" as const, detail:room.name + " · " + agent.name,
    }))),
  ];
  const scrollingToOffice = useRef<"start" | "floor" | "chat" | null>(null);
  const viewBar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (view === "lounge") viewBar.current?.scrollIntoView({ block: "nearest" });
  }, [view]);
  useEffect(() => {
    const target = scrollingToOffice.current;
    if (view === "office" && target) {
      scrollingToOffice.current = null;
      onOffice(target);
    }
  }, [view, onOffice]);
  return <>
    {legacy && intro}
    <header ref={viewBar} className={`od od-bar ${legacy ? "" : "od-bar-primary"}`}>
      <div className="od-id"><EditableOfficeName team={team}/></div>
      <nav aria-label="사무실 바로가기">
        <button type="button" aria-expanded={open} onClick={() => onView("dashboard")}>대시보드</button>
        <button type="button" aria-current={view === "office" ? "page" : undefined} onClick={()=>{
          if (view !== "office") {
            scrollingToOffice.current = "floor";
            onView("office");
          } else onOffice("floor");
        }}>사무실</button>
        {(loungeRoom(rooms) || view === "lounge") && <button type="button"
          aria-current={view === "lounge" ? "page" : undefined} onClick={() => onView("lounge")}>라운지</button>}
        {admin && <Link href="/">거리 보기</Link>}
      </nav>
    </header>
    {!legacy && view === "office" && intro}
    {open && <section className="od-dashboard" aria-label={officeInfo(team).label + " 대시보드"}>
      {!legacy && <div className="od-dashboard-action">
        <button type="button" className="btn-s primary" disabled={!office.attendanceControls.ready || office.attendanceControls.busy}
          onClick={() => {
            scrollingToOffice.current = "start";
            onView("office");
            void office.clockIn();
          }}>오늘 업무 시작하기</button>
      </div>}
      <div className="od-metrics" role="group" aria-label="대시보드 지표">
        {counters.map(counter => <button key={counter.id} aria-expanded={metric === counter.id}
          onClick={() => setMetric(metric === counter.id ? null : counter.id)}>
          <span>{counter.label}</span><strong>{counter.value ?? counter.rows.length}</strong>
        </button>)}
      </div>
      {selected && <Panel title={selected.label + " 상세"} className="od-metric-detail">
        {selected.rows.length ? <ul>{selected.rows.map((row, index) =>
          <li key={index}><b>{row.title}</b><span>{row.detail}</span></li>)}</ul> : <p>해당하는 항목이 없어요.</p>}
      </Panel>}
      <div className="od-columns">
        <div className="od-stack">
        <Panel title="자동화 진행" className="od-automation">
          <div className="od-schedule">
            <div>
              <small>다음 실행</small>
              <strong>{next ? officeTimestamp.format(next.at) : "등록된 출퇴근 일정 없음"}</strong>
              {next && <span>{next.name} · {next.slot === "in" ? "출근" : "퇴근"}</span>}
            </div>
            {next && <span className="od-schedule-indicator">ON</span>}
          </div>
          <ol className="od-stage-list">
            {orderedDepartments.map((room, index) => {
              const jobs = activity.filter(job => room.agents.some(agent => agent.id === job.agent));
              const done = jobs.filter(job => job.status === "completed" || job.status === "human_approved").length;
              return <li key={room.id}>
                <b aria-hidden="true">{String(index + 1).padStart(2,"0")}</b><strong>{room.name}</strong>
                <small>{jobs.length ? `완료 ${done}/${jobs.length}` : "배정 대기"}
                  <span className="od-stage-indicator" aria-hidden="true">{jobs.length && done === jobs.length ? "✓" : "·"}</span>
                </small>
              </li>;
            })}
          </ol>
        </Panel>
          <OfficeApprovalPanels summary={approvalSummary}/>
          <Panel title="비서 브리핑" className="od-secretary">
            <time dateTime={new Date(now).toISOString()}>{officeTimestamp.format(now)} · 현재</time>
            <h3>{team === "hq" ? "대표님, 현재 진행 상황이에요." : "현재 진행 상황이에요."}</h3>
            <ul>
              <li>진행 중 {working.length}명 · 완료 {finished.length}건</li>
              <li data-waiting={agentCount > 0}>대표실 결재 대기 {agentCount}건</li>
              <li data-waiting={humanCount > 0}>관리자 결재 대기 {humanCount}건</li>
              <li>연동 대기 에이전트 {waiting.length}명</li>
            </ul>
            <div className="od-priority"><b>먼저 확인할 결재</b><span>{agentTitle ?? humanTitle ?? "대기 중인 안건이 없어요."}</span></div>
          </Panel>
        </div>
        <div className="od-stack">
          <Panel title="팀 현황" className="od-team">
            <div className="od-team-header">
              <div>
                <p className="od-eyebrow">실시간</p>
                <h3>{departments.length}개 부서 · {staff.length}명 근무 현황</h3>
              </div>
              <div className="od-staff-filters" role="group" aria-label="팀 현황 필터">
                {Object.entries(staffLabels).map(([id,label]) => <button type="button" key={id}
                  aria-pressed={staffFilter === id} onClick={() => setStaffFilter(id)}>{label}</button>)}
              </div>
            </div>
            {visibleStaff.length ? <ul className="od-staff-grid">{visibleStaff.map(({agent,room,status,task}) => (
              <li key={agent.id}>
                <button type="button" className="od-staff-card" aria-haspopup="dialog" onClick={() => setProfileId(agent.id)} data-status={status}>
                  <span className="od-staff-dot" aria-hidden="true"/>
                  <span className="od-staff-avatar" aria-hidden="true">
                    <i style={{ width: FRAME.w, height: FRAME.h, backgroundImage: `url(${sheetUrl(looksFor(agent.id, agent.look))})` }}/>
                  </span>
                  <span className="od-staff-copy"><b>{agent.name} · {room.name}</b><small title={task}>{task}</small></span>
                  <span className="od-staff-pill">
                    {status === "idle" ? agentAttendance(office.attendance,room.id,agent.id) ? "대기" : "출근 전" : staffLabels[status]}
                  </span>
                </button>
              </li>
            ))}</ul> : <p className="muted">해당 상태의 직원이 없어요.</p>}
          </Panel>
          <div className="od od-body">
            <section className="od-progress"><h3>업무 진행 현황<small>{progress.length}건</small></h3>
              {!progress.length && <p>표시할 업무가 없어요.</p>}
              <ul>{progress.map(task => <li key={task.id}>
                <span className={"od-status od-" + task.status}>{STATUS_LABEL[task.status]}</span><div><b>{task.title}</b><small>{task.detail}</small></div>
              </li>)}</ul>
            </section>
          </div>
        </div>
      </div>
      <Panel title="결과물 보관함" className="od-results">
        <div className="od-results-heading">
          <p className="od-eyebrow">최근 결과물</p>
          <h3>결과물 창고</h3>
        </div>
        <div className="od-table-scroll">
          <table>
            <thead><tr><th scope="col">결과물</th><th scope="col">담당팀</th><th scope="col">상태</th><th scope="col">바로가기</th></tr></thead>
            <tbody>{results.length ? results.map(result => <tr key={result.id}>
              <th scope="row">{result.title}</th><td>{result.owner}</td>
              <td><span className="badge tone-ok">{result.status}</span></td>
              <td>{result.detail ? <details><summary>내용 보기</summary><pre>{result.detail}</pre></details>
                : <a href={resultsHref}>결과물 페이지</a>}</td>
            </tr>) : <tr><td colSpan={4} className="muted">저장된 결과물이 없어요.</td></tr>}</tbody>
          </table>
        </div>
      </Panel>
      {activityPanel}
      {profile && <OfficeAgentProfile key={profile.agent.id} office={office} agent={profile.agent} room={profile.room}
        onClose={() => setProfileId(null)} onAsk={question => {
          setProfileId(null);
          onAsk(question);
          scrollingToOffice.current = "chat";
          onView("office");
        }}/>}
    </section>}
  </>;
}
