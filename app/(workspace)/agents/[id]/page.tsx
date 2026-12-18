"use client";

import { officeInfo } from "../../../../workspace/team-directory";
import Link from "next/link";
import { useParams } from "next/navigation";
import { agentStatus, timeAgo, useOrg, VIS_LABEL } from "../../../../workspace/org";
import { Crumbs, Kpis, StatusChip, Steps } from "../../../../workspace/org-ui";
import { PageHead, Panel } from "../../../../workspace/ui";
import { TeamOfficeBoard } from "../../../../workspace/team-board";
import { TEAMS, type TeamId } from "../../../../workspace/org";

export default function TeamBoard() {
  const { id } = useParams<{ id: string }>();
  const { state: org, agent } = useOrg();
  const a = agent(id);
  if (!a) {
    return (
      <div className="page">
        <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: "찾을 수 없음" }]} />
        <p className="muted">이 에이전트를 찾을 수 없어요.</p>
      </div>
    );
  }
  const teamOf = (Object.keys(TEAMS) as TeamId[]).find((t) => officeInfo(t).agentId === a.id);
  if (teamOf) {
    return (
      <div className="page">
        <TeamOfficeBoard
          admin
          key={teamOf}
          team={teamOf}
          head={
            <>
              <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: a.name }]} />
              <PageHead title={<span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>{a.name} <StatusChip status={agentStatus(org, a.id)} /></span>}>
                <Link href={`/queue?new=1&agent=${a.id}`} className="btn-s">
                  + 이 팀에 업무 요청
                </Link>
                <Link href={`/agents/${a.id}/detail`} className="btn-s primary">
                  상세 보기
                </Link>
              </PageHead>
              <p className="muted">
                {a.role} · {VIS_LABEL[org.access[a.id]?.visibility ?? "admin"]} · 팀 {a.members.length}명
              </p>
            </>
          }
        />
      </div>
    );
  }
  const tasks = org.tasks.filter((t) => t.agentId === a.id);
  const live = tasks.filter((t) => !t.held);
  const count = (s: string) => live.filter((t) => t.status === s).length;
  const logs = org.log.filter((l) => l.who === a.name || l.text.includes(a.name)).slice(0, 4);
  const stuck = live.find((t) => t.status === "blocked");
  const working = live.find((t) => t.status === "run" || t.status === "review");

  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: a.name }]} />
      <PageHead title={<span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>{a.name} <StatusChip status={agentStatus(org, a.id)} /></span>}>
        <Link href={`/queue?new=1&agent=${a.id}`} className="btn-s">
          + 이 팀에 업무 요청
        </Link>
        <Link href={`/agents/${a.id}/detail`} className="btn-s primary">
          상세 보기
        </Link>
      </PageHead>
      <p className="muted" style={{ margin: "-10px 0 0" }}>
        {a.role} · {VIS_LABEL[org.access[a.id]?.visibility ?? "admin"]} · 팀 {a.members.length}명
      </p>

      <Kpis
        items={[
          { label: "진행", value: count("run") },
          { label: "예약", value: count("sched") },
          { label: "막힘", value: count("blocked"), tone: count("blocked") ? "bad" : undefined },
          { label: "승인 대기", value: count("approval") + count("review"), tone: count("approval") ? "warn" : undefined },
        ]}
      />

      <div className="grid-2">
        <Panel title={`${a.name} 사무실 - 라이브`} action={<Link href="/live" className="btn-s sm">픽셀 사무실에서 보기</Link>}>
          <div className="room">
            {a.members.map((m, i) => {
              const t = i === 0 ? working ?? stuck : i === 1 ? stuck ?? working : undefined;
              const cls = t?.status === "blocked" ? "stuck" : t ? "busy" : "";
              return (
                <div key={m} className={`member ${cls}`}>
                  <span className="dot" aria-hidden="true" />
                  <b>{m}</b>
                  <small>{t ? (t.status === "blocked" ? `막힘 · ${t.reason}` : `${t.title} 하는 중`) : "대기 · 다음 업무 기다림"}</small>
                </div>
              );
            })}
          </div>
          <p className="muted" style={{ fontSize: 13, margin: "10px 0 0" }}>
            움직이는 모습은 픽셀 사무실에서 볼 수 있어요.
          </p>
        </Panel>

        <Panel title="자동화 진행 상황">
          {tasks.length ? (
            <div className="stack">
              {tasks.map((t) => {
                const pct = Math.round((t.step / Math.max(1, t.steps.length)) * 100);
                return (
                  <div key={t.id} className={`run-card ${t.status === "blocked" ? "blocked" : ""}`} style={t.held ? { opacity: 0.55 } : undefined}>
                    <div className="between">
                      <b style={{ fontSize: 14 }}>{t.title}</b>
                      <StatusChip status={t.status} />
                    </div>
                    <div className="bar" aria-hidden="true">
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <Steps steps={t.steps} step={t.step} blocked={t.status === "blocked"} />
                    <div className="between">
                      <span className="muted" style={{ fontSize: 13 }}>
                        {t.reason ?? t.next}
                        {t.held ? " · 보류 중" : ""}
                      </span>
                      {t.status === "blocked" && (
                        <Link href="/connections?tab=perms" className="btn-s sm">
                          해결하기
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted">진행 중인 자동화가 없어요.</p>
          )}
          {logs.length > 0 && (
            <div style={{ marginTop: 12, display: "grid", gap: 4, fontSize: 13 }}>
              <b>최근 실행</b>
              {logs.map((l) => (
                <span key={l.id} className="muted">
                  {timeAgo(l.at)} · {l.text}
                </span>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
