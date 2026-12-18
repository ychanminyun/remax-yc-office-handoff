"use client";

// 폴더 작업 ↔ 픽셀 오피스 직원 연결, 그리고 직원 이름 직접 수정.
// 둘 다 이 브라우저(localStorage)에만 저장됩니다.

import { useEffect, useState } from "react";

const TASKS_KEY = "ai-office-folders-v1";
const NAMES_KEY = "ai-office-names-v1";
export const NAMES_EVENT = "ai-office-names";
export const FOLDERS_EVENT = "ai-office-folders";

export type EngineTask = { id: string; agentId: string; label: string; status: "할 일" | "진행 중" | "완료" };

/** 폴더에 저장된 에이전트 작업만 골라 엔진 형식으로 */
export function loadEngineTasks(): EngineTask[] {
  try {
    const raw = localStorage.getItem(TASKS_KEY);
    const nodes = raw ? (JSON.parse(raw) as { id: string; kind: string; name: string; assigneeId?: string; status?: EngineTask["status"] }[]) : [];
    return nodes
      .filter((n) => n.kind === "task" && n.assigneeId)
      .map((n) => ({ id: n.id, agentId: n.assigneeId!, label: n.name, status: n.status ?? "할 일" }));
  } catch {
    return [];
  }
}

export function loadNames(): Record<string, string> {
  try {
    const raw = localStorage.getItem(NAMES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** 이름 저장. 빈 값이면 원래 이름으로 되돌림 */
export function saveName(id: string, name: string) {
  const all = loadNames();
  const v = name.trim();
  if (v) all[id] = v;
  else delete all[id];
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(all));
  } catch {
    /* noop */
  }
  window.dispatchEvent(new Event(NAMES_EVENT));
}

/** 바뀐 이름 목록 (변경 시 자동 갱신) */
export function useAgentNames() {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    const on = () => setNames(loadNames());
    on();
    window.addEventListener(NAMES_EVENT, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(NAMES_EVENT, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return names;
}

// ---- 직원 명단 (새로 뽑기 · 내보내기) ----

const ROSTER_KEY = "ai-office-roster-v1";
export const ROSTER_EVENT = "ai-office-roster";

export type HiredStaff = {
  id: string;
  name: string;
  role: string;
  deptId: string;
  rank: "member";
  hair: string;
  shirt: string;
  accent: string;
  skin: string;
  thoughts: string[];
};
export type Roster = { added: HiredStaff[]; removed: string[] };

export function loadRoster(): Roster {
  try {
    const raw = localStorage.getItem(ROSTER_KEY);
    const r = raw ? (JSON.parse(raw) as Partial<Roster>) : {};
    return { added: r.added ?? [], removed: r.removed ?? [] };
  } catch {
    return { added: [], removed: [] };
  }
}
function saveRoster(r: Roster) {
  try {
    localStorage.setItem(ROSTER_KEY, JSON.stringify(r));
  } catch {
    /* noop */
  }
  window.dispatchEvent(new Event(ROSTER_EVENT));
}

export function hireStaff(input: Omit<HiredStaff, "id" | "rank">): HiredStaff {
  const r = loadRoster();
  const seed: HiredStaff = { ...input, id: `${input.deptId}-h${Date.now().toString(36)}`, rank: "member" };
  saveRoster({ ...r, added: [...r.added, seed] });
  return seed;
}

/** 직원 내보내기. 새로 뽑은 직원은 명단에서 지우고, 기본 직원은 '내보냄'으로 기록 */
export function fireStaff(id: string) {
  const r = loadRoster();
  if (r.added.some((s) => s.id === id)) saveRoster({ ...r, added: r.added.filter((s) => s.id !== id) });
  else if (!r.removed.includes(id)) saveRoster({ ...r, removed: [...r.removed, id] });
}

/** 내보낸 기본 직원 다시 데려오기 */
export function rehireStaff(id: string) {
  const r = loadRoster();
  saveRoster({ ...r, removed: r.removed.filter((x) => x !== id) });
}

export function useRoster(): Roster {
  const [roster, setRoster] = useState<Roster>({ added: [], removed: [] });
  useEffect(() => {
    const on = () => setRoster(loadRoster());
    on();
    window.addEventListener(ROSTER_EVENT, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(ROSTER_EVENT, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return roster;
}
