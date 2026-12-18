"use client";

import { Suspense, useEffect } from "react";
import type { CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { safeInternalPath, useAuthMe } from "../login/auth-client";
import "../login/login.css";

const DURATION = 4.2; // 초

// 건물 · 창문은 매번 같은 모양으로 (새로고침해도 똑같이 보이게)
const BUILDINGS: { w: number; h: number; cols: number; top?: boolean }[] = [
  { w: 44, h: 120, cols: 2 }, { w: 36, h: 170, cols: 2 }, { w: 60, h: 104, cols: 3 }, { w: 42, h: 220, cols: 2, top: true },
  { w: 56, h: 150, cols: 3 }, { w: 32, h: 196, cols: 2 }, { w: 70, h: 128, cols: 3 }, { w: 40, h: 176, cols: 2 },
  { w: 54, h: 96, cols: 3 }, { w: 38, h: 206, cols: 2 }, { w: 62, h: 140, cols: 3 }, { w: 46, h: 112, cols: 2 },
];
const CITY = (() => {
  let seed = 7;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  return BUILDINGS.map((b) => {
    const rows = Math.max(1, Math.floor((b.h - 24) / 22));
    const delays = Array.from({ length: rows * b.cols }, () => +(0.15 + rand() * (DURATION - 0.3)).toFixed(2));
    return { ...b, delays };
  });
})();

const TEAM_STEPS = [
  { t: "로그인 확인", sub: "팀 계정", a: 0, b: 0.9 },
  { t: "팀 AI 출근 확인", sub: "우리 팀 담당 AI", a: 0.9, b: 2.1 },
  { t: "캔버스 연결 확인", sub: "두 팀이 함께 보는 작업", a: 2.1, b: 3.4 },
  { t: "오늘 업무 · 일정 불러오기", sub: "우리 팀 할 일", a: 3.4, b: DURATION },
];

const STEPS = [
  { t: "로그인 확인", sub: "사무실 비밀번호 · 역할", a: 0, b: 0.9 },
  { t: "에이전트 출근 확인", sub: "총괄 실장 + 전문 AI", a: 0.9, b: 2.1 },
  { t: "Notion · Drive · Dropbox 연결 상태 확인", sub: "연결 설정 기준", a: 2.1, b: 3.4 },
  { t: "오늘 일정 · 승인 대기 불러오기", sub: "오늘 할 일 정리", a: 3.4, b: DURATION },
];

function LoadingInner() {
  const params = useSearchParams();
  const me = useAuthMe();
  const to = safeInternalPath(params.get("to"), me?.home ?? "/hq");
  const who = me?.user ? (me.user.role === "admin" ? `${me.user.name}님` : me.user.roleLabel) : "";
  // 팀 화면으로 들어가는 길이면 그 팀 사무실 문구로
  const toTeam = to === "/team" || to.startsWith("/team/") || to.startsWith("/team?");
  const teamId = me?.user?.role === "kr" || /[?&]as=kr\b/.test(to) ? "kr" : "yt";
  const teamName = me?.user?.role !== "admin" ? me?.user?.name ?? "팀 사무실" : teamId === "kr" ? "이경은 사무실" : "이지현 사무실";
  const steps = toTeam ? TEAM_STEPS : STEPS;

  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const id = window.setTimeout(() => window.location.replace(to), reduce ? 400 : DURATION * 1000 + 400);
    return () => window.clearTimeout(id);
  }, [to]);

  return (
    <main className="yc-auth yc-loading" style={{ ["--yc-dur" as string]: `${DURATION}s` } as CSSProperties}>
      <div className="top">
        <span className="yc-logo">
          <span className="yc-wordmark" role="img" aria-label="REMAX YC Realty" />
        </span>
      </div>
      <div className="kicker">{toTeam ? `REMAX YC REALTY · ${teamName}` : "REMAX YC REALTY · MARKETING"}</div>
      <h1>사무실 불을 켜는 중</h1>
      <p className="lead">
        {toTeam ? `${teamName}을 준비하고 있어요.` : who ? `${who}, 오늘의 사무실을 준비하고 있어요.` : "오늘의 사무실을 준비하고 있어요."}
      </p>

      <div className="yc-city" aria-hidden="true">
        {CITY.map((b, i) => (
          <div
            key={i}
            className={`yc-bld${b.top ? " top" : ""}`}
            style={{ width: b.w, height: b.h, gridTemplateColumns: `repeat(${b.cols}, 8px)` }}
          >
            {b.delays.map((d, j) => (
              <i key={j} className="yc-win" style={{ animationDelay: `${d}s` }} />
            ))}
          </div>
        ))}
      </div>

      <div className="yc-progress" role="progressbar" aria-label="YC Office 불러오는 중" aria-valuemin={0} aria-valuemax={100}>
        <div className="row">
          <span>불러오는 중…</span>
          <b className="yc-pct" />
        </div>
        <div className="yc-track">
          <div className="yc-fill" />
        </div>
      </div>
      <ul className="yc-steps">
        {steps.map((s) => (
          <li key={s.t} style={{ animationDelay: `${s.a}s` }}>
            <span className="dot" style={{ animationDelay: `${s.b}s` }} />
            <b>
              {s.t}
              <br />
              <small style={{ color: "#aeb8d0", fontWeight: 400 }}>{s.sub}</small>
            </b>
            <span className="ok" style={{ animationDelay: `${s.b}s` }}>
              완료
            </span>
          </li>
        ))}
      </ul>
      <a className="yc-btn ghost go" href={to}>
        바로 들어가기
      </a>
    </main>
  );
}

export default function LoadingPage() {
  return (
    <Suspense fallback={null}>
      <LoadingInner />
    </Suspense>
  );
}
