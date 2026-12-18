"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OfficeWorld from "../game/OfficeWorld";
import {
  buildReport,
  fetchIntegrations,
  publish,
  type IntegrationStatus,
  type PublishResult,
} from "../game/report";
import { Company, PHASES, type Agent, type DeptStatus, type Snapshot } from "../game/sim";
import { CEO, DEPT_BRIEF, DEPT_LEAD, STAFF, type StaffSeed } from "../game/staff";
import { DEPT_ROOMS, ROOMS } from "../game/world";
import FolderPanel, { useFolderCounts, type FolderRoom } from "../../folders/FolderPanel";
import { FOLDERS_EVENT, fireStaff, loadEngineTasks, saveName, useAgentNames, useRoster } from "../../folders/agentBridge";
import HireModal from "../../folders/HireModal";
import { COMPANY, STORAGE_LINK } from "../../company.config";
import { AppearanceSelect } from "../appearance-select";
import { useOfficeTheme } from "../office-theme";
import { useAuthMe } from "../login/auth-client";
import TeamLive from "./TeamLive";
import { NavTrail } from "../../workspace/nav-trail";

type View = "team" | "live" | "dashboard";

const statusClass: Record<DeptStatus, string> = {
  "완료": "done",
  "진행 중": "working",
  "승인 대기": "approval",
  "연동 대기": "blocked",
  "대기": "waiting",
};

/** 링크만 걸려 있는 항목 (서버 연동과 무관) */
const integrations2Static = STORAGE_LINK
  ? [{ name: "결과물 보관함", status: "링크 연결", tone: "mint", href: STORAGE_LINK }]
  : [];

function PixelEmployee({ hair, shirt, accent }: { hair: string; shirt: string; accent: string }) {
  const style = {
    "--pixel-hair": hair,
    "--pixel-shirt": shirt,
    "--pixel-accent": accent,
  } as CSSProperties;
  return (
    <span className="pixel-employee" style={style} aria-hidden="true">
      <i className="pixel-shadow" />
      <i className="pixel-legs" />
      <i className="pixel-body" />
      <i className="pixel-arm left" />
      <i className="pixel-arm right" />
      <i className="pixel-face">
        <b className="pixel-eyes" />
      </i>
      <i className="pixel-hair" />
      <i className="pixel-headset" />
    </span>
  );
}

export default function Home() {
  const [engine] = useState(() => new Company());
  const [snap, setSnap] = useState<Snapshot>(() => engine.snapshot());
  const [view, setView] = useState<View>("team");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [folderRoom, setFolderRoom] = useState<FolderRoom | null>(null);
  const names = useAgentNames();
  const roster = useRoster();
  const [hireDept, setHireDept] = useState<string | null>(null);
  const themeCtl = useOfficeTheme();
  const authMe = useAuthMe();

  /** 지금 회사 명단: 기본 명단 − 내보낸 팀원 + 새로 뽑은 팀원 */
  const staffList = useMemo(
    () => [...STAFF.filter((s) => s.rank !== "member" || !roster.removed.includes(s.id)), ...roster.added],
    [roster],
  );

  // 명단 변경(입사·퇴사)을 엔진에 반영
  useEffect(() => {
    engine.applyRoster(roster.added, roster.removed);
  }, [engine, roster]);

  // 직접 바꾼 직원 이름을 엔진(말풍선·이름표)에 반영
  useEffect(() => {
    for (const s of [...staffList, CEO]) engine.renameAgent(s.id, names[s.id] ?? "");
  }, [engine, names, staffList]);

  // 폴더의 에이전트 작업 → 직원 캐릭터 동작 (변경 즉시 + 2초마다 이어서 작업)
  useEffect(() => {
    const sync = () => engine.syncTasks(loadEngineTasks());
    sync();
    const t = window.setInterval(sync, 2000);
    window.addEventListener(FOLDERS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(FOLDERS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [engine]);
  const [follow, setFollow] = useState(true);
  const [briefing, setBriefing] = useState(false);
  const [filter, setFilter] = useState<"전체" | DeptStatus>("전체");
  const [toast, setToast] = useState("");
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [publishState, setPublishState] = useState<{ busy: boolean; result: PublishResult | null; error: string }>({
    busy: false,
    result: null,
    error: "",
  });
  const publishedRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      engine.tick(dt);
      acc += dt;
      if (acc >= 0.18) {
        acc = 0;
        setSnap(engine.snapshot());
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  useEffect(() => {
    engine.setBriefingHandler(() => setBriefing(true));
    return () => engine.setBriefingHandler(null);
  }, [engine]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2400);
  }, []);

  const onSelect = useCallback((agent: Agent) => setSelectedId(agent.id), []);

  // 연동 설정 여부를 서버에서 받아온다 (값이 아니라 설정 여부만)
  useEffect(() => {
    fetchIntegrations()
      .then(setIntegrations)
      .catch(() => setIntegrations(null));
  }, []);

  const sendReport = useCallback(
    async (auto: boolean) => {
      setPublishState((state) => ({ ...state, busy: true, error: "" }));
      try {
        const result = await publish(buildReport(engine.snapshot()));
        setPublishState({ busy: false, result, error: "" });

        const parts: string[] = [];
        parts.push(result.notion.ok ? "Notion 저장 완료" : `Notion ${result.notion.detail ?? "실패"}`);
        parts.push(result.discord.ok ? "Discord 전송 완료" : `Discord ${result.discord.detail ?? "실패"}`);
        engine.pushLog(
          result.notion.ok && result.discord.ok ? "📤" : "⚠️",
          `완료 보고 발행 — ${parts.join(" / ")}`,
          result.notion.ok && result.discord.ok ? "mint" : "lav",
        );
        engine.pushChat("staff", "김세리", `보고서 발행 결과입니다.\n· ${parts.join("\n· ")}`);
        if (!auto) showToast(result.notion.ok || result.discord.ok ? "보고서를 발행했어요" : "발행 실패 — 연동 설정 필요");
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setPublishState({ busy: false, result: null, error: message });
        engine.pushLog("⚠️", `완료 보고 발행 실패 — ${message}`, "lav");
        if (!auto) showToast("발행 실패 — 연동 설정을 확인해주세요");
      }
    },
    [engine, showToast],
  );

  // 하루가 끝나면 자동으로 한 번 발행한다
  useEffect(() => {
    if (snap.dayComplete && !publishedRef.current) {
      publishedRef.current = true;
      void sendReport(true);
    }
    if (!snap.dayComplete && snap.running) publishedRef.current = false;
  }, [snap.dayComplete, snap.running, sendReport]);

  const askAgent = useCallback(
    (agent: Agent) => {
      engine.command(`${agent.name} 지금 뭐해?`);
      setSelectedId(null);
      window.setTimeout(
        () => document.getElementById("ceo-console")?.scrollIntoView({ behavior: "smooth", block: "center" }),
        60,
      );
    },
    [engine],
  );

  const start = () => {
    engine.start();
    setBriefing(false);
    setView("live");
    showToast(`07:00 — 직원 ${staffList.length}명이 출근했어요`);
  };

  const approve = () => {
    engine.approve();
    showToast("승인 완료! 제작팀이 바로 움직여요");
  };

  const teams = useMemo(
    () =>
      DEPT_ROOMS.map((room) => {
        const lead = names[DEPT_LEAD[room.id].id] ? { ...DEPT_LEAD[room.id], name: names[DEPT_LEAD[room.id].id] } : DEPT_LEAD[room.id];
        const status = snap.deptStatus[room.id] ?? "대기";
        return {
          id: room.id,
          icon: room.icon,
          name: room.name,
          room: room.short,
          lead,
          status,
          ...DEPT_BRIEF[room.id],
        };
      }),
    [snap.deptStatus, names],
  );

  const filteredTeams = filter === "전체" ? teams : teams.filter((team) => team.status === filter);
  const selected = selectedId ? engine.agentById.get(selectedId) ?? null : null;
  const todo = snap.approvalPending ? 1 : 0;
  const onDuty = engine.agents.filter((a) => a.status !== "출근 전").length;

  return (
    <main className="page-shell">
      <div className="wrap">
        <nav className="app-nav" aria-label="AI Company 화면 전환">
          <Link className="brand-chip" href="/hq" aria-label="관리자 홈으로" style={{ textDecoration: "none", color: "inherit" }}>
            <span className="yc-wordmark" role="img" aria-label="REMAX YC Realty" />
            <b>관리자 홈</b>
          </Link>
          <div className="nav-tabs">
            <button className={view === "team" ? "active" : ""} onClick={() => setView("team")}>
              팀 사무실
            </button>
            <button className={view === "live" ? "active" : ""} onClick={() => setView("live")}>
              라이브 사무실
            </button>
            <button className={view === "dashboard" ? "active" : ""} onClick={() => setView("dashboard")}>
              대시보드
            </button>
            <button
              className={`todo-tab ${todo ? "urgent" : ""}`}
              onClick={() => {
                setView("live");
                window.setTimeout(
                  () => document.getElementById("ceo-approval")?.scrollIntoView({ behavior: "smooth", block: "center" }),
                  60,
                );
              }}
            >
              대표 할 일 <i>{todo}</i>
            </button>
            <label className="theme-pick"><span aria-hidden="true">화면</span><AppearanceSelect className="" /></label>
            {authMe?.user && (
              <a className="theme-pick" href="/api/auth/logout" title="로그아웃" style={{ paddingRight: 10, textDecoration: "none" }}>
                {authMe.user.roleLabel} · 로그아웃
              </a>
            )}
          </div>
        </nav>
        <NavTrail className="on-live" />

        {view === "team" ? (
          <TeamLive theme={themeCtl.theme} />
        ) : view === "live" ? (
          <LiveView
            engine={engine}
            snap={snap}
            follow={follow}
            setFollow={setFollow}
            selectedId={selectedId}
            onSelect={onSelect}
            onStart={start}
            onApprove={approve}
            onDuty={onDuty}
            onPublish={() => void sendReport(false)}
            publishBusy={publishState.busy}
            publishResult={publishState.result}
            onOpenFolder={setFolderRoom}
            staffList={staffList}
            onHire={setHireDept}
          />
        ) : (
          <DashboardView
            teams={teams}
            filteredTeams={filteredTeams}
            filter={filter}
            setFilter={setFilter}
            snap={snap}
            onStart={start}
            onApprove={approve}
            onSelect={(id) => setSelectedId(id)}
            integrations={integrations}
            publishResult={publishState.result}
            headcount={staffList.length}
          />
        )}
      </div>

      {hireDept ? (
        <HireModal
          dept={DEPT_ROOMS.find((r) => r.id === hireDept)!}
          looks={[...new Map(STAFF.map((x) => [`${x.hair}${x.shirt}${x.accent}`, { hair: x.hair, shirt: x.shirt, accent: x.accent }])).values()].slice(0, 12)}
          gone={STAFF.filter((x) => x.deptId === hireDept && roster.removed.includes(x.id)).map((x) => ({ ...x, name: names[x.id] ?? x.name }))}
          onClose={() => setHireDept(null)}
          onDone={(msg) => {
            setHireDept(null);
            showToast(msg);
          }}
        />
      ) : null}

      {folderRoom ? (
        <FolderPanel
          room={folderRoom}
          staff={(folderRoom.id === "ceo"
            ? [CEO]
            : DEPT_ROOMS.some((r) => r.id === folderRoom.id)
              ? staffList.filter((s) => s.deptId === folderRoom.id)
              : [CEO, ...staffList]
          ).map((s) => ({ ...s, name: names[s.id] ?? s.name }))}
          onClose={() => setFolderRoom(null)}
        />
      ) : null}

      {selected ? (
        <ProfileModal
          agent={selected}
          onClose={() => setSelectedId(null)}
          originalName={[...staffList, CEO].find((s) => s.id === selected.id)?.name ?? selected.name}
          canFire={selected.rank === "member"}
          onFire={(id) => {
            fireStaff(id);
            setSelectedId(null);
            showToast(`${selected.name}님을 내보냈어요. 입구로 퇴근합니다 👋`);
          }}
          onRename={(id, name) => {
            saveName(id, name);
            showToast(name.trim() ? `이름을 ‘${name.trim()}’(으)로 바꿨어요` : "원래 이름으로 되돌렸어요");
          }}
          onAsk={(agent) => {
            setView("live");
            askAgent(agent);
          }}
        />
      ) : null}
      {briefing ? <BriefingModal snap={snap} onClose={() => setBriefing(false)} /> : null}
      <div className={`toast ${toast ? "show" : ""}`} role="status">
        {toast}
      </div>
    </main>
  );
}

function LiveView({
  engine,
  snap,
  follow,
  setFollow,
  selectedId,
  onSelect,
  onStart,
  onApprove,
  onDuty,
  onPublish,
  publishBusy,
  publishResult,
  onOpenFolder,
  staffList,
  onHire,
}: {
  engine: Company;
  snap: Snapshot;
  follow: boolean;
  setFollow: (value: boolean) => void;
  selectedId: string | null;
  onSelect: (agent: Agent) => void;
  onStart: () => void;
  onApprove: () => void;
  onDuty: number;
  onPublish: () => void;
  publishBusy: boolean;
  publishResult: PublishResult | null;
  onOpenFolder: (room: FolderRoom) => void;
  staffList: StaffSeed[];
  onHire: (deptId: string) => void;
}) {
  const progress = Math.round((snap.phaseIndex / (PHASES.length - 1)) * 100);

  return (
    <>
      <header className="live-hero">
        <div>
          <p className="eyebrow">실시간 사무실 · 직원 {staffList.length + 1}명</p>
          <h1>
            {COMPANY.titlePrefix} <em className="highlight">{COMPANY.titleAccent}</em>
          </h1>
          <p>직원들이 출근해서 일하고, 회의하고, 대표실로 보고하러 와요.</p>
        </div>
        <div className="live-clock">
          <span>사무실 시간</span>
          <b>{snap.clock}</b>
          <small>{snap.phase}</small>
        </div>
      </header>

      <section className="live-bar">
        <button className="btn btn-primary" onClick={onStart} disabled={snap.running}>
          {snap.running ? "직원들이 일하는 중" : snap.dayComplete ? "다시 출근시키기" : "오늘 업무 시작하기"}
        </button>
        <button className="btn btn-ghost" onClick={() => engine.togglePause()}>
          {snap.paused ? "다시 재생" : "일시정지"}
        </button>
        <details className="more-menu">
          <summary className="btn btn-ghost">더보기</summary>
          <div className="more-panel" role="group" aria-label="보기 설정">
            <div className="more-row">
              <span>재생 속도</span>
              <div className="speed-group" role="group" aria-label="재생 속도">
                {[1, 2, 4].map((value) => (
                  <button key={value} className={!snap.turbo && snap.speed === value ? "on" : ""} onClick={() => engine.setSpeed(value)}>
                    {value}배
                  </button>
                ))}
              </div>
            </div>
            <button
              className="more-item"
              onClick={() => engine.skipToDecision()}
              disabled={!snap.running || snap.approvalPending}
            >
              {snap.turbo ? "건너뛰는 중" : "대표 결정이 필요할 때까지 건너뛰기"}
            </button>
            <label className="more-item">
              <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
              움직이는 직원 따라가기
            </label>
            <button className="more-item" onClick={onPublish} disabled={publishBusy}>
              {publishBusy ? "보내는 중" : publishResult?.notion.ok || publishResult?.discord.ok ? "완료 보고 다시 보내기" : "완료 보고 보내기 (Notion · Discord)"}
            </button>
          </div>
        </details>
        <div className="live-progress">
          <span>
            {snap.phase} · {progress}%
          </span>
          <i>
            <b style={{ width: `${progress}%` }} />
          </i>
        </div>
        <p className="live-counts">
          근무 {onDuty} · 완료 {snap.stats.done} · 진행 {snap.stats.working} · 연동 대기 {snap.stats.blocked}
        </p>
      </section>

      <section className="live-grid">
        <FolderHook onOpen={onOpenFolder}>
          <OfficeWorld engine={engine} snap={snap} selectedId={selectedId} follow={follow} onSelect={onSelect} />
        </FolderHook>

        <aside className="live-rail">
          <CeoConsole engine={engine} snap={snap} />

          <section className="win rail-card" id="ceo-approval">
            <div className="win-bar">
              <span>대표 승인</span>
            </div>
            <div className={`win-body approval-body ${snap.approvalPending ? "pending" : ""}`}>
              {snap.approvalPending ? (
                <>
                  <div className="approval-top">
                    <span className="mini-badge yellow">TOP 1 제안 · 92점</span>
                    <span className="score blink">결재 대기</span>
                  </div>
                  <h3>AI 회사가 매일 아침 나 대신 출근한다면?</h3>
                  <p>회의실에서 최아름·한도빈·김세리가 대표님을 기다리고 있어요.</p>
                  <div className="reason-list">
                    <span>① 실제 구축 과정</span>
                    <span>② 저장할 운영 구조</span>
                    <span>③ 날것의 시행착오</span>
                  </div>
                  <button className="btn approve-button" onClick={onApprove}>
                    이 콘텐츠 승인하기
                  </button>
                </>
              ) : (
                <>
                  <div className="approval-top">
                    <span className="mini-badge mint">{snap.approved ? "오늘 결재 완료" : "결재 대기 없음"}</span>
                  </div>
                  <h3>{snap.approved ? "승인하신 안으로 제작 중이에요" : "아직 올라온 안건이 없어요"}</h3>
                  <p>
                    {snap.approved
                      ? "대표 승인 이후 원고 → 제작 → 보관까지 이어집니다."
                      : "업무를 시작하면 콘텐츠 전략팀이 TOP 3를 회의실로 올려요."}
                  </p>
                </>
              )}
            </div>
          </section>

          <section className="win rail-card feed-card">
            <div className="win-bar">
              <span>실시간 기록</span>
            </div>
            <div className="win-body feed-body">
              {snap.meetingTitle ? <div className="feed-now">💬 회의 진행 중 — {snap.meetingTitle}</div> : null}
              <ul className="feed-list">
                {snap.log.map((entry) => (
                  <li key={entry.id} className={entry.tone}>
                    <b>{entry.time}</b>
                    <i>{entry.icon}</i>
                    <span>{entry.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="win rail-card">
            <div className="win-bar">
              <span>직원 명단</span>
            </div>
            <div className="win-body roster-body">
              {DEPT_ROOMS.map((room) => (
                <div className="roster-dept" key={room.id}>
                  <p>
                    <b>
                      {room.icon} {room.name}
                    </b>
                    <i className={`rm-dot ${statusClass[snap.deptStatus[room.id] ?? "대기"]}`} />
                  </p>
                  <div className="roster-chips">
                    {staffList.filter((s) => s.deptId === room.id).map((seed) => {
                      const agent = engine.agentById.get(seed.id);
                      return (
                        <button
                          key={seed.id}
                          className={`roster-chip ${selectedId === seed.id ? "on" : ""}`}
                          onClick={() => agent && onSelect(agent)}
                        >
                          <i style={{ background: seed.shirt, borderColor: seed.hair }} />
                          {agent?.name ?? seed.name}
                          <small>{agent?.status ?? "출근 전"}</small>
                        </button>
                      );
                    })}
                    <button className="roster-chip roster-add" onClick={() => onHire(room.id)} aria-label={`${room.name} 직원 추가`}>
                      ＋ 직원
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </section>
    </>
  );
}

// 자주 쓰는 지시 3개만 버튼으로. 나머지(왜 늦어져? · 집중 모드 · 속도 올려)는 입력창에 그대로 쓰면 돼요.
const QUICK_ORDERS = [
  { label: "현황 보고", command: "현황 보고해줘" },
  { label: "지금 브리핑", command: "지금 브리핑 올라와" },
  { label: "회의 소집", command: "전 부서 회의 소집" },
];

function CeoConsole({ engine, snap }: { engine: Company; snap: Snapshot }) {
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const count = snap.chat.length;

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const send = (text: string) => {
    const value = text.trim();
    if (!value) return;
    engine.command(value);
    setDraft("");
  };

  return (
    <section className="win rail-card console-card" id="ceo-console">
      <div className="win-bar">
        <span>대표 지시</span>
      </div>
      <div className="win-body console-body">
        <div className="console-status">
          <span className={`mini-badge ${snap.focusMode ? "yellow" : "mint"}`}>
            {snap.focusMode ? "집중 모드 ON" : "평시 운영"}
          </span>
          {snap.busyWithOrder ? <span className="mini-badge lav">지시 처리 중…</span> : null}
        </div>

        <div className="console-log" ref={logRef}>
          {snap.chat.map((entry) => (
            <div key={entry.id} className={`console-line ${entry.from}`}>
              <b>{entry.from === "ceo" ? "대표님" : entry.name}</b>
              <p>{entry.text}</p>
              <small>{entry.time}</small>
            </div>
          ))}
        </div>

        <div className="console-quick">
          {QUICK_ORDERS.map((item) => (
            <button key={item.label} onClick={() => send(item.command)}>
              {item.label}
            </button>
          ))}
        </div>

        <form
          className="console-input"
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="예: 캐러셀팀 지금 뭐해? / 왜 늦어져?"
            aria-label="대표 지시 입력"
          />
          <button type="submit">지시</button>
        </form>
      </div>
    </section>
  );
}

function ProfileModal({
  agent,
  onClose,
  onAsk,
  onRename,
  originalName,
  canFire,
  onFire,
}: {
  agent: Agent;
  onClose: () => void;
  onAsk: (agent: Agent) => void;
  onRename: (id: string, name: string) => void;
  originalName: string;
  canFire: boolean;
  onFire: (id: string) => void;
}) {
  const [confirmFire, setConfirmFire] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(agent.name);
  const save = () => {
    onRename(agent.id, draft.trim() === originalName ? "" : draft);
    setEditing(false);
  };
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="win team-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${agent.name} 프로필`}
      >
        <div className="win-bar">
          <span>직원 프로필</span>
          <button className="window-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="win-body employee-profile">
          <div className="profile-top">
            <PixelEmployee hair={agent.hair} shirt={agent.shirt} accent={agent.accent} />
            <div>
              <span className="status-pill working">{agent.status}</span>
              {editing ? (
                <form
                  className="name-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save();
                  }}
                >
                  <input
                    autoFocus
                    value={draft}
                    maxLength={20}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEditing(false))}
                    aria-label="직원 이름"
                  />
                  <button type="submit" className="btn btn-primary">저장</button>
                  <button type="button" className="text-button" onClick={() => setEditing(false)}>취소</button>
                </form>
              ) : (
                <h2>
                  {agent.name}
                  {agent.callsign ? <small> · {agent.callsign}</small> : null}
                  <button
                    className="name-edit-btn"
                    onClick={() => {
                      setDraft(agent.name);
                      setEditing(true);
                    }}
                    aria-label="이름 수정"
                    title="이름 수정"
                  >
                    이름 수정
                  </button>
                </h2>
              )}
              {agent.name !== originalName && !editing ? (
                <button className="text-button name-reset" onClick={() => onRename(agent.id, "")}>
                  원래 이름({originalName})으로
                </button>
              ) : null}
              <p>{agent.role}</p>
            </div>
          </div>
          <div className="profile-task">
            <span className="tiny-label">지금 하는 일</span>
            <strong>{agent.taskLabel}</strong>
            {agent.anim === "type" ? (
              <span className="profile-progress">
                <i style={{ width: `${Math.round(agent.progress * 100)}%` }} />
              </span>
            ) : null}
          </div>
          <div className="report-box">
            <span className="tiny-label">한마디</span>
            <strong>{agent.speech ?? agent.thoughts[0]}</strong>
          </div>
          <div className="profile-actions">
            <button className="btn btn-primary" onClick={() => onAsk(agent)}>
              지금 하는 일 물어보기
            </button>
            <button className="text-button" onClick={onClose}>
              닫기
            </button>
          </div>
          <div className="fire-row">
            {!canFire ? (
              <small>{agent.rank === "ceo" ? "대표는 내보낼 수 없어요." : "팀장은 팀마다 1명이 꼭 필요해서 내보낼 수 없어요. 이름은 바꿀 수 있어요."}</small>
            ) : confirmFire ? (
              <>
                <small>{agent.name}님을 내보낼까요? 맡은 폴더 작업은 ‘미배정’이 돼요.</small>
                <button className="btn fire-yes" onClick={() => onFire(agent.id)}>내보내기</button>
                <button className="text-button" onClick={() => setConfirmFire(false)}>취소</button>
              </>
            ) : (
              <button className="text-button fire-btn" onClick={() => setConfirmFire(true)}>이 직원 내보내기</button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function BriefingModal({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="win team-modal"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="김비서 브리핑"
      >
        <div className="win-bar">
          <span>비서 브리핑</span>
          <button className="window-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="win-body">
          <p className="brief-date">{snap.clock} · 김세리 비서실장 최종 브리핑</p>
          <h3>대표님, 오늘 회사 업무가 정리됐어요.</h3>
          <ul>
            <li>
              <span className="dot green" />
              완료 {snap.stats.done}팀 — 조사·기획·QA·대본·제작·저장까지 마쳤어요
            </li>
            <li>
              <span className="dot green" />
              대표 승인 1건 반영 — TOP 1 콘텐츠 제작 완료
            </li>
            <li>
              <span className="dot gray" />
              연동 대기 {snap.stats.blocked}팀 — 외부 서비스 연결이 필요해요
            </li>
          </ul>
          <div className="decision-box">
            <span className="tiny-label">오늘 대표님이 결정할 것</span>
            <strong>없습니다. 내일 07:00에 다시 출근할게요.</strong>
          </div>
          <button className="btn btn-primary" onClick={onClose}>
            확인
          </button>
        </div>
      </section>
    </div>
  );
}

type TeamRow = {
  id: string;
  icon: string;
  name: string;
  room: string;
  lead: (typeof DEPT_LEAD)[string];
  status: DeptStatus;
  task: string;
  report: string;
};

function DashboardView({
  teams,
  filteredTeams,
  filter,
  setFilter,
  snap,
  onStart,
  onApprove,
  onSelect,
  integrations,
  publishResult,
  headcount,
}: {
  teams: TeamRow[];
  filteredTeams: TeamRow[];
  filter: "전체" | DeptStatus;
  setFilter: (value: "전체" | DeptStatus) => void;
  snap: Snapshot;
  onStart: () => void;
  onApprove: () => void;
  onSelect: (id: string) => void;
  integrations: IntegrationStatus | null;
  publishResult: PublishResult | null;
  headcount: number;
}) {
  // 서버가 알려준 실제 설정 상태로 표시한다 (연결됐다고 거짓 보고하지 않는다)
  const liveRows = integrations
    ? [
        {
          name: "Notion 저장",
          status: publishResult?.notion.ok
            ? "저장 성공"
            : integrations.notion?.configured
              ? "키 설정됨"
              : "키 미설정",
          tone: publishResult?.notion.ok ? "mint" : integrations.notion?.configured ? "yellow" : "lav",
          href: "",
        },
        {
          name: "Discord 전송",
          status: publishResult?.discord.ok
            ? "전송 성공"
            : integrations.discord?.configured
              ? "웹훅 설정됨"
              : "웹훅 미설정",
          tone: publishResult?.discord.ok ? "mint" : integrations.discord?.configured ? "yellow" : "lav",
          href: "",
        },
        { name: "Instagram", status: integrations.instagram?.need ?? "연동 대기", tone: "lav", href: "" },
        { name: "Gmail", status: integrations.gmail?.need ?? "연동 대기", tone: "lav", href: "" },
        { name: "재무 파일", status: integrations.finance?.need ?? "자료 대기", tone: "lav", href: "" },
      ]
    : [];
  const rows = [...integrations2Static, ...liveRows];

  return (
    <>
      <header className="win hero">
        <div className="win-bar">
          <span>{COMPANY.windowLabel}</span>
        </div>
        <div className="hero-body">
          <div className="hero-copy">
            <p className="eyebrow">오늘 · 매일 07:00 자동 시작</p>
            <p>12개 팀 {headcount}명의 업무를 한 화면에서 보고, 결정은 대표님이 해요.</p>
          </div>
          <div className="hero-actions">
            <button className="btn btn-primary" onClick={onStart} disabled={snap.running}>
              {snap.running ? "AI 팀원들이 근무 중…" : "오늘 업무 시작하기"}
            </button>
            <span className="trust-copy">실제 전송·게시·결제는 대표 승인 후 진행해요</span>
          </div>
        </div>
      </header>

      <section className="summary-grid" aria-label="오늘 업무 요약">
        <article className="metric yellow">
          <span>직원</span>
          <strong>{headcount}</strong>
        </article>
        <article className="metric mint">
          <span>완료</span>
          <strong>{snap.stats.done}</strong>
        </article>
        <article className="metric pink">
          <span>진행 중</span>
          <strong>{snap.stats.working}</strong>
        </article>
        <article className="metric lav">
          <span>대표 확인</span>
          <strong>{snap.stats.approval}</strong>
        </article>
        <article className="metric white">
          <span>연동 대기</span>
          <strong>{snap.stats.blocked}</strong>
        </article>
      </section>

      <section className="workspace">
        <aside className="side-stack">
          <section className="win">
            <div className="win-bar">
              <span>자동화 진행</span>
            </div>
            <div className="win-body">
              <div className="schedule-card">
                <div>
                  <span className="tiny-label">다음 실행</span>
                  <strong>매일 오전 7:00</strong>
                  <p>컴퓨터 지시 없이 하루 업무 시작</p>
                </div>
                <span className="toggle-on">ON</span>
              </div>
              <div className="flow-list">
                {PHASES.slice(1, 12).map((item, index) => (
                  <div className={`flow-row ${snap.phaseIndex > index + 1 ? "past" : ""}`} key={item}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <b>{item}</b>
                    <i>{snap.phaseIndex === index + 1 ? "●" : snap.phaseIndex > index + 1 ? "✓" : "·"}</i>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="win">
            <div className="win-bar">
              <span>연동 상태</span>
            </div>
            <div className="win-body integration-list">
              {rows.map((item) =>
                item.href ? (
                  <a key={item.name} href={item.href} target="_blank" rel="noreferrer" className="integration-row">
                    <b>{item.name}</b>
                    <span className={`mini-badge ${item.tone}`}>{item.status}</span>
                  </a>
                ) : (
                  <div key={item.name} className="integration-row">
                    <b>{item.name}</b>
                    <span className={`mini-badge ${item.tone}`}>{item.status}</span>
                  </div>
                ),
              )}
            </div>
          </section>
        </aside>

        <div className="main-stack">
          <section className="win">
            <div className="win-bar">
              <span>팀 현황</span>
            </div>
            <div className="win-body">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">실시간</p>
                  <h2>12개 부서 · 팀장 12명 근무 현황</h2>
                </div>
                <div className="filter-tabs" role="group" aria-label="팀 상태 필터">
                  {(["전체", "진행 중", "완료", "승인 대기", "연동 대기"] as const).map((item) => (
                    <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>
                      {item}
                    </button>
                  ))}
                </div>
              </div>
              <div className="team-grid">
                {filteredTeams.map((team) => (
                  <button className="team-card" key={team.id} onClick={() => onSelect(team.lead.id)}>
                    <span className={`status-dot ${statusClass[team.status]}`} aria-hidden="true" />
                    <span className="mini-pixel">
                      <PixelEmployee hair={team.lead.hair} shirt={team.lead.shirt} accent={team.lead.accent} />
                    </span>
                    <span className="team-copy">
                      <b>
                        {team.lead.name} · {team.name}
                      </b>
                      <small>{team.task}</small>
                    </span>
                    <span className={`status-pill ${statusClass[team.status]}`}>{team.status}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="two-col">
            <section className="win">
              <div className="win-bar">
                <span>대표 승인</span>
              </div>
              <div className="win-body approval-body">
                <div className="approval-top">
                  <span className="mini-badge yellow">TOP 1 제안</span>
                  <span className="score">92점</span>
                </div>
                <h3>
                  AI 회사가 매일 아침
                  <br />
                  나 대신 출근한다면?
                </h3>
                <p>지금 만들고 있는 시스템 자체를 날것의 성장기로 공개하는 크리에이터 아이덴티티 콘텐츠예요.</p>
                <button
                  className={`btn approve-button ${snap.approved ? "approved" : ""}`}
                  onClick={onApprove}
                  disabled={!snap.approvalPending}
                >
                  {snap.approved ? "승인 완료 · 제작팀 전달됨" : snap.approvalPending ? "이 콘텐츠 승인하기" : "대기 중인 안건 없음"}
                </button>
              </div>
            </section>

            <section className="win secretary">
              <div className="win-bar">
                <span>비서 브리핑</span>
              </div>
              <div className="win-body">
                <p className="brief-date">2026.07.26 · {snap.clock} 현재</p>
                <h3>{snap.dayComplete ? "대표님, 오늘 업무가 정리됐어요." : "대표님, 현재 진행 상황이에요."}</h3>
                <ul>
                  <li>
                    <span className="dot green" />
                    {snap.phase} 진행 중 — 완료 {snap.stats.done}팀
                  </li>
                  <li>
                    <span className={`dot ${snap.approvalPending ? "yellow" : "green"}`} />
                    {snap.approvalPending ? "TOP 1 대표 확인 필요" : "대기 중인 결재 없음"}
                  </li>
                  <li>
                    <span className="dot gray" />
                    외부 서비스 연동 대기
                  </li>
                </ul>
                <div className="decision-box">
                  <span className="tiny-label">대표님이 오늘 결정할 1개</span>
                  <strong>
                    {snap.approvalPending
                      ? "TOP 1 콘텐츠를 제작할지 승인해주세요."
                      : snap.approved
                        ? "결정 완료! 제작팀이 다음 업무를 진행해요."
                        : "아직 올라온 안건이 없어요."}
                  </strong>
                </div>
              </div>
            </section>
          </section>
        </div>
      </section>

      <section className="win storage">
        <div className="win-bar">
          <span>결과물 보관함</span>
        </div>
        <div className="win-body">
          <div className="section-heading">
            <div>
              <p className="eyebrow">최근 결과물</p>
              <h2>결과물 창고</h2>
            </div>
            {STORAGE_LINK ? (
              <a className="btn btn-small" href={STORAGE_LINK} target="_blank" rel="noreferrer">
                보관함 열기
              </a>
            ) : null}
          </div>
          <div className="result-table">
            <div className="result-row header">
              <span>결과물</span>
              <span>담당팀</span>
              <span>상태</span>
              <span>바로가기</span>
            </div>
            <div className="result-row">
              <b>이번 주 콘텐츠 캘린더 정리</b>
              <span>기획 1팀</span>
              <span className="status-pill done">최종 완료</span>
              <span>—</span>
            </div>
            <div className="result-row">
              <b>브랜드 템플릿 세팅</b>
              <span>이미지 제작팀</span>
              <span className="status-pill done">최종 완료</span>
              <span>—</span>
            </div>
          </div>
        </div>
      </section>

      <p className="dash-note">
        대표 {CEO.name}({CEO.callsign}) · AI 직원 {teams.length}개 부서 {headcount}명 · 이 화면은 라이브 사무실과 같은 상태를
        공유해요.
      </p>
    </>
  );
}

/**
 * 방 이름표(폴더 탭)를 누르면 그 방의 폴더를 연다.
 * 엔진(app/game)은 건드리지 않고, 바깥에서 클릭을 받아 방을 찾는다.
 * 방 DOM은 ROOMS 순서대로 그려지므로 순번으로 방을 알아낸다.
 */
function FolderHook({ onOpen, children }: { onOpen: (room: FolderRoom) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const counts = useFolderCounts();

  // 탭에 폴더 개수 배지 표시
  useEffect(() => {
    const rooms = ref.current?.querySelectorAll<HTMLElement>(".world-stage > .rm");
    rooms?.forEach((el, i) => {
      const head = el.querySelector<HTMLElement>(".rm-head");
      const n = counts[ROOMS[i]?.id ?? ""];
      if (!head) return;
      head.setAttribute("role", "button");
      head.setAttribute("tabindex", "0");
      head.setAttribute("aria-label", `${ROOMS[i]?.name} 폴더 열기`);
      if (n) head.dataset.folders = String(n);
      else delete head.dataset.folders;
    });
  }, [counts]);

  const toRoom = (el: Element | null | undefined): FolderRoom | null => {
    if (!el || !el.parentElement) return null;
    const idx = Array.from(el.parentElement.querySelectorAll(":scope > .rm")).indexOf(el);
    const r = ROOMS[idx];
    return r ? { id: r.id, name: r.name, icon: r.icon, short: r.short } : null;
  };
  /** 이름표·폴더 아이콘·바닥·책상 어디를 눌러도 그 아래의 방을 찾는다 (직원·HUD 클릭은 제외) */
  const roomFrom = (target: EventTarget | null, x?: number, y?: number): FolderRoom | null => {
    const t = target as HTMLElement | null;
    if (!t?.closest || t.closest(".ag, .world-hud, .world-hint")) return null;
    const direct = t.closest(".rm");
    if (direct) return toRoom(direct);
    if (x === undefined || y === undefined || !t.closest(".world-stage")) return null;
    const under = document.elementsFromPoint(x, y).find((el) => el.classList.contains("rm"));
    return toRoom(under);
  };

  return (
    <div
      ref={ref}
      className="folder-hook"
      style={{ display: "contents" }}
      onPointerDownCapture={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      onClickCapture={(e) => {
        const r = roomFrom(e.target, e.clientX, e.clientY);
        if (!r) return;
        const d = down.current;
        if (d && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 5) return; // 드래그는 무시
        onOpen(r);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        const r = roomFrom(e.target);
        if (r) {
          e.preventDefault();
          onOpen(r);
        }
      }}
    >
      {children}
    </div>
  );
}
