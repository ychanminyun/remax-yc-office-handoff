"use client";

import { officeId,useDirectory } from "./team-directory";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import {
  CHANNEL_META,
  ROLES,
  RUN_META,
  STATUS_META,
  type Channel,
  type RunStatus,
  type Task,
  type TaskStatus,
} from "./domain";
import { useOffice } from "./store";
import { useApprovalPendingCount } from "./approval-pending-count";
import { AppearanceSelect } from "../app/appearance-select";
import { ChatAccount } from "./chat-account";
import { useLegacyCardApprovalSync } from "./use-legacy-card-approval-sync";
import { HumanUserMenu, OfficePresence } from "./human-users";
import { WorldClock } from "./world-clock";
import { NavTrail } from "./nav-trail";

export function StatusBadge({ status }: { status: TaskStatus }) {
  const m = STATUS_META[status];
  return <span className={`badge tone-${m.tone}`}>{m.label}</span>;
}
export function RunBadge({ status }: { status: RunStatus }) {
  const m = RUN_META[status];
  return <span className={`badge tone-${m.tone}`}>{m.label}</span>;
}
export function ChannelTag({ channel }: { channel: Channel }) {
  return <span className={`chan chan-${channel}`}>{CHANNEL_META[channel].label}</span>;
}

export function Panel({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <header className="panel-head">
          <h2>{title}</h2>
          {action}
        </header>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

// icon은 예전 호출과 맞추려고 받기만 하고 그리지 않아요 (화면 규칙: 이모지 아이콘 안 씀).
export function Empty({ title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Restricted({ what = "이 화면" }: { what?: string }) {
  return (
    <div className="page">
      <Empty icon="🔒" title="접근 권한이 없습니다">
        {what}은(는) 매니저 권한이 필요합니다. 상단에서 사용자를 바꾸거나 매니저에게 요청하세요.
      </Empty>
    </div>
  );
}

export function NotFound({ what = "항목" }: { what?: string }) {
  return (
    <div className="page">
      <Empty icon="🔎" title={`${what}을(를) 찾을 수 없습니다`}>
        삭제되었거나 볼 수 있는 권한이 없습니다.
      </Empty>
    </div>
  );
}

export function PageHead({ eyebrow, title, children }: { eyebrow?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <p className="eyebrow-s">{eyebrow}</p>}
        <h1>{title}</h1>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

export function TaskRow({ task, extra }: { task: Task; extra?: ReactNode }) {
  const { state, now } = useOffice();
  const camp = state.campaigns.find((c) => c.id === task.campaignId);
  const late = Date.parse(task.dueAt) < now && !["APPROVED", "PLANNED", "PUBLISHED", "CANCELED"].includes(task.status);
  return (
    <Link href={`/tasks/${task.id}`} className="task-row">
      <ChannelTag channel={task.channel} />
      <span className="task-row-main">
        <b>{task.title ?? camp?.name ?? "캠페인"}</b>
        <small>
          {task.format}
          {task.sourceTaskId ? " · 롱폼 파생" : ""}
          {task.flags.length ? ` · 확인 필요: ${task.flags[0]}` : ""}
        </small>
      </span>
      <span className={`due ${late ? "late" : ""}`}>{formatDue(task.dueAt)}</span>
      <StatusBadge status={task.status} />
      {extra}
    </Link>
  );
}

export function formatDue(iso: string) {
  const diff = Math.round((Date.parse(iso) - Date.now()) / 86400000);
  if (diff < 0) return `${-diff}일 지남`;
  if (diff === 0) return "오늘 마감";
  return `D-${diff}`;
}

const NAV: { href: string; label: string; also?: string[] }[] = [
  { href: "/hq", label: "관리자 홈", also: ["/chief", "/agents","/office/pages/ceo","/office/pages/lounge","/office/pages/results"] },
  { href: "/office/pages/staff", label: "직원 관리", also:["/office/pages/profile"] },
  { href: "/office/pages/depts", label: "부서 관리" },
  { href:"/teams", label:"팀 추가" },
  { href: "/queue", label: "업무 · 실행 대기열", also: ["/campaigns", "/tasks", ...ROLES.map(r=>"/office/"+r)] },
  { href: "/reviews", label: "승인함" },
  { href: "/calendar", label: "일정" },
  { href: "/connections", label: "연결 및 권한", also: ["/access","/office/pages/connect"] },
  { href: "/activity", label: "활동 기록" },
  { href: "/prompts", label: "프롬프트 모음함" },
  { href: "/trash", label: "휴지통" },
];
const NAV_MORE = [
  { href: "/canvas", label: "캔버스" },
  { href: "/assets", label: "자료실" },
  { href: "/settings", label: "설정" },
];

export function Shell({ children }: { children: ReactNode }) {
  const { state, me, ready, toasts, theme } = useOffice();
  const path = usePathname() ?? "";
  const content = useRef<HTMLElement>(null);
  const query=useSearchParams();
  const linkedDepartment = path === "/hq" && query.get("officeTeam") === "hq" && query.has("room");
  useEffect(() => {
    if (!linkedDepartment) content.current?.scrollTo(0, 0);
  }, [path, linkedDepartment]);
  const selectedTeam=query.get("officeTeam") || query.get("as") || query.get("team") || ({design:"kr"} as Record<string,string>)[path.match(/^\/agents\/([^/]+)/)?.[1] ?? ""];
  useDirectory();
  const officeTeam=officeId(selectedTeam);
  const myOpen = state.tasks.filter((t) => t.assigneeRole === me.role && (t.status === "CHANGES_REQUESTED" || t.status === "QUEUED" || t.status === "DRAFTING")).length;
  const isMgr = me.role === "manager";
  const pending = useApprovalPendingCount(isMgr);
  return (
    <div className="ws admin-ws" data-theme={theme}>
      <OfficePresence/>
      <aside className="ws-side">
        <Link href="/hq" className="ws-brand" aria-label="YC Office 관리자 홈으로">
          <span className="yc-wordmark" role="img" aria-label="REMAX YC Realty" />
        </Link>
        <nav className="ws-nav" aria-label="주요 메뉴">
          {NAV.map((n) => {
            const active=path===n.href || (n.href!=="/" && path.startsWith(n.href+"/"))
              || (n.also ?? []).some(a=>path===a || path.startsWith(a+"/"))
              || (n.href==="/queue" && path==="/office");
            const href=n.href === "/reviews" && pending ? "/reviews?inbox=human" : n.href.startsWith("/office/pages/")?n.href+"?as="+officeTeam:n.href;
            const count = n.href === "/queue" && !isMgr ? myOpen : 0;
            return (
              <Link key={n.href} href={href} className={active ? "active" : ""} aria-current={active ? "page" : undefined}>
                <em>{n.label}</em>
                {n.href === "/reviews" && isMgr && pending > 0 && <span className="nav-count approval-pending-count" aria-label={`검토 대기 중인 팀 승인 요청 ${pending}건`}>{pending}</span>}
                {count > 0 && <i className="nav-count">{count}</i>}
              </Link>
            );
          })}
        </nav>
        <nav className="ws-nav ws-nav-more" aria-label="더 보기">
          <span className="ws-nav-label">더 보기</span>
          {NAV_MORE.map((n) => (
            <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? "page" : undefined} className={path.startsWith(n.href) ? "active" : ""}>
              <em>{n.label}</em>
            </Link>
          ))}
        </nav>
        <ChatAccount/>
      </aside>
      <div className="ws-main">
        <div className="admin-chrome">
          <AdminSessionBanner />
          <header className="ws-top">
            <WorldClock/>
            <div className="ws-top-actions">
              <HumanUserMenu />
              <AppearanceSelect />
            </div>
          </header>
        </div>
        <main ref={content} className="ws-content"><NavTrail />{ready ? children : <div className="page"><div className="skeleton" /><div className="skeleton" /></div>}</main>
      </div>
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}


function AdminSessionBanner() {
  const notice = useLegacyCardApprovalSync();
  if (notice) return <div className="banner warn" role="status">{notice}</div>;
  return null;
}
