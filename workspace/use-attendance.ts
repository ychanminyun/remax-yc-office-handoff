"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { inDemo, officeLocal, officeSession } from "../demo-view";
import { sharePreview } from "../share-preview";
import type { TeamId } from "./org";
import { teamApi } from "./team-directory";
import {
  attendanceRule, changeWorkTimer, effectiveAttendance, emptyAttendance, parseAttendanceChange, workTimerToday,
  type AttendanceChange, type AttendanceRecord, type AttendanceSnapshot, type WorkTimer,
} from "./attendance";

function demoSnapshot(team: TeamId, change?: AttendanceChange): AttendanceSnapshot {
  const key = "yc-attendance-rules:" + team;
  const timerKey = "yc-work-timer:" + team;
  const now = Date.now();
  const raw = officeSession.getItem("yc-clockin-v1:" + team);
  const legacy = raw === "1" || raw === "0" ? { all: raw === "1", rooms: {} }
    : raw ? JSON.parse(raw) : emptyAttendance;
  let records: AttendanceRecord[] = JSON.parse(officeLocal.getItem(key) ?? "[]");
  let timer = workTimerToday(JSON.parse(officeLocal.getItem(timerKey) ?? "null") as WorkTimer | null, now);
  if (change) {
    const input = parseAttendanceChange(change, now);
    if (!input) throw Error("미래의 동부 시간 또는 반복 요일과 시간을 확인해 주세요.");
    const { id, scope } = input;
    const existing = records.find(item => item.scope === scope && item.id === id);
    if (input.action !== "timer" || input.command === "start") {
      const record = { ...existing, id, scope };
      if (input.action === "timer") record.manual = { on: true, at: now };
      else if (input.action === "manual") record.manual = { on: input.on, at: now };
      else if (input.action === "inherit") delete record.manual;
      else if (input.rule) record[input.slot] = attendanceRule(input.rule, now);
      else delete record[input.slot];
      records = [...records.filter(item => item.scope !== scope || item.id !== id), record];
      officeLocal.setItem(key, JSON.stringify(records));
    }
    const command = input.action === "timer" ? input.command
      : input.action === "manual" && scope === "office" && !input.on ? "pause" : null;
    if (command && (command !== "resume" || existing?.manual?.on)) {
      timer = changeWorkTimer(timer, command, now);
      officeLocal.setItem(timerKey, JSON.stringify(timer));
    }
  }
  return { records, state: effectiveAttendance(records, now, { ...legacy, agents: {} }), timer };
}

const empty: AttendanceSnapshot = { records: [], state: emptyAttendance, timer: null };
export function useAttendance(team: TeamId) {
  const [loaded, setLoaded] = useState<{team: TeamId; snapshot: AttendanceSnapshot}>();
  const [failure, setFailure] = useState<{team: TeamId; message: string}>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);
  const route = "attendance?team=" + encodeURIComponent(team);

  const load = useCallback(async (change?: AttendanceChange) => {
    const request = ++generation.current;
    try {
      const next = sharePreview || inDemo() ? demoSnapshot(team, change)
        : await teamApi<AttendanceSnapshot>(route, change);
      if (request === generation.current) {
        setLoaded(current => current?.team === team && JSON.stringify(current.snapshot) === JSON.stringify(next)
          ? current : { team, snapshot: next });
        setFailure(undefined);
      }
      return true;
    } catch (error) {
      if (request === generation.current) {
        setFailure({team, message: error instanceof Error ? error.message : "출퇴근 상태를 저장할 수 없어요."});
      }
      return false;
    }
  }, [route, team]);

  useEffect(() => {
    const refresh = () => { if (!pending.current) void load(); };
    refresh();
    const timer = window.setInterval(refresh, 10_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ++generation.current;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const change = async (input: AttendanceChange) => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try { return await load(input); }
    finally { pending.current = false; setBusy(false); }
  };
  return {
    ...(loaded?.team === team ? loaded.snapshot : empty),
    ready: loaded?.team === team,
    error: failure?.team === team ? failure.message : "",
    busy,
    change,
  };
}
export type AttendanceControls = ReturnType<typeof useAttendance>;
