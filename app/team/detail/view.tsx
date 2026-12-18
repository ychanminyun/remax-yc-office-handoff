"use client";

import { officeInfo } from "../../../workspace/team-directory";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { agentStatus,  timeAgo, useOrg } from "../../../workspace/org";
import { Crumbs, StatusChip, Steps } from "../../../workspace/org-ui";
import { useTeam } from "../../../workspace/team";
import { PageHead, Panel } from "../../../workspace/ui";
import { BlockGrid, type BlockDef } from "../../../workspace/block-grid";
import { isContentTeam } from "../../street/district";

// 팀 화면의 개요 · 업무 · 일정 · 활동 기록은 각각 자기 주소를 가진 페이지예요.
// (/team/detail · /team/tasks · /team/schedule · /team/log) 화면 내용은 여기 한 곳에서 그려요.
export const TEAM_TABS = [
  { k: "overview", l: "개요", path: "/team/detail" },
  { k: "tasks", l: "업무", path: "/team/tasks" },
  { k: "schedule", l: "일정", path: "/team/schedule" },
  { k: "log", l: "활동 기록", path: "/team/log" },
] as const;
export type TeamTab = (typeof TEAM_TABS)[number]["k"];
const TABS = TEAM_TABS;

export function TeamDetailTabs({ tab }: { tab: TeamTab }) {
  const { team, q } = useTeam();
  const tabs = isContentTeam(team) ? TABS.filter(item => item.k !== "overview" && item.k !== "log") : TABS;
  return <nav className="tabs" aria-label="상세 탭">
    {tabs.map(item => <Link key={item.k} href={item.path + q}
      className={tab === item.k ? "on" : ""} aria-current={tab === item.k ? "page" : undefined}>{item.l}</Link>)}
  </nav>;
}

export function TeamWorkRedirect({ tab }: { tab: TeamTab }) {
  const router = useRouter();
  const params = useSearchParams();
  const search = new URLSearchParams(params.toString());
  search.delete("tab");
  const href = (tab === "schedule" ? "/team/schedule" : "/team/tasks") +
    (search.size ? "?" + search.toString() : "") + (tab === "log" ? "#activity" : "");
  useEffect(() => { router.replace(href); }, [router,href]);
  return <div className="page" role="status">업무 화면을 여는 중…</div>;
}

export function TeamDetailView({ tab }: { tab: TeamTab }) {
  const { team, q } = useTeam();
  const { state: org, agent } = useOrg();
  const a = agent(officeInfo(team).agentId);
  if (!a) return null;
  const tasks = org.tasks.filter((t) => t.agentId === a.id);
  const current = tasks.find((t) => !t.held && t.status !== "wait");
  const logs = org.log.filter(
    (l) =>
      l.who === a.name ||
      l.who === officeInfo(team).label ||
      l.text.includes(a.name),
  );

  const blocks: BlockDef[] =
    tab === "overview"
      ? [
          {
            id: "current",
            title: "현재 업무",
            box: { x: 0, y: 0, w: 7, h: 7 },
            node: (
              <Panel title="현재 업무">
                {current ? (
                  <div className="stack">
                    <div className="between">
                      <b>{current.title}</b>
                      <StatusChip status={current.status} />
                    </div>
                    <Steps
                      steps={current.steps}
                      step={current.step}
                      blocked={current.status === "blocked"}
                    />
                    <span className="muted" style={{ fontSize: 13 }}>
                      {current.reason ?? current.next}
                    </span>
                  </div>
                ) : (
                  <p className="muted">배정된 업무가 없어요.</p>
                )}
              </Panel>
            ),
          },
          {
            id: "cando",
            title: "팀 계정에서 할 수 있는 일",
            box: { x: 7, y: 0, w: 5, h: 7 },
            node: (
              <Panel title="팀 계정에서 할 수 있는 일">
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 18,
                    display: "grid",
                    gap: 4,
                    fontSize: 14,
                  }}
                >
                  <li>업무 메모 · 자료 링크 · 수정 요청 남기기</li>
                  <li>캔버스에서 상대 팀과 대화 · 요청</li>
                </ul>
                <p
                  className="muted"
                  style={{ fontSize: 13, margin: "8px 0 0" }}
                >
                  최종 승인 · 권한 · 연결 · 이름 변경은 관리자가 해요.
                </p>
              </Panel>
            ),
          },
        ]
      : tab === "tasks"
        ? [
            {
              id: "tasks",
              title: "업무",
              box: { x: 0, y: 0, w: 12, h: 9 },
              node: (
                <Panel title="업무">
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
                          <td className="ap-task-text">{t.title}
                            {!!t.toolPlan?.skills.length && <small className="muted" style={{display:"block"}}>스킬 · {t.toolPlan.skills.join(" · ")}</small>}
                            {!!t.toolPlan?.plugins.length && <small className="muted" style={{display:"block"}}>플러그인 · {t.toolPlan.plugins.join(" · ")} · 연결 필요</small>}
                          </td>
                          <td>
                            <StatusChip status={t.status} />
                          </td>
                          <td className="muted">{t.reason ?? t.next}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              ),
            },
          ]
        : tab === "schedule"
          ? [
              {
                id: "schedule",
                title: "일정",
                box: { x: 0, y: 0, w: 6, h: 6 },
                node: (
                  <Panel title="일정">
                    <dl className="kv">
                      <dt>시간대</dt>
                      <dd>America/Toronto</dd>
                      <dt>근무 요일</dt>
                      <dd>월 – 금</dd>
                      <dt>근무 시간</dt>
                      <dd>09:00 – 18:00</dd>
                      <dt>다음 실행</dt>
                      <dd>{current?.next ?? "예정 없음"}</dd>
                    </dl>
                  </Panel>
                ),
              },
            ]
          : [
              {
                id: "log",
                title: "활동 기록",
                box: { x: 0, y: 0, w: 12, h: 10 },
                node: (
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
                ),
              },
            ];

  return (
    <div className="page">
      <Crumbs
        items={[
          { label: a.name, href: `/team${q}` },
          { label: TABS.find((t) => t.k === tab)?.l ?? "개요" },
        ]}
      />
      <PageHead
        title={
          <span
            style={{ display: "inline-flex", gap: 10, alignItems: "center" }}
          >
            {a.name} {!isContentTeam(team) && <StatusChip status={agentStatus(org, a.id)} />}
          </span>
        }
      />
      <p className="muted" style={{ margin: "-10px 0 0" }}>
        {a.role}
      </p>

      <TeamDetailTabs tab={tab}/>

      <BlockGrid
        key={tab}
        storeKey={`${team}:${tab}`}
        label={TABS.find((t) => t.k === tab)?.l}
        blocks={blocks}
      />
    </div>
  );
}
