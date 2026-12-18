"use client";
import { officeLocal } from "../demo-view";


// 대표와의 대화 (팀마다 · 이 브라우저에 저장)
// - 대표의 AI · 자동 지시(매일 아침 오늘 할 일) · 대표 권한 4단계 · 회사 목표 · 대표 노트

import { teamRecord } from "./team-directory";
import { useMemo, useSyncExternalStore } from "react";
import type { TeamId } from "./org";

export type CeoLevel = 1 | 2 | 3 | 4;
export type CeoSettings = { ai: string; autoDaily: boolean; level: CeoLevel; dashboardOrder?: string[]; todos?: { text: string; done: boolean }[]; goals: { text: string; done: boolean }[]; note: string };

export const CEO_AI = [
  { id: "company", label: "자동 (Claude 기본 · 연결 전 데모)" },
  { id: "claude-opus", label: "Claude Opus — 판단이 많은 일" },
  { id: "claude-sonnet", label: "Claude Sonnet — 빠르고 균형" },
  { id: "claude-haiku", label: "Claude Haiku — 가벼운 일" },
  { id: "chatgpt", label: "ChatGPT (Codex) — 코드 · 자동화" },
];

export const CEO_LEVELS: Record<CeoLevel, { name: string; desc: string }> = {
  1: { name: "계획", desc: "대표는 계획만 세워요. 실행은 내가 확인한 뒤에." },
  2: { name: "수동", desc: "새 일은 알아서 나눠요. 기존 직원 변경은 내게 확인." },
  3: { name: "자동", desc: "직원 배치 · AI 세팅까지 알아서. 결재만 내게." },
  4: { name: "전부", desc: "결재까지 대표가 처리하고 중요한 것만 보고해요." },
};

const DEFAULT: Record<"yt"|"kr"|"hq", CeoSettings> = {
  yt: { ai: "company", autoDaily: false, level: 2, goals: [{ text: "쇼츠 주 5편 꾸준히 올리기", done: false }, { text: "구독자 1,000명 늘리기", done: false }, { text: "분양 프로젝트 투어 2편 완성", done: false }], note: "" },
  kr: { ai: "company", autoDaily: false, level: 2, goals: [{ text: "섬네일 시안 하루 안에 넘기기", done: false }, { text: "임대 가이드 캐러셀 시리즈 7편", done: false }, { text: "오픈하우스 전단 템플릿 정리", done: false }], note: "" },
  hq: { ai: "company", autoDaily: false, level: 2, goals: [{ text: "YT · KR 결재 하루 안에 처리", done: false }, { text: "Drive · Dropbox 연결 마무리", done: false }, { text: "12월 콘텐츠 일정 확정", done: false }], note: "" },
};

const KEY = (t: TeamId) => `yc-ceo-v1:${t}`;
const EVT = "yc-ceo-change";
const sub = (cb: () => void) => {
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", cb);
  };
};
const read = (t: TeamId) => {
  try {
    return officeLocal.getItem(KEY(t));
  } catch {
    return null;
  }
};

export function useCeoSettings(team: TeamId): [CeoSettings, (p: Partial<CeoSettings>) => void] {
  const defaults = DEFAULT[team === "hq" || team === "yt" || team === "kr" ? team : teamRecord(team)?.template ?? "yt"];
  const raw = useSyncExternalStore(sub, () => read(team), () => null);
  const value = useMemo<CeoSettings>(() => {
    try {
      return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<CeoSettings>) } : defaults;
    } catch {
      return defaults;
    }
  }, [raw, defaults]);
  const set = (p: Partial<CeoSettings>) => {
    try {
      officeLocal.setItem(KEY(team), JSON.stringify({ ...defaults, ...JSON.parse(read(team) || "{}"), ...p }));
    } catch {
      /* 저장 못 해도 화면은 그대로 */
    }
    window.dispatchEvent(new Event(EVT));
  };
  return [value, set];
}
