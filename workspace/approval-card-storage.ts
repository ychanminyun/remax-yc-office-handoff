import { officeLocal } from "../demo-view";
import { canonicalApprovalCardId, type St } from "./approval-card-data";

export const approvalCardStoragePrefix = "yc-approval-v1:";
export type LocalApprovalEntry = { status?: St | "deleted"; since?: number; teamCompleted?: boolean };

export function readApprovalStorage(id: string) {
  try { return officeLocal.getItem(approvalCardStoragePrefix + id) || ""; } catch { return ""; }
}

export function decodeApprovalStorage<T>(raw: string, fallback: T): T {
  try { return JSON.parse(raw) ?? fallback; } catch { return fallback; }
}

export function readLocalApproval(id: string): LocalApprovalEntry {
  return decodeApprovalStorage(readApprovalStorage(canonicalApprovalCardId(id)), {});
}

export function restoreLocalApproval(id: string, canceledAt: number) {
  const current = readLocalApproval(id);
  if (current.status !== "canceled" || current.since !== canceledAt) {
    throw Error("결재 카드 상태가 이미 변경됐어요.");
  }
  officeLocal.setItem(approvalCardStoragePrefix + canonicalApprovalCardId(id), JSON.stringify({ ...current, status: "pending", since: Date.now() }));
  window.dispatchEvent(new Event("yc-approval-change"));
}
