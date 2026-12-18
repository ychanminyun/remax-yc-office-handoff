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
