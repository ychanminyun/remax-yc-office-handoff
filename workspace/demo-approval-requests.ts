import { demoRole, officeLocal } from "../demo-view";
import { archiveLocalItem } from "./office-trash-client";
import { approvalPageSize, parseApprovalChange, parseApprovalQuery, requestInbox, type ApprovalRequest } from "./approval-requests";
import type { OfficeJob } from "./office-management";

const storageKey = "yc-demo-approval-requests";
const jobsKey = "yc-office-management:office-jobs";

export function demoApprovalRequests(query: Record<string, string>, data?: unknown) {
  const team = query.team;
  const role = demoRole(document.cookie);
  const admin = role === "admin";
  if (!admin && team !== (role ?? "yt")) throw Error("이 사무실에 접근할 권한이 없어요.");
  const items: ApprovalRequest[] = JSON.parse(officeLocal.getItem(storageKey) ?? "[]");
  if (!data) {
    const filter = parseApprovalQuery(new URLSearchParams(query));
    if (!filter) throw Error("조회 조건을 확인해 주세요.");
    const records = items.filter(item => (team === "all" || item.team === team)
      && (filter.status === "all" || item.status === filter.status) && (filter.inbox === "all" || requestInbox(item) === filter.inbox));
    return { items: records.slice(filter.offset, filter.offset + approvalPageSize), total: records.length,
      more: records.length > filter.offset + approvalPageSize };
  }
  const input = parseApprovalChange(data);
  if (!input) throw Error("요청 내용과 재검토 사유를 확인해 주세요.");
  if (input.action === "submit") {
    if (role !== "yt" && role !== "kr") throw Error("팀 계정에서 관리자에게 결재를 요청할 수 있어요.");
    const existing = items.find(item => item.id === input.id);
    if (existing) {
      if (existing.team === team && existing.senderRole === "human" && existing.title === input.title && existing.detail === input.detail) return { ok: true };
      throw Error("이미 사용된 요청 번호예요.");
    }
    const sender = role === "yt" ? "이지현 사무실 사용자" : "이경은 사무실 사용자";
    const item: ApprovalRequest = {
      id:input.id, team, title:input.title, detail:input.detail, sender, senderRole:"human", submittedBy:sender,
      requestedAt:Date.now(), status:"pending", reviewedBy:"", decidedAt:null, reason:"",
    };
    officeLocal.setItem(storageKey, JSON.stringify([item, ...items]));
    return { ok: true };
  }
  if (team === "all" || !admin) throw Error("이 승인 요청을 처리할 권한이 없어요.");
  const previous = items.find(item => item.id === input.id && item.team === team);
  const jobs = JSON.parse(officeLocal.getItem(jobsKey) ?? "[]") as OfficeJob[];
  const updateJob = (id: string, status: OfficeJob["status"]) => officeLocal.setItem(jobsKey, JSON.stringify(jobs.map(job =>
    job.id === id && job.team === team ? { ...job, status, version: job.version + 1 } : job)));
  if (previous?.status !== "pending") throw Error("이미 처리됐거나 찾을 수 없는 요청이에요.");
  const updated = { ...previous, status: input.status, reason: input.reason, reviewedBy: "관리자 예시", decidedAt: Date.now() };
  if (input.status === "rejected") archiveLocalItem({kind:"task",team,title:previous.title,detail:"결재 거절\n" + previous.detail});
  officeLocal.setItem(storageKey, JSON.stringify(items.map(item => item === previous ? updated : item)));
  if (previous.jobId) updateJob(previous.jobId, input.status === "accepted" ? "running" : "queued");
  return updated;
}
