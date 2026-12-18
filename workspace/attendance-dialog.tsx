"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  attendanceDays, easternDateTime, type AttendanceRule, type AttendanceTarget, type ScheduleDraft,
} from "./attendance";
import { AttendanceOverview } from "./attendance-overview";
import type { Room } from "./team-floor";
import type { AttendanceControls } from "./use-attendance";

export type AttendanceSubject = AttendanceTarget & { name: string; room?: string };

type AttendanceDialogProps = {
  controls: AttendanceControls;
  onClose: () => void;
} & ({ subject: AttendanceSubject; rooms?: never } | { subject?: never; rooms: Room[] });

export function AttendanceDialog({ subject, rooms, controls, onClose }: AttendanceDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [scheduledOnly, setScheduledOnly] = useState(false);
  const [picked, setPicked] = useState<AttendanceSubject | null>(null);
  const returnFocus = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);

  const selection = subject ?? picked;
  useEffect(() => {
    if (!returnFocus.current) return;
    returnFocus.current = false;
    heading.current?.focus();
  }, [selection]);

  function select(next: AttendanceSubject | null) {
    returnFocus.current = true;
    setPicked(next);
    dialog.current?.scrollTo(0, 0);
  }

  return <dialog ref={dialog} className={`fp-delete-dialog attendance-dialog${rooms && !picked ? " attendance-dialog-overview" : ""}`} aria-labelledby={title}
    onClose={onClose} onClick={event => event.stopPropagation()}>
    <header className="attendance-header">
      <h2 id={title} ref={heading} tabIndex={-1}>
        {selection ? `${selection.name} 출퇴근 예약` : "부서·직원 출퇴근"}
      </h2>
      <div className="attendance-header-actions">
        {picked && <button type="button" className="btn-s" disabled={controls.busy} onClick={() => select(null)}>예약 목록</button>}
        <button type="button" className="btn-s" onClick={() => dialog.current?.close()}>닫기</button>
      </div>
    </header>
    {rooms && !picked && (controls.ready
      ? <AttendanceOverview rooms={rooms} records={controls.records} onPick={select}
        scheduledOnly={scheduledOnly} onFilterChange={setScheduledOnly}/>
      : !controls.error && <p role="status">출퇴근 예약 불러오는 중…</p>)}
    {selection && <AttendanceSettings key={targetKey(selection)} subject={selection} controls={controls}/>}
    {controls.error && <p role="alert">{controls.error}</p>}
  </dialog>;
}

function targetKey(target: AttendanceSubject) {
  return target.scope + ":" + target.id;
}

function AttendanceSettings({ subject, controls }: { subject: AttendanceSubject; controls: AttendanceControls }) {
  const { scope, id, room } = subject;
  const current = controls.records.find(item => item.scope === scope && item.id === id);
  const personal = scope === "agent";
  const on = (personal ? controls.state.agents[id] ?? controls.state.rooms[room ?? ""] : controls.state.rooms[id])
    ?? controls.state.all ?? false;
  const [notice, setNotice] = useState("");
  const change = async (input: Parameters<AttendanceControls["change"]>[0], message: string) => {
    setNotice("");
    if (await controls.change(input)) setNotice(message);
  };
  const disabled = !controls.ready || controls.busy;

  return <>
    <p>동부 시간 (토론토) · {personal ? "개인 일정이 부서 일정보다 우선해요." : "개인 출퇴근 설정이 있는 직원은 해당 설정을 따라요."}</p>
    <div className="pxw-row">
      <strong>{!controls.ready ? "상태 불러오는 중" : on ? "출근 중" : "퇴근 상태"}</strong>
      <button type="button" className="btn-s primary" disabled={disabled} onClick={() => void change(
        { scope, id, action: "manual", on: true }, "출근을 적용했어요."
      )}>지금 출근</button>
      <button type="button" className="btn-s" disabled={disabled} onClick={() => void change(
        { scope, id, action: "manual", on: false }, "퇴근을 적용했어요."
      )}>지금 퇴근</button>
      {current?.manual && <button type="button" className="btn-s" disabled={disabled} onClick={() => void change(
        { scope, id, action: "inherit" }, "즉시 출퇴근 설정을 해제했어요."
      )}>즉시 설정 해제</button>}
    </div>
    {controls.ready && <div className="attendance-schedules">
      {(["in", "out"] as const).map(slot => <ScheduleForm key={slot + (current?.[slot]?.savedAt ?? "")}
        label={slot === "in" ? "출근 예약" : "퇴근 예약"} rule={current?.[slot]} disabled={disabled}
        save={rule => change({ scope, id, action: "schedule", slot, rule },
          rule ? "예약을 저장했어요." : "예약을 삭제했어요.")}/>)}
    </div>}
    {notice && <p role="status">{notice}</p>}
  </>;
}

function ScheduleForm({ label, rule, disabled, save }: {
  label: string;
  rule?: AttendanceRule;
  disabled: boolean;
  save: (draft: ScheduleDraft | null) => Promise<void>;
}) {
  const [kind, setKind] = useState<ScheduleDraft["kind"]>(rule?.kind ?? "once");
  const [local, setLocal] = useState(rule?.kind === "once" ? rule.local : "");
  const [time, setTime] = useState(rule?.kind === "weekly" ? rule.time : "");
  const [days, setDays] = useState(rule?.kind === "weekly" ? rule.days : [1, 2, 3, 4, 5]);
  const hasRun = rule?.kind === "once" && (rule.at ?? Infinity) <= Date.now();
  const formId = useId();
  function submit(event: FormEvent) {
    event.preventDefault();
    void save(kind === "once" ? { kind, local } : { kind, time, days });
  }
  return <form onSubmit={submit}>
    <fieldset className="pxw-box" disabled={disabled}>
      <legend>{label}</legend>
      <label htmlFor={formId + "-kind"}>예약 방식</label>
      <select id={formId + "-kind"} className="pxw-input" value={kind}
        onChange={event => setKind(event.target.value as ScheduleDraft["kind"])}>
        <option value="once">1회</option>
        <option value="weekly">요일 반복</option>
      </select>
      {kind === "once" ? <label>
        날짜와 시각
        <input type="datetime-local" className="pxw-input" required value={local}
          onChange={event => setLocal(event.target.value)}/>
      </label> : <>
        <div className="attendance-days" role="group" aria-label="반복 요일">
          {attendanceDays.map((day, index) => <label key={day}>
            <input type="checkbox" checked={days.includes(index)}
              onChange={event => setDays(event.target.checked ? [...days, index] : days.filter(d => d !== index))}/>
            {day}
          </label>)}
        </div>
        <label>시각 <input type="time" className="pxw-input" required value={time} onChange={event => setTime(event.target.value)}/></label>
      </>}
      <div className="pxw-row">
        <button type="submit" className="btn-s primary" disabled={kind === "weekly" ? !days.length || !time : !local}>저장</button>
        {rule && <button type="button" className="btn-s" onClick={() => void save(null)}>예약 삭제</button>}
      </div>
      {rule && <small>{rule.kind === "once" ? `${hasRun ? "적용됨" : "예정"} · ${easternDateTime(rule.at!).replace("T", " ")} ET`
        : `저장됨 · ${rule.days.map(day => attendanceDays[day]).join(" · ")}요일 ${rule.time} ET`}</small>}
    </fieldset>
  </form>;
}
