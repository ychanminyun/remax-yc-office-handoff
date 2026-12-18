export const attendanceZone = "America/Toronto";
export const attendanceDays = ["일", "월", "화", "수", "목", "금", "토"];
export type AttendanceTarget = { scope: "office" | "room" | "agent"; id: string };
export type ScheduleDraft =
  | { kind: "once"; local: string }
  | { kind: "weekly"; days: number[]; time: string };
export type AttendanceRule = ScheduleDraft & { savedAt: number; at?: number };
type AttendanceEvent = { on: boolean; at: number };
export type AttendanceRecord = AttendanceTarget & {
  manual?: AttendanceEvent;
  in?: AttendanceRule;
  out?: AttendanceRule;
};
export type AttendanceChange = AttendanceTarget & (
  | { action: "manual"; on: boolean }
  | { action: "inherit" }
  | { action: "schedule"; slot: "in" | "out"; rule: ScheduleDraft | null }
  | { action: "timer"; command: WorkTimerCommand }
);
export type AttendanceState = {
  all: boolean | null;
  rooms: Record<string, boolean>;
  agents: Record<string, boolean>;
};
export type WorkTimerCommand = "start" | "pause" | "resume";
export type WorkTimer = { day: string; elapsedMs: number; startedAt: number | null };
export type AttendanceSnapshot = { records: AttendanceRecord[]; state: AttendanceState; timer?: WorkTimer | null };
export const emptyAttendance: AttendanceState = { all: null, rooms: {}, agents: {} };

const eastern = new Intl.DateTimeFormat("sv-SE", {
  timeZone: attendanceZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export function easternDateTime(at: number) {
  return eastern.format(at).replace(" ", "T");
}

export function workTimerToday(timer: WorkTimer | null, now: number) {
  return timer?.day === easternDateTime(now).slice(0, 10) ? timer : null;
}

export function workTimerElapsed(timer: WorkTimer, now: number) {
  return timer.elapsedMs + (timer.startedAt === null ? 0 : Math.max(0, now - timer.startedAt));
}

export function changeWorkTimer(current: WorkTimer | null, command: WorkTimerCommand, now: number): WorkTimer | null {
  const timer = workTimerToday(current, now);
  if (!timer) return command === "start" ? { day: easternDateTime(now).slice(0, 10), elapsedMs: 0, startedAt: now } : null;
  if (command === "pause") return { ...timer, elapsedMs: workTimerElapsed(timer, now), startedAt: null };
  return timer.startedAt === null ? { ...timer, startedAt: now } : timer;
}

const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dateTimePattern = /^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/;
const dayMs = 86_400_000;

export function easternTimestamp(local: string) {
  if (!dateTimePattern.test(local)) return null;
  const wall = Date.parse(local + ":00Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== local) return null;
  // Both offsets are considered on a clock-change day. Repeated times use the first occurrence.
  const offsets = new Set([-1, 1].map(sign => {
    const sample = wall + sign * dayMs;
    return Date.parse(easternDateTime(sample) + ":00Z") - sample;
  }));
  const matches = [...offsets].map(offset => wall - offset).filter(at => easternDateTime(at) === local);
  return matches.length ? Math.min(...matches) : null;
}

export function parseAttendanceChange(input: unknown, now: number): AttendanceChange | null {
  if (!input || typeof input !== "object") return null;
  const { scope, id, action, slot, on, rule, command } = input as Record<string, unknown>;
  if (scope !== "room" && scope !== "agent" && scope !== "office") return null;
  if (typeof id !== "string" || (scope === "office" ? id !== "" : !/^[a-zA-Z0-9_-]{1,120}$/.test(id))) return null;
  const target: AttendanceTarget = { scope, id };
  if (scope === "office" && action === "timer" && (command === "start" || command === "pause" || command === "resume")) {
    return { ...target, action, command };
  }
  if (action === "manual" && typeof on === "boolean") return { ...target, action, on };
  if (action === "inherit" && scope !== "office") return { ...target, action };
  if (scope === "office" || action !== "schedule" || (slot !== "in" && slot !== "out")) return null;
  if (rule === null) return { ...target, action, slot, rule };
  if (!rule || typeof rule !== "object") return null;
  const draft = rule as Record<string, unknown>;
  if (draft.kind === "once" && typeof draft.local === "string" && (easternTimestamp(draft.local) ?? 0) > now) {
    return { ...target, action, slot, rule: { kind: "once", local: draft.local } };
  }
  if (draft.kind === "weekly" && typeof draft.time === "string" && timePattern.test(draft.time)
      && Array.isArray(draft.days) && draft.days.length >= 1 && draft.days.length <= 7
      && draft.days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) {
    return { ...target, action, slot, rule: { kind: "weekly", time: draft.time, days: [...new Set<number>(draft.days)].sort() } };
  }
  return null;
}

export function attendanceRule(draft: ScheduleDraft, now: number): AttendanceRule {
  return draft.kind === "once"
    ? { ...draft, savedAt: now, at: easternTimestamp(draft.local)! }
    : { ...draft, savedAt: now };
}

function occurrence(rule: AttendanceRule | undefined, now: number, direction: -1 | 1) {
  if (!rule) return null;
  const inRange = (at: number) => direction === 1 ? at > now : at <= now;
  if (rule.kind === "once") return rule.at !== undefined && inRange(rule.at) ? rule.at : null;
  const today = Date.parse(easternDateTime(now).slice(0, 10) + "T00:00Z");
  // A weekly slot can miss one week when its wall-clock time disappears during DST.
  for (let days = 0; days <= 14; days++) {
    const day = new Date(today + days * direction * dayMs);
    if (!rule.days.includes(day.getUTCDay())) continue;
    const at = easternTimestamp(day.toISOString().slice(0, 10) + "T" + rule.time);
    if (at !== null && inRange(at) && at >= rule.savedAt) return at;
  }
  return null;
}

export type NextAttendance = { at: number; slot: "in" | "out"; inherited?: true };

export function nextAttendance(record: AttendanceRecord | undefined, now: number): NextAttendance | null {
  const clockIn = occurrence(record?.in, now, 1);
  const clockOut = occurrence(record?.out, now, 1);
  if (clockOut !== null && (clockIn === null || clockOut <= clockIn)) return { at: clockOut, slot: "out" };
  return clockIn === null ? null : { at: clockIn, slot: "in" };
}

export function nextAgentAttendance(personal: AttendanceRecord | undefined, department: NextAttendance | null, now: number): NextAttendance | null {
  const own = nextAttendance(personal, now);
  const overridesDepartment = personal?.manual || occurrence(personal?.in, now, -1) !== null
    || occurrence(personal?.out, now, -1) !== null;
  if (department && !overridesDepartment && (!own || department.at < own.at)) {
    return { ...department, inherited: true };
  }
  return own;
}

export function effectiveAttendance(records: AttendanceRecord[], now: number, defaults = emptyAttendance): AttendanceState {
  const global = records.find(record => record.scope === "office")?.manual;
  const rooms = new Map(Object.entries(global ? {} : defaults.rooms));
  const agents = new Map(Object.entries(defaults.agents));
  for (const record of records) {
    if (record.scope === "office") continue;
    const clockIn = (occurrence(record.in, now, -1) ?? -Infinity);
    const clockOut = (occurrence(record.out, now, -1) ?? -Infinity);
    const scheduled = Math.max(clockIn, clockOut);
    const event = record.manual && record.manual.at >= scheduled ? record.manual
      : Number.isFinite(scheduled) ? { at: scheduled, on: clockIn > clockOut } : null;
    if (event && (record.scope === "agent" || !global || event.at > global.at)) {
      (record.scope === "agent" ? agents : rooms).set(record.id, event.on);
    }
  }
  return { all: global?.on ?? defaults.all, rooms: Object.fromEntries(rooms), agents: Object.fromEntries(agents) };
}

export function agentAttendance(state: AttendanceState, room: string, agent: string) {
  const personal = Object.hasOwn(state.agents, agent) ? state.agents[agent] : undefined;
  const department = Object.hasOwn(state.rooms, room) ? state.rooms[room] : undefined;
  return personal ?? department ?? state.all;
}
