"use client";
import { archiveLocalItem, useTrashSync } from "./office-trash-client";
import { officeLocal } from "../demo-view";
import { officeTimestamp } from "./office-management";


import type { AgentToolPlan } from "./agent-capabilities";

// 와이어프레임(YC Office) 화면용 데모 데이터 — AI 총괄 실장 · 전문 AI 10 · 업무 · 연결 · 권한 · 접근 · 활동 기록
// 이 브라우저(localStorage)에만 저장돼요. 실제 Notion · Drive · Dropbox · Gmail 연결은 다음 단계.

import { BUILT_INS, officeInfo, teamRecord, type OfficeId } from "./team-directory";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type AgentStatus = "wait" | "sched" | "run" | "review" | "approval" | "blocked";
export const STATUS_LABEL: Record<AgentStatus, string> = {
  wait: "대기",
  sched: "예약",
  run: "진행",
  review: "검수 중",
  approval: "승인 대기",
  blocked: "막힘",
};

export type Visibility = "public" | "admin" | "password";
export const VIS_LABEL: Record<Visibility, string> = { public: "공개 · 읽기만", admin: "비공개 · 대표만", password: "비공개 · 비밀번호" };

export type Agent = {
  id: string;
  name: string; // 표시 이름 (바꿀 수 있음)
  defaultName: string;
  role: string; // 역할 (이름과 별도)
  members: string[]; // 팀 방 안의 직원
};

export type OrgTaskBrief = { goal: string; source: string; output: string; save: string };
type NewOrgTask = { title: string; agentId: string; due: string; brief?: OrgTaskBrief; toolPlan?: AgentToolPlan };

export type OrgTask = {
  id: string;
  title: string;
  agentId: string;
  status: AgentStatus;
  steps: string[];
  step: number; // 지금 단계 (0부터)
  reason?: string; // 막힘 · 대기 이유
  next: string; // 다음 실행
  due?: string;
  dueTime?: string;
  held?: boolean;
  brief?: OrgTaskBrief;
  toolPlan?: AgentToolPlan;
};

export type ServiceId = "notion" | "gmail" | "drive" | "dropbox";
export type ConnStatus = "connected" | "none" | "expired" | "approval";
export const CONN_LABEL: Record<ConnStatus, string> = { connected: "연결됨", none: "미연결", expired: "만료", approval: "관리자 승인 필요" };
export type Connection = { id: ServiceId; name: string; status: ConnStatus; account: string; unit: string; scopes: string[] };

export type PermRow = { id: string; agentId: string; service: ServiceId; scope: string; read: boolean; write: boolean };

export type Access = { visibility: Visibility; hasPassword: boolean; guestRead: boolean; guestWrite: boolean; expires: string };

export type LogItem = { id: string; at: number; who: string; text: string };

export type TeamId = OfficeId;
/** YT ↔ KR 캔버스(함께 쓰는 일)는 두 팀 사이에서만 */
export type CoTeam = "yt" | "kr";
export const TEAMS = BUILT_INS;
export type LinkSide = { text: string; status: AgentStatus };
export type CoLink = { id: string; title: string; yt: LinkSide; kr: LinkSide; rule: string };
export type CoMessage = { id: string; at: number; team: TeamId; who: string; text: string };
export type TeamNote = { id: string; at: number; team: TeamId; text: string };

export type OrgState = {
  v: 1;
  agents: Agent[];
  tasks: OrgTask[];
  connections: Connection[];
  perms: PermRow[];
  access: Record<string, Access>;
  log: LogItem[];
  links: CoLink[];
  messages: CoMessage[];
  notes: TeamNote[];
};

const KEY = "yc-org-v1";

const A = (id: string, name: string, role: string, members: string[]): Agent => ({ id, name, defaultName: name, role, members });

function seedCowork(now: number): Pick<OrgState, "links" | "messages" | "notes"> {
  return {
    links: [
      { id: "k1", title: "급습 인터뷰 쇼츠 #12", yt: { text: "업로드 자료 · 제목 · 태그 완료", status: "wait" }, kr: { text: "섬네일 디자인", status: "run" }, rule: "KR 완료되면 YT 예약 게시에 섬네일 연결" },
      { id: "k2", title: "밸런스 게임 쇼츠 템플릿", yt: { text: "편집에 템플릿 사용 중", status: "run" }, kr: { text: "자막 · 선택지 그래픽 템플릿 v2", status: "wait" }, rule: "KR 새 버전 → YT 편집 화면에 알림" },
      { id: "k3", title: "분양 프로젝트 쇼츠", yt: { text: "B-roll 정리 · Drive 저장", status: "blocked" }, kr: { text: "광고 이미지 재사용 컷 3장", status: "sched" }, rule: "YT 막히면 KR 쪽에 '기다리는 중' 표시" },
    ],
    messages: [
      { id: "m1", at: now - 5400_000, team: "yt", who: "롱폼 에디터", text: "@그래픽 디자이너(KR) 섬네일 문구 확정됐어요. 오늘 18시 전까지 부탁해요." },
      { id: "m2", at: now - 4500_000, team: "kr", who: "그래픽 디자이너", text: "v1 올렸어요. 색만 확인해 주세요." },
    ],
    notes: [],
  };
}

function seed(): OrgState {
  const now = Date.now();
  return {
    v: 1,
    agents: [
      A("market", "시장 조사 AI", "부동산 동향 · 경쟁 분석", ["팀장", "동향 조사", "자료 정리"]),
      A("sales", "분양 담당 AI", "프로젝트 자료 · 분양 정보", ["팀장", "자료 정리"]),
      A("planning", "기획 AI", "콘텐츠 전략 · 일정 기획", ["팀장", "일정"]),
      A("copy", "카피라이터 AI", "한국어 · 영어 문구", ["팀장", "한국어", "영어"]),
      A("design", "디자인 AI", "광고 이미지 · 브랜드 가이드", ["팀장", "섬네일", "레이아웃"]),
      A("video", "이지현 사무실 AI", "유튜브 · 쇼츠 · 릴스", ["팀장", "편집", "자막 · 썸네일"]),
      A("marketing", "마케팅 AI", "SNS · 광고 · 뉴스레터", ["팀장", "SNS"]),
      A("ops", "운영 관리 AI", "일정 · 업무 · 회의 기록", ["팀장", "기록"]),
      A("cs", "고객 문의 AI", "상담 정리 · 답변 초안", ["팀장", "답변"]),
      A("review", "검수 AI", "내용 · 규정 · 품질 확인", ["팀장", "규정"]),
    ],
    tasks: [
      { id: "t1", title: "분양 프로젝트 쇼츠용 B-roll 정리", agentId: "video", status: "blocked", steps: ["브리프 읽기", "목록 작성", "Drive 저장", "검수", "승인"], step: 2, reason: "Drive '편집 초안' 쓰기 OFF", next: "권한 해결 후" },
      { id: "t2", title: "급습 인터뷰 쇼츠 업로드 자료", agentId: "video", status: "review", steps: ["편집", "제목 · 태그", "매니저 컨펌", "영상 컨펌", "예약 게시"], step: 3, next: "영상 컨펌 대기" },
      { id: "t3", title: "이번 주 콘도 시세 요약", agentId: "market", status: "run", steps: ["자료 모으기", "요약", "검수"], step: 1, next: "오늘 15:00" },
      { id: "t4", title: "분양 자료 정리", agentId: "sales", status: "blocked", steps: ["원본 받기", "정리", "검수"], step: 0, reason: "Dropbox 관리자 승인 필요", next: "연결 승인 후" },
      { id: "t5", title: "주간 쇼츠 일정안", agentId: "planning", status: "sched", steps: ["일정 초안", "검수"], step: 0, next: "월 09:00" },
      { id: "t6", title: "쇼츠 제목 · 섬네일 문구 3안", agentId: "copy", status: "review", steps: ["초안", "검수", "승인"], step: 1, next: "검수 AI 확인 중" },
      { id: "t7", title: "12월 뉴스레터 초안", agentId: "marketing", status: "run", steps: ["초안", "검수", "승인"], step: 0, next: "오늘 17:00" },
      { id: "t8", title: "주간 회의록 정리", agentId: "ops", status: "sched", steps: ["정리"], step: 0, next: "금 16:00" },
      { id: "t9", title: "문의 답변 초안 2건", agentId: "cs", status: "approval", steps: ["초안", "승인"], step: 1, next: "승인 대기" },
      { id: "t10", title: "카피 3안 규정 확인", agentId: "review", status: "run", steps: ["확인"], step: 0, next: "진행 중" },
    ],
    connections: [
      { id: "notion", name: "Notion", status: "connected", account: "REMAX YC 워크스페이스", unit: "페이지 · 데이터베이스", scopes: ["'영상 브리프' 페이지", "'쇼츠 업무' DB"] },
      { id: "gmail", name: "Gmail", status: "none", account: "—", unit: "사서함 · 라벨", scopes: [] },
      { id: "drive", name: "Google Drive", status: "connected", account: "회사 Google 계정", unit: "공유 드라이브 · 폴더", scopes: ["마케팅 › 편집 초안", "마케팅 › 원본 촬영본"] },
      { id: "dropbox", name: "Dropbox", status: "approval", account: "회사 Dropbox", unit: "공유 폴더 · 폴더", scopes: ["YC 영상제작 › 2026 유투브"] },
    ],
    perms: [
      { id: "p1", agentId: "video", service: "notion", scope: "'영상 브리프' 페이지", read: true, write: false },
      { id: "p2", agentId: "video", service: "drive", scope: "마케팅 › 편집 초안", read: true, write: false },
      { id: "p3", agentId: "video", service: "drive", scope: "마케팅 › 원본 촬영본", read: true, write: false },
      { id: "p4", agentId: "video", service: "gmail", scope: "범위 없음", read: false, write: false },
      { id: "p5", agentId: "video", service: "dropbox", scope: "YC 영상제작", read: false, write: false },
      { id: "p6", agentId: "review", service: "drive", scope: "마케팅 › 편집 초안", read: true, write: false },
      { id: "p7", agentId: "market", service: "notion", scope: "'쇼츠 업무' DB", read: true, write: false },
    ],
    access: {
      market: { visibility: "public", hasPassword: false, guestRead: true, guestWrite: false, expires: "" },
      sales: { visibility: "admin", hasPassword: false, guestRead: false, guestWrite: false, expires: "" },
      planning: { visibility: "password", hasPassword: true, guestRead: true, guestWrite: false, expires: "" },
      copy: { visibility: "password", hasPassword: true, guestRead: true, guestWrite: false, expires: "" },
      design: { visibility: "password", hasPassword: true, guestRead: true, guestWrite: true, expires: "2026-12-31" },
      video: { visibility: "password", hasPassword: true, guestRead: true, guestWrite: true, expires: "2026-12-31" },
      marketing: { visibility: "public", hasPassword: false, guestRead: true, guestWrite: false, expires: "" },
      ops: { visibility: "admin", hasPassword: false, guestRead: false, guestWrite: false, expires: "" },
      cs: { visibility: "admin", hasPassword: false, guestRead: false, guestWrite: false, expires: "" },
      review: { visibility: "password", hasPassword: true, guestRead: true, guestWrite: false, expires: "" },
    },
    ...seedCowork(now),
    log: [
      { id: "l1", at: now - 3600_000, who: "이지현 사무실 AI", text: "Drive 저장 실패 — '편집 초안' 쓰기 권한 없음" },
      { id: "l2", at: now - 3700_000, who: "이지현 사무실 AI", text: "B-roll 목록 v2 작성 완료" },
      { id: "l3", at: now - 9000_000, who: "검수 AI", text: "급습 인터뷰 매니저 컨펌 통과" },
    ],
  };
}

/** 지금 이 에이전트의 상태 = 가장 급한 업무 상태 */
const PRIORITY: AgentStatus[] = ["blocked", "approval", "review", "run", "sched", "wait"];
export function agentStatus(state: OrgState, agentId: string): AgentStatus {
  const ts = state.tasks.filter((t) => t.agentId === agentId && !t.held);
  for (const p of PRIORITY) if (ts.some((t) => t.status === p)) return p;
  return "wait";
}
export function agentNext(state: OrgState, agentId: string): string {
  const t = state.tasks.find((x) => x.agentId === agentId && !x.held && x.status !== "wait");
  if (!t) return "배정된 업무 없음";
  return t.reason ? `${t.title} — ${t.reason}` : t.title;
}

/** AI 총괄 실장의 담당 추천 (요청 문구로 고르기) */
const HINTS: [string, string[]][] = [
  ["video", ["쇼츠", "영상", "유튜브", "유투브", "b-roll", "릴스", "편집"]],
  ["design", ["섬네일", "이미지", "디자인", "배너", "그래픽"]],
  ["copy", ["문구", "카피", "제목", "번역", "영어"]],
  ["market", ["시세", "동향", "조사", "경쟁"]],
  ["sales", ["분양", "매물", "프로젝트 자료"]],
  ["planning", ["일정", "기획", "전략"]],
  ["marketing", ["sns", "광고", "뉴스레터", "인스타"]],
  ["ops", ["회의", "기록", "운영"]],
  ["cs", ["문의", "상담", "답변"]],
  ["review", ["검수", "규정", "확인"]],
];
export function recommendAgent(text: string): string {
  const t = text.toLowerCase();
  for (const [id, words] of HINTS) if (words.some((w) => t.includes(w))) return id;
  return "planning";
}

type Ctx = {
  ready: boolean;
  state: OrgState;
  agent: (id: string) => Agent | undefined;
  rename: (id: string, name: string) => string | null; // 오류 메시지 또는 null
  reassign: (taskId: string, agentId: string) => void;
  toggleHold: (taskId: string) => void;
  addTask: (input: NewOrgTask) => void;
  rescheduleTask: (id: string, due: string) => void;
  editTaskSchedule: (id: string, title: string, due: string, time: string) => void;
  setPerm: (rowId: string, patch: { read?: boolean; write?: boolean }) => void;
  setAccess: (agentId: string, patch: Partial<Access>) => void;
  setConnection: (id: ServiceId, status: ConnStatus) => void;
  reset: () => void;
  addNote: (team: TeamId, text: string) => void;
  editNote: (team: TeamId, id: string, text: string) => void;
  deleteNote: (team: TeamId, id: string) => void;
  deleteTask: (id: string, calendar?: { team: TeamId; timestamp: number }) => void;
  restoreNote: (note: TeamNote) => void;
  restoreQueuedTask: (task: OrgTask) => void;
  addMessage: (team: TeamId, who: string, text: string) => void;
  requestLink: (from: TeamId, title: string) => void;
  markSideDone: (linkId: string, team: CoTeam) => void;
  notifyAdmin: (team: TeamId, text: string) => void;
};

const OrgCtx = createContext<Ctx | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  useTrashSync();
  const [state, setState] = useState<OrgState>(seed);
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = officeLocal.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as OrgState;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 데모 상태를 처음 한 번 불러와요
        if (parsed?.v === 1) setState(parsed.links ? parsed : { ...parsed, ...seedCowork(Date.now()) });
      }
    } catch {
      // 저장소를 못 읽으면 데모 기본값으로 시작해요
    }
    loaded.current = true;
    setReady(true);
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      officeLocal.setItem(KEY, JSON.stringify(state));
    } catch {
      // 저장 실패는 무시 (이번 화면에서는 그대로 보여요)
    }
  }, [state]);

  const log = (s: OrgState, who: string, text: string): OrgState => ({
    ...s,
    log: [{ id: `l${Date.now()}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), who, text }, ...s.log].slice(0, 200),
  });

  const agent = useCallback((id: string) => {
    const team=teamRecord(id);
    return team && id.startsWith("team-") ? {id,name:team.name,defaultName:team.name,role:"팀 워크스페이스",members:[]} : state.agents.find(a=>a.id===id);
  }, [state.agents]);

  const rename = useCallback(
    (id: string, raw: string) => {
      const name = raw.trim();
      if (!name) return "이름을 입력하세요. 공백만으로는 저장할 수 없어요.";
      if (name.length > 24) return "이름은 24자까지 쓸 수 있어요.";
      if (state.agents.some((a) => a.id !== id && a.name === name)) return "이미 다른 에이전트가 쓰는 이름이에요.";
      setState((s) => {
        const before = s.agents.find((a) => a.id === id)?.name ?? id;
        const next = { ...s, agents: s.agents.map((a) => (a.id === id ? { ...a, name } : a)) };
        return log(next, "관리자", `이름 변경: ${before} → ${name}`);
      });
      return null;
    },
    [state.agents],
  );

  const reassign = useCallback((taskId: string, agentId: string) => {
    setState((s) => {
      const t = s.tasks.find((x) => x.id === taskId);
      const to = s.agents.find((a) => a.id === agentId);
      if (!t || !to) return s;
      const next = { ...s, tasks: s.tasks.map((x) => (x.id === taskId ? { ...x, agentId } : x)) };
      return log(next, "관리자", `배정 변경: ${t.title} → ${to.name}`);
    });
  }, []);

  const toggleHold = useCallback((taskId: string) => {
    setState((s) => {
      const t = s.tasks.find((x) => x.id === taskId);
      if (!t) return s;
      const next = { ...s, tasks: s.tasks.map((x) => (x.id === taskId ? { ...x, held: !x.held } : x)) };
      return log(next, "관리자", `${t.held ? "보류 해제" : "보류"}: ${t.title}`);
    });
  }, []);

  const addTask = useCallback((input: NewOrgTask) => {
    setState((s) => {
      const to = s.agents.find((a) => a.id === input.agentId);
      const task: OrgTask = {
        id: `t${Date.now()}`,
        title: input.title,
        brief: input.brief,
        toolPlan: input.toolPlan,
        agentId: input.agentId,
        status: "sched",
        steps: ["접수", "작업", "검수", "승인"],
        step: 0,
        due: /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : undefined,
        next: input.due ? `마감 ${input.due}` : "다음 근무 시간",
      };
      return log({ ...s, tasks: [task, ...s.tasks] }, "AI 총괄 실장", `새 업무 배정: ${input.title} → ${to?.name ?? input.agentId}`);
    });
  }, []);

  const rescheduleTask = useCallback((id: string, due: string) => {
    setState(state => ({ ...state, tasks: state.tasks.map(task => task.id === id ? { ...task, due, next: `마감 ${due}${task.dueTime ? " " + task.dueTime : ""}` } : task) }));
  }, []);

  const editTaskSchedule = useCallback((id: string, title: string, due: string, time: string) => {
    setState(state => ({
      ...state,
      tasks: state.tasks.map(task => task.id === id ? { ...task, title, due, dueTime: time, next: `마감 ${due} ${time}` } : task),
    }));
  }, []);

  const setPerm = useCallback((rowId: string, patch: { read?: boolean; write?: boolean }) => {
    setState((s) => {
      const row = s.perms.find((p) => p.id === rowId);
      if (!row) return s;
      let read = patch.read ?? row.read;
      let write = patch.write ?? row.write;
      if (patch.read === false) write = false; // 읽기를 끄면 쓰기도 꺼져요
      if (patch.write === true) read = true;
      const who = s.agents.find((a) => a.id === row.agentId)?.name ?? row.agentId;
      const svc = s.connections.find((c) => c.id === row.service)?.name ?? row.service;
      // 쓰기를 켜서 막혀 있던 Drive 저장 업무가 풀리면 다시 진행해요 (데모)
      const tasks =
        write && row.service === "drive"
          ? s.tasks.map((t) => (t.agentId === row.agentId && t.status === "blocked" && t.reason?.includes("Drive") ? { ...t, status: "run" as const, reason: undefined, next: "다음 근무 시간에 저장 재시도" } : t))
          : s.tasks;
      const next = { ...s, tasks, perms: s.perms.map((p) => (p.id === rowId ? { ...p, read, write } : p)) };
      return log(next, "관리자", `권한 변경: ${who} · ${svc} ${row.scope} — 읽기 ${read ? "ON" : "OFF"} · 쓰기 ${write ? "ON" : "OFF"}`);
    });
  }, []);

  const setAccess = useCallback((agentId: string, patch: Partial<Access>) => {
    setState((s) => {
      const cur = s.access[agentId];
      if (!cur) return s;
      const nextAcc = { ...cur, ...patch };
      if (patch.guestRead === false) nextAcc.guestWrite = false;
      if (nextAcc.visibility === "public") nextAcc.guestWrite = false;
      const who = s.agents.find((a) => a.id === agentId)?.name ?? agentId;
      return log({ ...s, access: { ...s.access, [agentId]: nextAcc } }, "관리자", `접근 설정 저장: ${who} — ${VIS_LABEL[nextAcc.visibility]}`);
    });
  }, []);

  const setConnection = useCallback((id: ServiceId, status: ConnStatus) => {
    setState((s) => {
      const c = s.connections.find((x) => x.id === id);
      if (!c) return s;
      const next = { ...s, connections: s.connections.map((x) => (x.id === id ? { ...x, status } : x)) };
      return log(next, "관리자", `${c.name} ${status === "connected" ? "연결 (데모)" : status === "none" ? "연결 해제" : CONN_LABEL[status]}`);
    });
  }, []);

  const reset = useCallback(() => setState(seed()), []);

  const addNote = useCallback((team: TeamId, raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const note = { id: crypto.randomUUID(), at: Date.now(), team, text };
    setState(s => log({ ...s, notes: [note, ...s.notes] }, officeInfo(team).label, "업무 메모를 남겼어요."));
  }, []);

  const editNote = useCallback((team: TeamId, id: string, raw: string) => {
    const text = raw.trim();
    if (!text) return;
    setState(s => ({ ...s, notes: s.notes.map(note => note.id === id && note.team === team ? { ...note, text } : note) }));
  }, []);

  const deleteNote = useCallback((team: TeamId, id: string) => {
    const note = state.notes.find(item => item.id === id && item.team === team);
    if (!note) return;
    archiveLocalItem({ kind: "memo", team, title: note.text, detail: note.text }, { source: "note", note });
    setState(s => ({ ...s, notes: s.notes.filter(item => item.id !== id || item.team !== team) }));
  }, [state.notes]);

  const deleteTask = useCallback((id: string, calendar?: { team: TeamId; timestamp: number }) => {
    const task = state.tasks.find(item => item.id === id);
    if (!task) {
      if (calendar) throw Error("업무를 찾을 수 없어요. 최신 일정을 확인해 주세요.");
      return;
    }
    const due = calendar ? `기존 마감 ${officeTimestamp.format(calendar.timestamp)} (토론토)` : "";
    archiveLocalItem({ kind: "task", team: calendar?.team ?? "hq", title: task.title,
      detail: [agent(task.agentId)?.name, due, task.reason, task.next, task.brief?.goal].filter(Boolean).join("\n") },
      { source:"queue", task });
    setState(s => ({ ...s, tasks: s.tasks.filter(item => item.id !== id) }));
  }, [agent, state.tasks]);

  const restoreNote = useCallback((note: TeamNote) => {
    if (!ready) throw Error("메모를 불러오는 중이에요. 다시 시도해 주세요.");
    const saved = JSON.parse(officeLocal.getItem(KEY) ?? "null") as OrgState | null;
    const current = saved?.v === 1 ? saved : state;
    if (current.notes.some(item => item.id === note.id)) return;
    const next = { ...current, notes: [note, ...current.notes] };
    officeLocal.setItem(KEY, JSON.stringify(next));
    setState(next);
  }, [ready, state]);

  const restoreQueuedTask = useCallback((task: OrgTask) => {
    if (!ready) throw Error("업무 목록을 불러오는 중이에요. 다시 시도해 주세요.");
    const saved = JSON.parse(officeLocal.getItem(KEY) ?? "null") as OrgState | null;
    const current = saved?.v === 1 ? saved : state;
    if (current.tasks.some(item => item.id === task.id)) return;
    const next = { ...current, tasks: [task, ...current.tasks] };
    officeLocal.setItem(KEY, JSON.stringify(next));
    setState(next);
  }, [ready, state]);

  const addMessage = useCallback((team: TeamId, who: string, raw: string) => {
    const text = raw.trim();
    if (!text) return;
    setState((s) => {
      const msg: CoMessage = { id: `m${Date.now()}`, at: Date.now(), team, who, text };
      const other = team === "yt" ? "kr" : "yt";
      return log({ ...s, messages: [...s.messages, msg] }, officeInfo(team).label, text.includes("@") ? `캔버스 멘션 → ${TEAMS[other].label}에 알림` : "캔버스 대화");
    });
  }, []);

  const requestLink = useCallback((from: TeamId, raw: string) => {
    const title = raw.trim();
    if (!title) return;
    setState((s) => {
      const mine: LinkSide = { text: "요청 보냄", status: "wait" };
      const theirs: LinkSide = { text: "요청 받음 · 확인 필요", status: "approval" };
      const link: CoLink = { id: `k${Date.now()}`, title, yt: from === "yt" ? mine : theirs, kr: from === "kr" ? mine : theirs, rule: `${officeInfo(from).short} 요청 → ${TEAMS[from === "yt" ? "kr" : "yt"].short} 할 일에 자동 등록` };
      return log({ ...s, links: [link, ...s.links] }, officeInfo(from).label, `공동 작업 요청: ${title}`);
    });
  }, []);

  const markSideDone = useCallback((linkId: string, team: CoTeam) => {
    setState((s) => {
      const l = s.links.find((x) => x.id === linkId);
      if (!l) return s;
      const updated: CoLink = { ...l, [team]: { text: `${l[team].text.replace(/ · 확인 필요$/, "")} · 완료`, status: "wait" } };
      const other = team === "yt" ? "kr" : "yt";
      return log({ ...s, links: s.links.map((x) => (x.id === linkId ? updated : x)) }, officeInfo(team).label, `${l.title}: 우리 쪽 완료 → ${TEAMS[other].label} 화면에 반영`);
    });
  }, []);

  const notifyAdmin = useCallback((team: TeamId, text: string) => {
    setState((s) => log(s, officeInfo(team).label, `관리자에게 알림: ${text}`));
  }, []);

  const value = useMemo<Ctx>(
    () => ({ ready, state, agent, rename, reassign, toggleHold, addTask, rescheduleTask, editTaskSchedule, setPerm, setAccess, setConnection, reset, addNote, editNote, deleteNote, deleteTask, restoreQueuedTask, restoreNote, addMessage, requestLink, markSideDone, notifyAdmin }),
    [ready, state, agent, rename, reassign, toggleHold, addTask, rescheduleTask, editTaskSchedule, setPerm, setAccess, setConnection, reset, addNote, editNote, deleteNote, deleteTask, restoreQueuedTask, restoreNote, addMessage, requestLink, markSideDone, notifyAdmin],
  );
  return <OrgCtx.Provider value={value}>{children}</OrgCtx.Provider>;
}

export function useOrg(): Ctx {
  const c = useContext(OrgCtx);
  if (!c) throw new Error("useOrg must be used inside OrgProvider");
  return c;
}

export function timeAgo(at: number): string {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.round(h / 24)}일 전`;
}
