"use client";

import { useSyncExternalStore } from "react";
import { inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";
import type { ApprovalCardScope } from "./approval-card-data";
import { teamApi } from "./team-directory";

type SyncedApprovals = { ids: ReadonlySet<string>; teamIds: ReadonlySet<string>; ready: boolean; error: string };
const initial: SyncedApprovals = { ids: new Set(), teamIds: new Set(), ready: false, error: "" };
const initialSnapshot = () => initial;
const noOp = () => {};
const noSubscription = () => noOp;
const refreshInterval = 2000;

function approvalStore(scope: ApprovalCardScope) {
  const route = "card-approvals?team=" + (scope === "hq" ? "all" : scope);
  const listeners = new Set<() => void>();
  let snapshot = initial;
  let request: Promise<void> | undefined;
  let timer: number | undefined;

  function publish(next: SyncedApprovals) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function remember(ids: string[], teamIds: string[] = []) {
    // Approvals are final, so an earlier read can't undo a save that just completed.
    const next = new Set([...snapshot.ids, ...ids]);
    const completed = new Set([...snapshot.teamIds, ...teamIds]);
    if (next.size !== snapshot.ids.size || completed.size !== snapshot.teamIds.size || !snapshot.ready || snapshot.error) {
      publish({ ids: next, teamIds: completed, ready: true, error: "" });
    }
  }

  function refresh() {
    if (request || inDemo() || sharePreview || document.hidden) return;
    request = teamApi<{ ids: string[]; teamIds: string[] }>(route)
      .then(result => remember(result.ids, result.teamIds))
      .catch(() => {
        const error = "팀 승인 상태를 불러오지 못했어요.";
        if (error !== snapshot.error) publish({ ...snapshot, error });
      })
      .finally(() => { request = undefined; });
  }

  function subscribe(listener: () => void) {
    if (inDemo() || sharePreview) return noOp;
    listeners.add(listener);
    if (listeners.size === 1) {
      refresh();
      timer = window.setInterval(refresh, refreshInterval);
      window.addEventListener("focus", refresh);
      window.addEventListener("online", refresh);
      document.addEventListener("visibilitychange", refresh);
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size) return;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }

  return { subscribe, snapshot: () => snapshot, refresh, remember };
}

const stores = { hq: approvalStore("hq"), yt: approvalStore("yt"), kr: approvalStore("kr") };

export function useSyncedCardApprovals(team: string) {
  const store = team === "hq" || team === "yt" || team === "kr" ? stores[team] : undefined;
  const snapshot = useSyncExternalStore(store?.subscribe ?? noSubscription, store?.snapshot ?? initialSnapshot, initialSnapshot);
  return { ...snapshot, refresh: store?.refresh ?? noOp };
}

type SavedCard = { id: string; team: "yt" | "kr" };
const adminRoute = "card-approvals?team=all";

function rememberSaved(cards: SavedCard[]) {
  stores.hq.remember(cards.map(card => card.id));
  for (const { id, team } of cards) stores[team].remember([id]);
}

export async function saveCardApproval(id: string) {
  const saved = await teamApi<SavedCard>(adminRoute, { id });
  rememberSaved([saved]);
}

export async function shareSavedCardApprovals(ids: string[]) {
  const saved = await teamApi<{ ids: string[] }>(adminRoute);
  stores.hq.remember(saved.ids);
  const alreadyShared = new Set(saved.ids);
  const missing = ids.filter(id => !alreadyShared.has(id));
  if (missing.length) rememberSaved((await teamApi<{ items: SavedCard[] }>(adminRoute, { ids: missing })).items);
}
