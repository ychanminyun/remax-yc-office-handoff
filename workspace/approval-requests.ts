import { cleanField } from "./office-management";

export const decisionLabels = { accepted: "수락", rejected: "거절", reconsider: "재검토 요청" } as const;
export const approvalLabels = { pending: "검토 대기", ...decisionLabels };
export const approvalInboxes = { agent: "대표실 승인 결재함", human: "관리자 승인 결재함" } as const;
export type ApprovalInbox = keyof typeof approvalInboxes;
export const senderLabels = { human: "인간 사용자", agent: "에이전트", lead: "에이전트 팀장" };
export type Decision = keyof typeof decisionLabels;
export type ApprovalStatus = keyof typeof approvalLabels;
export type ApprovalRequest = {
  id: string;
  team: string;
  title: string;
  detail: string;
  sender: string;
  senderRole: keyof typeof senderLabels;
  submittedBy: string;
  requestedAt: number;
  status: ApprovalStatus;
  reviewedBy: string;
  decidedAt: number | null;
  reason: string;
  humanDecision?: string;
  jobId?: string;
  automated?: number;
};

export type ApprovalSource = { kind: "card"; id: string } | { kind: "job"; id: string; version: number };

export function approvalWaitLabel(requestedAt: number, now: number): string | null {
  const days = Math.floor((now - requestedAt) / 86400000);
  if (days >= 7) return "일주일 이상";
  if (days >= 3) return "3일 이상";
  if (days >= 2) return "2일 이상";
  return null;
}

export const approvalRefreshMs = 3000;
export const approvalPageSize = 30;
export type ApprovalList = { items: ApprovalRequest[]; more: boolean; total: number };

export function requestInbox(request: Pick<ApprovalRequest, "senderRole">): ApprovalInbox {
  return request.senderRole === "human" ? "human" : "agent";
}

export function parseApprovalQuery(params: URLSearchParams) {
  const status = params.get("status") ?? "all";
  const inbox = params.get("inbox") ?? "all";
  const offset = Number(params.get("offset") ?? "0");
  if ((status !== "all" && !Object.hasOwn(approvalLabels, status))
    || (inbox !== "all" && inbox !== "agent" && inbox !== "human")
    || !Number.isSafeInteger(offset) || offset < 0) return null;
  return { status, offset, inbox };
}

export function parseApprovalChange(payload: unknown) {
  if (!payload || typeof payload !== "object") return null;
  const input = payload as Record<string, unknown>;
  const id = input.id;
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return null;

  if (input.action === "submit") {
    const title = cleanField(input.title, 160);
    const detail = cleanField(input.detail, 24000);
    return title && detail ? { action: "submit" as const, id, title, detail } : null;
  }

  if (input.action === "decide" && typeof input.status === "string" && Object.hasOwn(decisionLabels, input.status)) {
    const status = input.status as Decision;
    const reason = status === "reconsider" ? cleanField(input.reason, 4000) : "";
    if (status === "reconsider" && !reason) return null;
    return { action: "decide" as const, id, status, reason };
  }
  return null;
}
