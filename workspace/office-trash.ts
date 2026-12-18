import type { Room } from "./team-floor";
import type { TaskStatus } from "./domain";
import type { OrgTask } from "./org";
import type { JobStatus } from "./office-management";

export const trashLabels = {
  asset: "자료", canvas: "캔버스 작업", task: "업무", memo: "메모", calendar: "일정", agent: "에이전트", department: "부서", prompt: "프롬프트", settings: "설정",
} as const;
export type TrashKind = keyof typeof trashLabels;
export type TrashItem = {
  id: string; kind: TrashKind; team: string; title: string; detail: string; deletedAt: number; purgeAt: number;
};
export type LocalWorkRestore =
  | { source: "campaign"; id: string; version: number; status: TaskStatus }
  | { source: "queue"; task: OrgTask }
  | { source: "office"; id: string; version: number; status: JobStatus };
export type TrashInput = Pick<TrashItem, "kind" | "team" | "title" | "detail">;
export type TrashList = { items: (Omit<TrashItem, "detail"> & { canRestore?: boolean })[]; more: boolean };
export const trashPageSize = 30;

export function officeJobRestoreStatus(status: JobStatus) {
  return status === "team_review" || status === "needs_input" ? status : "queued";
}

export function canceledOfficeWorkId(id: string, version: number, status: JobStatus) {
  return `office-job:${id}:${version}:${officeJobRestoreStatus(status)}`;
}

export function canceledOfficeWork(id: string) {
  const match = /^office-job:([a-zA-Z0-9_-]{1,120}):([1-9][0-9]*):(queued|team_review|needs_input)$/.exec(id);
  if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
  return { id: match[1], version: Number(match[2]), status: match[3] };
}

export function removedFloorItems(team: string, before: Room[], after: Room[]): TrashInput[] {
  const rooms = new Set(after.map(room => room.id));
  const agents = new Set(after.flatMap(room => room.agents.map(agent => agent.id)));
  return before.filter(room => room.kind === "desks").flatMap(room => [
    ...(!rooms.has(room.id) ? [{ kind: "department" as const, team, title: room.name, detail: room.desc }] : []),
    ...room.agents.filter(agent => !agents.has(agent.id)).map(agent => ({
      kind: "agent" as const, team, title: agent.name, detail: [room.name, agent.role].filter(Boolean).join(" · "),
    })),
  ]);
}
