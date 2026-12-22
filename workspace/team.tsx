"use client";

// 팀 계정 화면 틀 (이지현 사무실 · 이경은 사무실)
// - 관리자 메뉴 · 승인 · 권한 · 접근 설정은 아예 그리지 않아요.
// - 어느 팀인지: 팀 비밀번호로 인증한 역할을 사용하고, 관리자만 ?as=yt|kr 미리보기.

import { ChatAccount } from "./chat-account";
import { OfficePresence } from "./human-users";
import { EditableOfficeName } from "./office-display-name";
import { officeInfo, officeId, useDirectory } from "./team-directory";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useSyncExternalStore, type ReactNode } from "react";
import { useAuthMe } from "../app/login/auth-client";
import { useLegacyCardApprovalSync } from "./use-legacy-card-approval-sync";
import { AppearanceSelect } from "../app/appearance-select";
import { useOfficeTheme } from "../app/office-theme";
import { type TeamId } from "./org";
import { WorldClock } from "./world-clock";
import { NavTrail } from "./nav-trail";
import { isContentTeam } from "../app/street/district";

type TeamCtx = { team: TeamId; preview: boolean; q: string };
const Ctx = createContext<TeamCtx | null>(null);

function teamView(role: string | undefined, asParam: string | null, memberId?:string): TeamCtx {
  const real = role === "yt" || role === "kr";
  const team = officeId(real ? memberId ?? role : asParam,"yt");
  return {team, preview: !real, q: real ? "" : `?as=${team}`};
}

export function useTeam(): TeamCtx {
  const context = useContext(Ctx);
  const params = useSearchParams();
  const me = useAuthMe(!context);
  return context ?? teamView(me?.user?.role, params.get("as"),me?.user?.teamId);
}

const subscribeHydration = () => () => {};
function Inner({ children }: { children: ReactNode }) {
  const directory = useDirectory();
  const interactive = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const me = useAuthMe();
  const approvalSyncNotice = useLegacyCardApprovalSync();
  const params = useSearchParams();
  const path = usePathname() ?? "";
  const { theme } = useOfficeTheme();
  const { team, preview, q } = teamView(me?.user?.role,params.get("as"),me?.user?.teamId);
  const real = !preview;
  const t = officeInfo(team);
  const contentTeam = isContentTeam(team);

  const dashboardOpen = path === "/team" && params.get("view") === "dashboard";
  const nav = [
    { href: "/team", label: "사무실" },
    { href: "/team", label: "대시보드", view: "dashboard" },
    { href:"/team/office/staff",label:"직원 관리" },
    { href:"/team/office/depts",label:"부서 관리" },
    ...(!contentTeam ? [{ href: "/team/detail", label: "개요" }] : []),
    { href: "/team/tasks", label: "업무" },
    { href: "/team/queue", label: "업무 · 실행 대기열" },
    { href: "/team/approvals", label: "결재함" },
    { href: "/team/schedule", label: "일정" },
    ...(!contentTeam ? [{ href: "/team/log", label: "활동 기록" }] : []),
    { href: "/team/office/connect", label: "연결 센터" },
    { href: "/team/prompts", label: "프롬프트 모음함" },
    { href: "/team/assets", label: "자료실" },
    { href: "/team/trash", label: "휴지통" },
  ];
  const other = new URLSearchParams({as:team === "yt" ? "kr" : "yt"});
  for (const key of ["view","inbox","status","staffView","tab"]) {
    const value = params.get(key);
    if (value) other.set(key,value);
  }
  const oldTab = path === "/team/detail" ? params.get("tab") : null;
  const isOn = (href: string, view?: string) => {
    if (href === "/team" && path === "/team") return dashboardOpen === (view === "dashboard");
    return oldTab ? href === `/team/${oldTab}` : href === path || (href === "/team/office/staff" && path === "/team/office/profile");
  };

  if (!me || (me.user?.teamId?.startsWith("team-") || params.get("as")?.startsWith("team-")) && !directory.length) return <p>사무실 여는 중…</p>;
  return (
    <Ctx.Provider value={{ team, preview, q }}>
      <div className="ws team-ws" data-theme={theme}>
        <aside className="ws-side">
          <Link href={`/team${q}`} className="ws-brand" aria-label="YC Office 첫 화면으로">
            <span className="yc-wordmark" role="img" aria-label="REMAX YC Realty" />
          </Link>
          <div className="team-menu-scroll">
          <nav className="ws-nav" aria-label="팀 메뉴">
            {nav.map(({href, label, view}) => {
              const query = new URLSearchParams(q);
              if (view) query.set("view", view);
              const active = isOn(href, view);
              return <Link key={label} href={query.size ? href + "?" + query : href} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
                <em>{label}</em>
              </Link>;
            })}
          </nav>
          {!team.startsWith("team-") && <nav className="ws-nav ws-nav-more" aria-label="캔버스">
            <Link href={`/team/cowork${q}`} className={path === "/team/cowork" ? "active" : ""} aria-current={path === "/team/cowork" ? "page" : undefined}>
              <em>캔버스</em>
            </Link>
          </nav>}
          </div>
          {real ? <ChatAccount key={team} floor={team}/> :
            <section className="ws-chat-account" aria-label="내 ChatGPT 계정">
              <strong>내 ChatGPT 계정</strong>
              <details><summary>ChatGPT 계정 연결</summary>
                <span>미리보기에서는 이메일을 표시하지 않습니다. 본인 사무실에 로그인해 연결하세요.</span>
              </details>
            </section>}
        </aside>
        <OfficePresence/>
        <div className="ws-main">
          {preview && (
            <div className="team-preview" role="status">
              {me.demo ? "데모 · " : "관리자가 "} <b>{t.label}</b> 화면으로 보는 중 ·{" "}
              <Link href={`${path === "/team/office/profile" ? "/team/office/staff" : path}?${other}`}>{officeInfo(team === "yt" ? "kr" : "yt").label}로 바꾸기</Link> ·{" "}
              <Link href="/hq">관리자 화면으로 돌아가기</Link>
              {me.demo && <> · <a href="/demo/end">데모 종료</a></>}
            </div>
          )}
          <header className="ws-top">
            <WorldClock/>
            <div className="ws-top-actions">
              <EditableOfficeName team={team} pill/>
              <AppearanceSelect />
            </div>
          </header>
          <main className="ws-content">
            <NavTrail scope={preview ? "admin" : team} />
            {approvalSyncNotice && <div className="banner warn" role="status">{approvalSyncNotice}</div>}
            {interactive ? children : <div className="page" aria-busy="true">사무실 여는 중…</div>}
          </main>
        </div>
      </div>
    </Ctx.Provider>
  );
}

export function TeamShell({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Inner>{children}</Inner>
    </Suspense>
  );
}
