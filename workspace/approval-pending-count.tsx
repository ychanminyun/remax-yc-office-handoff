"use client";

import { approvalRefreshMs } from "./approval-requests";
import { useManagementData } from "./use-office-management";
import "./approval-requests.css";

export function useApprovalPendingCount(enabled=true) {
  const { data } = useManagementData<{ total: number }>("approval-requests",
    { team: "all", teamPendingCount: "1" }, enabled, approvalRefreshMs);
  return data?.total ?? 0;
}

export function ApprovalPendingCount() {
  const total = useApprovalPendingCount();
  if (!total) return null;
  return <span className="approval-pending-count"
    aria-label={`검토 대기 중인 팀 승인 요청 ${total}건`}>{total}</span>;
}
