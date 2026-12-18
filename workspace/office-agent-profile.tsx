"use client";
import {AccessPanel} from "./access-panel";

import {OfficeDispatch} from "./office-dispatch";
import { useEffect, useId, useRef, useState } from "react";
import { agentAttendance } from "./attendance";
import { FRAME, looksFor, sheetUrl } from "./office-art";
import { jobStatuses, type OfficeJob } from "./office-management";
import { officeTabLabel } from "./team-directory";
import { DESK_LABEL, type FloorAgent, type Room } from "./team-floor";
import type { TeamOffice } from "./team-office";
import { useManagementData } from "./use-office-management";

export type AgentStatusQuestion = {
  id: string;
  agentName: string;
  roomName: string;
  reply: string;
  details: string[];
};

const taskTitle = (job: OfficeJob) => job.assignment.trim() || job.prompt;

export function OfficeAgentProfile({ office, agent, room, onClose, onAsk }: {
  office: TeamOffice; agent: FloorAgent; room: Room; onClose: () => void; onAsk: (question: AgentStatusQuestion) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draft, setDraft] = useState<Partial<Pick<FloorAgent, "name" | "role">> | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const { data, error, refresh } = useManagementData<{ items: OfficeJob[]; more?: boolean }>(
    "office-jobs", { team: office.team, agent: agent.id, active: "1" },
  );
  const jobs = data?.items ?? [];
  const current = jobs.filter(job => job.status === "running" || job.status === "team_review" || job.status === "awaiting_approval");
  const upcoming = jobs.filter(job => job.status === "queued" || job.status === "needs_input");
  const primary = current.find(job => job.status === "running") ?? current[0];
  const checkedIn = agentAttendance(office.attendance, room.id, agent.id);
  const workingFromDesk = checkedIn && (agent.status === "run" || agent.status === "approval");
  const status = primary ? jobStatuses[primary.status] : !checkedIn && office.attendanceControls.ready
    ? "출근 전" : upcoming[0]?.status === "needs_input" ? jobStatuses.needs_input : DESK_LABEL[agent.status];
  const schedule = agent.next && agent.next !== "진행 중" ? agent.next : "";
  const name = draft?.name ?? agent.name;
  const role = draft?.role ?? agent.role;

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  function ask() {
    const details = primary ? [`${jobStatuses[primary.status]} · ${taskTitle(primary)}`]
      : agent.log ? [`${workingFromDesk ? "지금 하는 일" : "최근 업무 기록"} · ${agent.log}`] : [];
    if (upcoming.length) {
      details.push(`대기 중인 업무 ${data?.more ? "최소 " : ""}${upcoming.length}건 · ${taskTitle(upcoming[0])}`);
    } else if (data && !data.more) {
      details.push("대기 중인 업무가 없어요.");
    }
    if (error) details.push("최신 업무 목록을 불러오지 못했어요.");
    if (schedule) details.push("등록된 일정 · " + schedule);
    dialog.current?.close();
    onAsk({ id: crypto.randomUUID(), agentName: agent.name, roomName: room.name, reply: `현재 상태는 ‘${status}’입니다.`, details });
  }

  return <dialog ref={dialog} className="office-profile-dialog" aria-labelledby={titleId} onClose={onClose}
    onCancel={event => { if (saving) event.preventDefault(); }}>
    <header className="panel-head">
      <h2 id={titleId}>직원 프로필</h2>
      <button type="button" className="btn-s sm" aria-label="프로필 닫기" disabled={saving} onClick={() => dialog.current?.close()}>×</button>
    </header>
    <div className="office-profile-content">
      <div className="office-profile-identity">
        <span className="office-profile-avatar od-staff-avatar" aria-hidden="true">
          <i style={{ width: FRAME.w, height: FRAME.h, backgroundImage: `url(${sheetUrl(looksFor(agent.id, agent.look))})` }}/>
        </span>
        <div>
          <span className="badge tone-warn">{status}</span>
          <h3>{agent.name}</h3>
          <p>{room.name} · {agent.lead ? "팀장" : "팀원"}</p>
          <p className="muted">{officeTabLabel(office.team)}</p>
        </div>
        {!draft && <button type="button" className="btn-s sm" disabled={!office.floorReady}
          onClick={() => { setSaveError(""); setDraft({}); }}>프로필 수정</button>}
      </div>
      {draft ? <form className="stack office-profile-edit" onSubmit={async event => {
        event.preventDefault();
        if (saving || !name.trim()) return;
        const changes: Partial<Pick<FloorAgent, "name" | "role">> = {};
        if (draft.name !== undefined) changes.name = name.trim();
        if (draft.role !== undefined) changes.role = role.trim();
        setSaving(true);
        setSaveError("");
        const failure = await office.saveAgentProfile(room.id, agent.id, changes);
        setSaving(false);
        if (failure) setSaveError(failure);
        else setDraft(null);
      }}>
        <label className="field"><span>직원 이름</span>
          <input autoFocus required maxLength={120} value={name} disabled={saving} onChange={event => setDraft({ ...draft, name: event.target.value })}/>
        </label>
        <label className="field"><span>맡은 일</span>
          <input maxLength={500} value={role} disabled={saving} onChange={event => setDraft({ ...draft, role: event.target.value })}/>
        </label>
        {saveError && <p role="alert">{saveError}</p>}
        <div className="row">
          <button type="submit" className="btn-s primary" disabled={saving || !name.trim()}>저장</button>
          <button type="button" className="btn-s" disabled={saving} onClick={() => setDraft(null)}>취소</button>
        </div>
      </form> : <section className="office-profile-section">
        <h4>맡은 일</h4>
        <p>{agent.role || "등록된 역할이 없어요."}</p>
      </section>}
      <AccessPanel team={office.team} agent={agent.id} name={agent.name}/>
      <OfficeDispatch team={office.team} rooms={office.rooms} jobs={jobs} agent={agent.id}/>
      <section className="office-profile-section current">
        <h4>지금 하는 일</h4>
        {current.length ? <WorkList items={current}/> : <p>{workingFromDesk && agent.log ? agent.log : "진행 중으로 기록된 업무가 없어요."}</p>}
        {!current.length && !workingFromDesk && agent.log && <p className="muted">최근 기록 · {agent.log}</p>}
      </section>
      <section className="office-profile-section">
        <h4>해야 할 일</h4>
        {!data && !error && <p role="status">업무 목록을 불러오는 중…</p>}
        {error && <div className="row"><p role="alert">{error}</p><button type="button" className="btn-s sm" onClick={() => void refresh()}>다시 불러오기</button></div>}
        {upcoming.length ? <WorkList items={upcoming}/> : data && !data.more && <p className="muted">대기 중인 업무가 없어요.</p>}
        {data?.more && <p className="muted">최근 배정된 업무 100건을 표시해요.</p>}
        {schedule && <p className="muted">등록된 일정 · {schedule}</p>}
      </section>
      {agent.line && <section className="office-profile-section"><h4>한마디</h4><p>{agent.line}</p></section>}
    </div>
    <footer className="office-profile-footer">
      <button type="button" className="btn-s primary" disabled={saving || (!data && !error)} onClick={ask}>지금 하는 일 물어보기</button>
    </footer>
  </dialog>;
}

function WorkList({ items }: { items: OfficeJob[] }) {
  return <ul className="office-profile-work">
    {items.map(job => <li key={job.id}>
      <span className="badge">{jobStatuses[job.status]}</span><span>{taskTitle(job)}</span>
    </li>)}
  </ul>;
}
