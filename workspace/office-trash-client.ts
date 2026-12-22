"use client";

import { useEffect } from "react";
import { demoRole, inDemo, officeLocal } from "../demo-view";
import { sharePreview } from "../share-preview";
import { promptExpiry } from "./prompt-documents";
import { teamApi } from "./team-directory";
import { trashPageSize, type LocalWorkRestore, type TrashInput, type TrashItem, type TrashList } from "./office-trash";

const storageKey = "yc-office-trash-v1";
export const trashChanged = "yc-office-trash-change";
let uploading: Promise<void> | undefined;
type LocalTrashItem = TrashItem & { restore?: LocalWorkRestore };

function read(): LocalTrashItem[] {
  try {
    const rows = JSON.parse(officeLocal.getItem(storageKey) ?? "[]");
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

function write(rows: LocalTrashItem[]) {
  officeLocal.setItem(storageKey, JSON.stringify(rows));
  window.dispatchEvent(new Event(trashChanged));
}

export function archiveLocalItem(input: TrashInput, restore?: LocalWorkRestore) {
  const deletedAt = Date.now();
  const row = {
    ...input, title: input.title.trim().slice(0, 160), detail: input.detail.slice(0, 24000),
    id: crypto.randomUUID(), deletedAt, purgeAt: promptExpiry(deletedAt), restore,
  };
  write([row, ...read().filter(item => item.purgeAt > deletedAt)]);
  void uploadTrash();
}

function uploadTrash() {
  if (inDemo() || sharePreview || uploading) return uploading;
  uploading = (async () => {
    for (const row of read()) {
      if (row.restore && row.purgeAt > Date.now()) continue;
      try {
        if (row.purgeAt > Date.now()) await teamApi("trash", { action: "archive", ...row });
        write(read().filter(item => item.id !== row.id));
      } catch {
        // A later login or connection retry can submit the retained item.
      }
    }
  })().finally(() => { uploading = undefined; });
  return uploading;
}

export function useTrashSync() {
  useEffect(() => {
    const retry = () => { void uploadTrash(); };
    retry();
    const timer = window.setInterval(retry, 30000);
    window.addEventListener("online", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
    };
  }, []);
}

export async function openTrash<T>(params: Record<string, string>, data?: { action: "purge" | "restore"; id: string }, team?: string) {
  const id = data?.id ?? params.id;
  const local = id ? read().find(item => item.id === id && (!team || item.team === team) && item.restore && item.purgeAt > Date.now()) : undefined;
  if (local && !data) return local as T;
  if (local && data?.action === "purge") {
    removeLocalWork(local.id);
    return { ok: true } as T;
  }
  await uploadTrash();
  return teamApi<T>("trash?" + new URLSearchParams(params), data);
}

export function localWorkRestore(id: string, team?: string) {
  return read().find(item => item.id === id && (!team || item.team === team) && item.purgeAt > Date.now())?.restore;
}

export function removeLocalWork(id: string) {
  write(read().filter(item => item.id !== id));
}

export async function listTrash(kind: string, offset: number, team?: string): Promise<TrashList> {
  const local = inDemo() || sharePreview ? [] : read().filter(item =>
    item.restore && (!team || item.team === team) && item.purgeAt > Date.now() && (kind === "all" || item.kind === kind));
  if (!local.length) return openTrash<TrashList>({ kind, offset: String(offset) });

  // Merge browser-local calendar work with the shared trash before paging.
  const items: TrashList["items"] = local.map(({ detail, restore, ...item }) => ({ ...item, canRestore: true }));
  const end = offset + trashPageSize;
  let more = true;
  for (let remoteOffset = 0; more && remoteOffset < end; remoteOffset += trashPageSize) {
    const list = await openTrash<TrashList>({ kind, offset: String(remoteOffset) });
    items.push(...list.items);
    more = list.more;
  }
  items.sort((a, b) => b.deletedAt - a.deletedAt || b.id.localeCompare(a.id));
  return { items: items.slice(offset, end), more: more || items.length > end };
}

export function demoLocalTrash(): TrashItem[] {
  if (demoRole(document.cookie) !== "admin") throw Error("관리자만 휴지통을 관리할 수 있어요.");
  const rows = read();
  const active = rows.filter(item => item.purgeAt > Date.now());
  if (rows.length !== active.length) write(active);
  return active;
}

export function purgeDemoTrash(id: string) {
  write(demoLocalTrash().filter(item => item.id !== id));
}

export function filterDemoTrash(rows: LocalTrashItem[], params: URLSearchParams) {
  const id = params.get("id");
  if (id) {
    const item = rows.find(row => row.id === id);
    if (!item) throw Error("휴지통에서 항목을 찾을 수 없어요.");
    return item;
  }
  const kind = params.get("kind") ?? "all";
  const offset = Number(params.get("offset") ?? 0);
  const records = rows.filter(item => kind === "all" || item.kind === kind).sort((a, b) => b.deletedAt - a.deletedAt);
  return {
    items: records.slice(offset, offset + trashPageSize).map(({ detail, restore, ...item }) => ({ ...item, canRestore: Boolean(restore) })),
    more: records.length > offset + trashPageSize,
  };
}
