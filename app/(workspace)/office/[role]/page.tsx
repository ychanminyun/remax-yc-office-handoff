"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import {
  ROLE_META,
  ROLES,
  STATUS_META,
  isEditableStatus,
  requestAgentRun,
  type Role,
  type TaskStatus,
} from "../../../../workspace/domain";
import { useOffice } from "../../../../workspace/store";
import { Empty, NotFound, PageHead, Panel, Restricted, RunBadge, TaskRow } from "../../../../workspace/ui";

const FILTERS: ("ALL" | TaskStatus)[] = ["ALL", "QUEUED", "DRAFTING", "CHANGES_REQUESTED", "IN_REVIEW", "APPROVED", "PLANNED", "PUBLISHED", "CANCELED"];

export default function RoleDeskPage() {
  const { role } = useParams<{ role: string }>();
  const { state, me, act } = useOffice();
  const [filter, setFilter] = useState<"ALL" | TaskStatus>("ALL");
  if (!ROLES.includes(role as Role)) return <NotFound what="역할" />;
  const r = role as Role;
  if (me.role !== "manager" && me.role !== r) return <Restricted what={`${ROLE_META[r].label} 작업함`} />;

  const tasks = (r === "manager" ? state.tasks : state.tasks.filter((t) => t.assigneeRole === r))
    .filter((t) => filter === "ALL" || t.status === filter)
    .sort((a, b) => {
      const pri = (s: TaskStatus) => (s === "CHANGES_REQUESTED" ? 0 : isEditableStatus(s) ? 1 : s === "IN_REVIEW" ? 2 : 3);
      return pri(a.status) - pri(b.status) || a.dueAt.localeCompare(b.dueAt);
    });
  const runs = state.runs.filter((x) => x.role === r).slice(0, 6);
  const member = state.members.find((m) => m.role === r && m.active);

  return (
    <div className="page">
      <PageHead eyebrow="역할 작업함" title={ROLE_META[r].label}>
        <span className="muted small">{member?.name ?? "담당자 미배정"} · {ROLE_META[r].outputs}</span>
      </PageHead>
      <div className="split">
        <Panel
          title={`작업 ${tasks.length}`}
          action={
            <div className="chips" role="group" aria-label="상태 필터">
              {FILTERS.map((f) => (
                <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
                  {f === "ALL" ? "전체" : STATUS_META[f].label}
                </button>
              ))}
            </div>
          }
        >
          {tasks.length === 0 ? (
            <Empty title="해당하는 작업이 없습니다" />
          ) : (
            tasks.map((t) => {
              const canRequest = r !== "manager" && isEditableStatus(t.status) && (me.role === "manager" || me.role === t.assigneeRole);
              return (
                <div key={t.id} className="row" style={{ alignItems: "stretch", marginTop: 6 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <TaskRow task={t} />
                  </div>
                  {canRequest && (
                    <button
                      className="btn-s sm"
                      onClick={() =>
                        act(
                          (s, a, now) => requestAgentRun(s, a, { purpose: "channel_draft", targetId: t.id, idempotencyKey: `draft:${t.id}:${t.lockVersion}` }, now),
                          "AI 초안 생성을 요청했습니다.",
                        )
                      }
                    >
                      초안 만들기
                    </button>
                  )}
                </div>
              );
            })
          )}
        </Panel>
        <Panel title="AI 에이전트 실행">
          <p className="muted small" style={{ marginTop: 0 }}>
            에이전트는 초안 후보만 만듭니다. 적용·제출·승인은 사람이 합니다.
          </p>
          {runs.length === 0 ? (
            <Empty icon="🤖" title="실행 기록이 없습니다" />
          ) : (
            <div className="stack">
              {runs.map((run) => (
                <div key={run.id} className="row between small">
                  <span>
                    {run.purpose === "brief_summary" ? "브리프 요약·배정" : "채널 초안"} · 시도 {run.attempts}
                    {run.error && <span className="faint"> · {run.error}</span>}
                  </span>
                  <RunBadge status={run.status} />
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
