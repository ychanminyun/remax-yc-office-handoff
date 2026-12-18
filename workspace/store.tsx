"use client";
import { officeLocal, officeStorageKey } from "../demo-view";
import { useOfficeTheme } from "../app/office-theme";
import type { Appearance as Theme, AppearancePref as ThemePref } from "../app/appearance-options";


// 로컬 MVP 저장소: 브라우저 localStorage에 상태를 두고, domain.ts의 규칙으로만 변경합니다.
// 서버 연결 시 act()가 Route Handler 호출로 바뀌면 됩니다.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  buildModelInput,
  claimRun,
  completeRun,
  mockAdapter,
  seedState,
  type Member,
  type Result,
  type State,
} from "./domain";

const KEY = "yc-office-state-v1";
const SESSION_KEY = "yc-office-session-v1";

interface Toast {
  id: number;
  tone: "ok" | "bad";
  text: string;
}

interface Ctx {
  ready: boolean;
  /** 화면 계산용 현재 시각 (30초마다 갱신) */
  now: number;
  state: State;
  me: Member;
  setSession: (memberId: string) => void;
  /** 업무 함수 실행. 실패하면 코드와 메시지를 토스트로 보여주고 결과를 돌려준다 */
  act: <T>(fn: (s: State, actorId: string, now: string) => Result<T>, okText?: string) => Result<T>;
  reset: () => void;
  setMockMode: (m: State["mockMode"]) => void;
  /** 로그인 계정의 화면 모드 */
  themePref: ThemePref;
  theme: Theme;
  setThemePref: (t: ThemePref) => void;
  toasts: Toast[];
  notify: (tone: Toast["tone"], text: string) => void;
}

const OfficeCtx = createContext<Ctx | null>(null);

export function OfficeProvider({ children, runMockWorker = true }: {
  children: ReactNode; runMockWorker?: boolean;
}) {
  const [state, setState] = useState<State>(() => seedState(Date.now()));
  const [ready, setReady] = useState(false);
  const [sessionId, setSessionId] = useState("u_mgr");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const stateRef = useRef(state);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const {pref:themePref,theme,setPref:setThemePref} = useOfficeTheme();

  const commit = useCallback((next: State) => {
    stateRef.current = next;
    setState(next);
    try {
      officeLocal.setItem(KEY, JSON.stringify(next));
    } catch {
      /* 저장 불가 환경 — 메모리로만 유지 */
    }
  }, []);

  useEffect(() => {
    try {
      const raw = officeLocal.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as State;
        if (parsed.schema === 1) {
          stateRef.current = parsed;
          // 저장된 로컬 데이터로 1회 복원 (SSR 이후 브라우저에서만 가능)
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setState(parsed);
        }
      } else {
        officeLocal.setItem(KEY, JSON.stringify(stateRef.current));
      }
      const sid = officeLocal.getItem(SESSION_KEY);
      if (sid) setSessionId(sid);
    } catch {
      /* noop */
    }
    setReady(true);
    // 다른 탭에서 저장한 변경 → 편집 충돌(409) 재현에 사용
    const onStorage = (e: StorageEvent) => {
      if (e.key === officeStorageKey(KEY) && e.newValue) {
        const next = JSON.parse(e.newValue) as State;
        stateRef.current = next;
        setState(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const notify = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const me = state.members.find((m) => m.id === sessionId && m.active) ?? state.members[0];

  const act = useCallback(
    <T,>(fn: (s: State, actorId: string, now: string) => Result<T>, okText?: string): Result<T> => {
      const res = fn(stateRef.current, me.id, new Date().toISOString());
      if (res.ok) {
        commit(res.state);
        if (okText) notify("ok", okText);
      } else {
        notify("bad", `${res.code} · ${res.message}`);
      }
      return res;
    },
    [commit, me.id, notify],
  );

  const setSession = useCallback((id: string) => {
    setSessionId(id);
    try {
      officeLocal.setItem(SESSION_KEY, id);
    } catch {
      /* noop */
    }
  }, []);

  const reset = useCallback(() => {
    commit(seedState(Date.now()));
    notify("ok", "데모 데이터를 처음 상태로 되돌렸습니다.");
  }, [commit, notify]);

  const setMockMode = useCallback(
    (m: State["mockMode"]) => commit({ ...stateRef.current, mockMode: m }),
    [commit],
  );

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // ---- Mock 워커: 큐에서 하나씩 선점 → (지연) → 결과 확정 ----
  useEffect(() => {
    if (!ready || !runMockWorker) return;
    let n = 0;
    const failedOnce = new Set<string>();
    const timer = setInterval(() => {
      const claimed = claimRun(stateRef.current, `worker-${++n}`, Date.now());
      if (!claimed) return;
      commit(claimed.state);
      const { run } = claimed;
      const mode = stateRef.current.mockMode;
      const delay = mode === "slow" && run.attempts === 1 ? 9000 : 1400;
      setTimeout(() => {
        const cur = stateRef.current;
        if (cur.runs.find((r) => r.id === run.id)?.status === "CANCELED") return;
        let outcome: Parameters<typeof completeRun>[3];
        if (mode === "always_fail") outcome = { ok: false, error: "모의 모델 오류 (항상 실패 모드)", transient: true };
        else if (mode === "fail_once" && !failedOnce.has(run.id)) {
          failedOnce.add(run.id);
          outcome = { ok: false, error: "모의 일시 오류 (1회 실패 모드)", transient: true };
        } else outcome = { ok: true, content: mockAdapter(buildModelInput(cur, run), run.purpose) };
        const res = completeRun(cur, run.leaseOwner!, run.id, outcome, Date.now());
        if (res.ok) {
          commit(res.state);
          if (res.value === "stored") notify("ok", "AI 후보가 도착했습니다. 확인 후 적용하세요.");
          if (res.value === "failed") notify("bad", "AI 실행이 실패했습니다. 초안은 바뀌지 않았습니다.");
        } else {
          // 리스를 잃은 늦은 결과: 기록만 남기고 버린다
          const s2: State = JSON.parse(JSON.stringify(stateRef.current));
          const r = s2.runs.find((x) => x.id === run.id);
          r?.attemptLog.push({ at: new Date().toISOString(), worker: run.leaseOwner ?? "?", outcome: `늦은 결과 폐기 (${res.message})` });
          commit(s2);
        }
      }, delay);
    }, 700);
    return () => clearInterval(timer);
  }, [ready, runMockWorker, commit, notify]);

  return (
    <OfficeCtx.Provider value={{ ready, now: nowMs, themePref, theme, setThemePref, state, me, setSession, act, reset, setMockMode, toasts, notify }}>
      {children}
    </OfficeCtx.Provider>
  );
}

export function useOffice() {
  const c = useContext(OfficeCtx);
  if (!c) throw new Error("OfficeProvider 밖에서 useOffice를 호출했습니다.");
  return c;
}
