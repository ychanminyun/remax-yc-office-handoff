"use client";

import { useEffect, useId, useState } from "react";
import {
  attendanceDays, easternDateTime, nextAgentAttendance, nextAttendance,
  type AttendanceRecord, type AttendanceRule, type NextAttendance,
} from "./attendance";
import type { AttendanceSubject } from "./attendance-dialog";
import type { Room } from "./team-floor";

export function AttendanceOverview({ rooms, records, onPick, scheduledOnly, onFilterChange }: {
  rooms: Room[];
  records: AttendanceRecord[];
  onPick: (subject: AttendanceSubject) => void;
  scheduledOnly: boolean;
  onFilterChange: (checked: boolean) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 5_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const titleId = useId();
  const byTarget = new Map(records.map(record => [record.scope + ":" + record.id, record]));
  const groups = rooms.flatMap(room => {
    const record = byTarget.get("room:" + room.id);
    const showDepartment = !scheduledOnly || hasSchedule(record);
    const agents = room.agents.flatMap(agent => {
      const personal = byTarget.get("agent:" + agent.id);
      return !scheduledOnly || hasSchedule(personal) ? [{ agent, personal }] : [];
    });
    return showDepartment || agents.length ? [{ room, record, showDepartment, agents }] : [];
  });
  return <>
    <div className="attendance-overview-toolbar">
      <p id={titleId} className="attendance-overview-zone">토론토 동부 시간 (ET)</p>
      <label className="attendance-overview-filter">
        <input type="checkbox" checked={scheduledOnly} onChange={event => onFilterChange(event.target.checked)}/>
        예약 있는 대상만 보기
      </label>
    </div>
    {groups.length === 0 && <p role="status">저장된 출퇴근 예약이 없어요.</p>}
    <div className="attendance-overview" aria-describedby={titleId}>
      {groups.map(({ room, record, showDepartment, agents }) => {
        const next = nextAttendance(record, now);
        const department: AttendanceSubject = { scope: "room", id: room.id, name: room.name };
        return <section className="attendance-overview-group" key={room.id} aria-label={room.name}>
          <h3>{room.name}{room.hidden && <small>숨김</small>}</h3>
          <ul>
            {showDepartment && <ScheduleRow subject={department} record={record} next={next} now={now} onPick={onPick}/>}
            {agents.map(({ agent, personal }) => (
              <ScheduleRow key={agent.id} subject={{ scope: "agent", id: agent.id, name: agent.name, room: room.id }}
                record={personal} next={nextAgentAttendance(personal, next, now)} now={now} onPick={onPick}/>
            ))}
          </ul>
        </section>;
      })}
    </div>
  </>;
}

function hasSchedule(record?: AttendanceRecord) {
  return Boolean(record?.in || record?.out);
}

function ScheduleRow({ subject, record, next, now, onPick }: {
  subject: AttendanceSubject;
  record?: AttendanceRecord;
  next: NextAttendance | null;
  now: number;
  onPick: (subject: AttendanceSubject) => void;
}) {
  const name = subject.scope === "room" ? "부서 전체" : subject.name;
  return <li className="attendance-overview-row">
    <button type="button" className="btn-s" aria-label={`${subject.name} 출퇴근 예약 편집`} onClick={() => onPick(subject)}>{name}</button>
    <dl>
      <div><dt>출근 예약</dt><dd><RuleSummary rule={record?.in} now={now}/></dd></div>
      <div><dt>퇴근 예약</dt><dd><RuleSummary rule={record?.out} now={now}/></dd></div>
      <div className="attendance-overview-next">
        <dt>다음 적용</dt>
        <dd>{next ? <>
          <strong>{next.slot === "in" ? "출근" : "퇴근"}</strong>
          {next.inherited && <small> · 부서 일정</small>}
          <time dateTime={new Date(next.at).toISOString()}>{easternLabel(next.at)}</time>
        </> : "예정 없음"}</dd>
      </div>
    </dl>
  </li>;
}

function RuleSummary({ rule, now }: { rule?: AttendanceRule; now: number }) {
  if (!rule) return "미설정";
  if (rule.kind === "weekly") {
    return <><span>매주 {rule.days.map(day => attendanceDays[day]).join("·")}</span><strong>{rule.time}</strong></>;
  }
  return <>
    <span>1회{rule.at !== undefined && rule.at <= now ? " · 적용됨" : ""}</span>
    {rule.at !== undefined && <time dateTime={new Date(rule.at).toISOString()}>{easternLabel(rule.at)}</time>}
  </>;
}

function easternLabel(at: number) {
  return easternDateTime(at).replace("T", " ");
}
