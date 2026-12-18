import { easternDateTime, easternTimestamp } from "./attendance";
import type { JobStatus } from "./office-management";

export type CalendarMode = "day" | "nearby" | "week" | "month";
export type OfficeDeadline = {
  id: string; team: string; title: string; agent: string; agentName: string;
  dueAt: number; status: JobStatus; version: number; jobVersion: number;
  instructions?: string; editable?: boolean | number; sourceUrl?: string | null;
  publishAt?: number | null; allDay?: number; report?: string | null;
};
export type OfficeJobCount = { agent: string; status: "queued" | "running" | "team_review" | "awaiting_approval" | "needs_input"; count: number };
export type NotionShortsSettings = {
  source: string; dateProperty: string; briefProperty: string; agent: string;
  leadDays: 7 | 14; time: string; enabled: boolean;
};
export type NotionShortsStatus = {
  settings: NotionShortsSettings; notionReady: boolean; modelReady: boolean; lastSync: number | null; issue: string;
};

export const defaultShortsSettings: NotionShortsSettings = {
  source: "", dateProperty: "게시일", briefProperty: "", agent: "yt-seo", leadDays: 14, time: "09:00", enabled: false,
};

export const calendarDay = (timestamp: number) => easternDateTime(timestamp).slice(0, 10);
export const dayTime = (day: string, time = "09:00") => easternTimestamp(`${day}T${time}`);
export function queuedDeadline(task: { due?: string; dueTime?: string; next: string }) {
  const day = task.due ?? /^마감 (\d{4}-\d{2}-\d{2})$/.exec(task.next)?.[1];
  return day ? dayTime(day, task.dueTime ?? "09:00") : null;
}
export const calendarDate = (day: string) => new Date(`${day}T12:00:00Z`);
export function shiftDay(day: string, days: number) {
  const date = calendarDate(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function shiftMonth(day: string, months: number) {
  const date = calendarDate(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}
export function calendarDays(anchor: string, mode: CalendarMode) {
  if (mode === "day") return [anchor];
  if (mode === "nearby") return [shiftDay(anchor,-1),anchor,shiftDay(anchor,1)];
  const first = mode === "week" ? anchor : `${anchor.slice(0, 7)}-01`;
  const start = shiftDay(first, -calendarDate(first).getUTCDay());
  const length = mode === "week" ? 7 : Math.ceil((calendarDate(shiftMonth(first, 1)).getTime() - calendarDate(start).getTime()) / (7 * 86400000)) * 7;
  return Array.from({ length }, (_, index) => shiftDay(start, index));
}

export function dateRange(from: string, until: string) {
  const start = dayTime(from, "00:00");
  const end = dayTime(until, "00:00");
  return start !== null && end !== null && end > start && end - start <= 46 * 86400000 ? [start, end] as const : null;
}
