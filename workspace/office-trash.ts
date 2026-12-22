import type { Room, FloorAgent } from "./team-floor";
import type { TaskStatus } from "./domain";
import type { OrgTask, TeamNote } from "./org";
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
  | { source: "note"; note: TeamNote }
  | { source: "approval-card"; id: string; canceledAt: number }
  | { source: "publication"; task: string; version: number; plan: string }
  | { source: "office"; id: string; version: number; status: JobStatus };
export type ServerRestore =
  | { type:"canvas"; id:string; revision:number; body:object }
  | { type:"room"; room:Room }
  | { type:"agent"; roomId:string; agent:FloorAgent }
  | { type:"event"; id:string; owner:string; creator:string; startsAt:number; private:number }
  | { type:"attendance"; scope:string; target:string; slot:string; value:string }
  | { type:"tool"; id:string; owner:string; owner_name:string; agent:string; agent_name:string; service:string; provider:string; plugin:string; state:string; access:string; version:number };
export type TrashInput = Pick<TrashItem, "kind" | "team" | "title" | "detail"> & { recovery?:ServerRestore };
export type TrashList = { items: (Omit<TrashItem, "detail"> & { canRestore?: boolean })[]; more: boolean };
export const trashPageSize = 30;

export function officeJobRestoreStatus(status: JobStatus) {
  return status === "running" || status === "canceled" ? "queued" : status;
}

export function canceledOfficeWorkId(id: string, version: number, status: JobStatus) {
  return `office-job:${id}:${version}:${officeJobRestoreStatus(status)}`;
}

export function canceledOfficeWork(id: string) {
  const match = /^office-job:([a-zA-Z0-9_-]{1,120}):([1-9][0-9]*):(queued|team_review|needs_input|awaiting_approval|completed|human_approved)$/.exec(id);
  if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
  return { id: match[1], version: Number(match[2]), status: match[3] as JobStatus };
}

export function removedFloorItems(team: string, before: Room[], after: Room[]): TrashInput[] {
  const rooms = new Set(after.map(room => room.id));
  const agents = new Set(after.flatMap(room => room.agents.map(agent => agent.id)));
  return before.filter(room => room.kind === "desks").flatMap(room => [
    ...(!rooms.has(room.id) ? [{ kind: "department" as const, team, title: room.name, detail: room.desc, recovery: {type:"room" as const,room:{...room,agents:[]}} }] : []),
    ...room.agents.filter(agent => !agents.has(agent.id)).map(agent => ({
      kind: "agent" as const, team, title: agent.name, detail: [room.name, agent.role].filter(Boolean).join(" · "),
      recovery:{type:"agent" as const,roomId:room.id,agent},
    })),
  ]);
}
