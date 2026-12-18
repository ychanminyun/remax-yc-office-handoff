"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { agentStatus, timeAgo, useOrg } from "../../../../../workspace/org";
import { Crumbs, StatusChip, Steps } from "../../../../../workspace/org-ui";
import { PageHead, Panel } from "../../../../../workspace/ui";

const TABS = [
  { k: "overview", l: "개요" },
  { k: "tasks", l: "업무" },
  { k: "schedule", l: "일정" },
  { k: "perms", l: "권한" },
  { k: "log", l: "활동 기록" },
] as const;

function Detail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.k === params.get("tab"))?.k ?? "overview") as (typeof TABS)[number]["k"];
  const { state: org, agent, rename } = useOrg();
  const a = agent(id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);

  if (!a) return <div className="page"><p className="muted">이 에이전트를 찾을 수 없어요.</p></div>;
  const tasks = org.tasks.filter((t) => t.agentId === a.id);
  const current = tasks.find((t) => !t.held && t.status !== "wait");
  const stuck = tasks.find((t) => t.status === "blocked" && !t.held);
  const perms = org.perms.filter((p) => p.agentId === a.id);
  const svc = (s: string) => org.connections.find((c) => c.id === s)?.name ?? s;
  const logs = org.log.filter((l) => l.who === a.name || l.text.includes(a.name));
  const tabLabel = TABS.find((t) => t.k === tab)?.l ?? "개요";

  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: a.name, href: `/agents/${a.id}` }, { label: tabLabel }]} />
      <PageHead title={<span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>{a.name} <StatusChip status={agentStatus(org, a.id)} /></span>}>
        <details className="more">
          <summary className="btn-s" aria-label="더보기">⋯</summary>
          <div className="more-pop">
            <button
              onClick={(e) => {
                setDraft(a.name);
                setErr(null);
                setEditing(true);
                (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
              }}
            >
              이름 변경
            </button>
            <Link href={`/access?agent=${a.id}`}>접근 설정</Link>
          </div>
        </details>
      </PageHead>
      <p className="muted" style={{ margin: "-10px 0 0" }}>
        역할: {a.role}
        {a.name !== a.defaultName ? ` · 원래 이름 ${a.defaultName}` : ""}
      </p>

      {editing && (
        <Panel title="이름 변경">
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const m = rename(a.id, draft);
              setErr(m);
              if (!m) setEditing(false);
            }}
          >
            <label className="field">
              <span>표시 이름</span>
              <input
                value={draft}
                maxLength={24}
                autoFocus
                aria-invalid={!!err}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setErr(null);
                }}
              />
            </label>
            {err && <p className="err-text" role="alert">{err}</p>}
            <p className="note">이름이 바뀌어도 에이전트 ID, 권한, 기존 업무와 실행 기록은 그대로예요. 역할({a.role})은 따로 유지돼요.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn-s ghost" onClick={() => setEditing(false)}>
                취소
              </button>
              <button type="submit" className="btn-s primary">
                저장
              </button>
            </div>
          </form>
        </Panel>
      )}

      <nav className="tabs" aria-label="상세 탭">
        {TABS.map((t) => (
          <Link key={t.k} href={`/agents/${a.id}/detail${t.k === "overview" ? "" : `?tab=${t.k}`}`} className={tab === t.k ? "on" : ""} aria-current={tab === t.k ? "page" : undefined}>
            {t.l}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="grid-2">
          <div className="stack">
            <Panel title="현재 업무">
              {current ? (
                <div className="stack">
                  <div className="between">
                    <b>{current.title}</b>
                    <StatusChip status={current.status} />
                  </div>
                  <Steps steps={current.steps} step={current.step} blocked={current.status === "blocked"} />
                </div>
              ) : (
                <p className="muted">배정된 업무가 없어요.</p>
              )}
            </Panel>
            {stuck && (
              <Panel title="막힌 업무">
                <div className="stack">
                  <span>{stuck.title}</span>
                  <span className="err-text">{stuck.reason}</span>
                  <div>
                    <Link href="/connections?tab=perms" className="btn-s primary">
                      권한 설정 열기
                    </Link>
                  </div>
                </div>
              </Panel>
            )}
          </div>
          <div className="stack">
            <Panel title="다음 실행">
              <p style={{ margin: 0 }}>{current?.next ?? "예정 없음"}</p>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>근무 시간 밖이면 다음 근무 시간까지 기다려요.</p>
            </Panel>
            <Panel title="협업 에이전트">
              <p style={{ margin: 0 }}>검수 AI (결과 확인) · 기획 AI (일정)</p>
            </Panel>
          </div>
        </div>
      )}

      {tab === "tasks" && (
        <Panel title="업무">
          {tasks.length ? (
            <table className="org-table">
              <thead>
                <tr>
                  <th>업무</th>
                  <th>상태</th>
                  <th>다음</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td>{t.title}{t.held ? " · 보류 중" : ""}</td>
                    <td><StatusChip status={t.status} /></td>
                    <td className="muted">{t.reason ?? t.next}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">업무가 없어요.</p>
          )}
        </Panel>
      )}

      {tab === "schedule" && (
        <Panel title="일정">
          <dl className="kv">
            <dt>시간대</dt><dd>America/Toronto</dd>
            <dt>근무 요일</dt><dd>월 – 금</dd>
            <dt>근무 시간</dt><dd>09:00 – 18:00</dd>
            <dt>실행 조건</dt><dd>원본 읽기 가능 + 저장 위치 쓰기 가능</dd>
            <dt>다음 실행</dt><dd>{current?.next ?? "예정 없음"}</dd>
          </dl>
          <p className="note" style={{ marginTop: 10 }}>캘린더의 날짜는 계획(Notion 업무 날짜)이고, 여기 조건은 에이전트가 실제로 도는 조건이에요.</p>
        </Panel>
      )}

      {tab === "perms" && (
        <Panel title="권한" action={<Link href="/connections?tab=perms" className="btn-s sm">권한 표에서 바꾸기</Link>}>
          {perms.length ? (
            <table className="org-table">
              <thead>
                <tr>
                  <th>서비스 · 범위</th>
                  <th>읽기</th>
                  <th>쓰기</th>
                </tr>
              </thead>
              <tbody>
                {perms.map((p) => (
                  <tr key={p.id}>
                    <td>{svc(p.service)} · {p.scope}</td>
                    <td>{p.read ? "ON" : "OFF"}</td>
                    <td>{p.write ? "ON" : "OFF"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted">받은 권한이 없어요.</p>
          )}
        </Panel>
      )}

      {tab === "log" && (
        <Panel title="활동 기록">
          {logs.length ? (
            <ul className="log-list">
              {logs.map((l) => (
                <li key={l.id}>
                  <span>{timeAgo(l.at)}</span>
                  <span>{l.who}</span>
                  <span>{l.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">기록이 없어요.</p>
          )}
        </Panel>
      )}
    </div>
  );
}

export default function AgentDetailPage() {
  return (
    <Suspense fallback={null}>
      <Detail />
    </Suspense>
  );
}
