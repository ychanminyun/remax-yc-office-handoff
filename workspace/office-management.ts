export const jobStatuses = { queued:"대기", running:"진행 중", team_review:"팀장 검토 중", needs_input:"추가 정보 필요", awaiting_approval:"결재 대기", completed:"완료", human_approved:"사람 승인 완료", canceled:"취소" } as const;
export type JobStatus = keyof typeof jobStatuses;
export const connectionStatuses = { connected:"연결됨", pending:"연결 대기", expired:"재연결 필요", disconnected:"연결 안 됨" } as const;
export const accessLevels = { none:"사용 안 함", read:"읽기", write:"읽기·쓰기" } as const;
export type OfficeJob = {
  id:string; team:string; agent:string; agentName:string; actor:string; prompt:string; assignment:string;
  title?:string | null; dueAt?:number | null;
  startedAt?:number | null;
  status:JobStatus; assignedAt:number; closedAt:number|null; version:number;
  bridge?:number|boolean; automated?:number; result?:string | null; lead?:string | null; review?:string | null; issue?:string | null; revision?:string | null;
};
export type OfficeConnection = {
  id:string; team:string; agent:string; agentName:string; ownerName:string; editable:boolean; service:string;
  provider:string; plugin:string; state:keyof typeof connectionStatuses; access:keyof typeof accessLevels;
  updatedAt:number; version:number;
};
export type OfficeEvent = { id:string; team:string; title:string; startsAt:number; private:number; creator:string; editable?:boolean | number };

export const validTarget = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(value);
export const cleanField = (value: unknown, limit: number) => typeof value === "string" && value.trim().length <= limit ? value.trim() : "";
export const officeTimestamp = new Intl.DateTimeFormat("ko-KR",{
  timeZone:"America/Toronto",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23",
});

export type OfficeJobSummary = { status: JobStatus; count: number };
