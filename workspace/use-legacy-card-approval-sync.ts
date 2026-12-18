"use client";

import { useEffect, useState } from "react";
import type { AuthMe } from "../app/login/auth-client";
import { inDemo, officeStorageKey } from "../demo-view";
import { sharePreview } from "../share-preview";
import { approvalCardIds, teamForPendingApprovalCard } from "./approval-card-data";
import { approvalCardStoragePrefix, readLocalApproval } from "./approval-card-storage";
import { shareSavedCardApprovals } from "./use-synced-card-approvals";

export function useLegacyCardApprovalSync() {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (inDemo() || sharePreview) return;

    const confirmed = new Set<string>();
    let sending = false;
    let stopped = false;
    let authorized: boolean | undefined;
    let timer: number | undefined;

    async function sync() {
      if (stopped || sending || authorized === false || document.hidden) return;
      window.clearTimeout(timer);
      const ids = approvalCardIds.filter(id => !confirmed.has(id) && teamForPendingApprovalCard(id)
        && readLocalApproval(id).status === "approved");
      if (!ids.length) {
        setNotice("");
        return;
      }
      sending = true;
      try {
        if (authorized === undefined) {
          const response = await fetch("/api/auth/me", { cache: "no-store" });
          if (!response.ok) throw Error("Unable to check the office session");
          const session: AuthMe = await response.json();
          authorized = session.user?.role === "admin" && !session.demo;
        }
        if (!authorized) return;
        await shareSavedCardApprovals(ids);
        for (const id of ids) confirmed.add(id);
        if (!stopped) {
          setNotice("");
          // A different tab may have finished another approval while this request was in flight.
          timer = window.setTimeout(sync, 0);
        }
      } catch {
        if (!stopped) {
          setNotice("기존 승인을 팀 결재함에 반영하지 못했어요. 자동으로 다시 시도하고 있어요.");
          timer = window.setTimeout(sync, 5000);
        }
      } finally { sending = false; }
    }

    function onStorage(event: StorageEvent) {
      if (event.key?.startsWith(officeStorageKey(approvalCardStoragePrefix))) void sync();
    }

    void sync();
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", sync);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  return notice;
}
