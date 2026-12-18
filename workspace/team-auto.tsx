"use client";

// 모바일 사무실 본문의 자동화 진행 상황.
import { officeInfo } from "./team-directory";
import { useState } from "react";
import { useOrg, type TeamId } from "./org";
import { StatusChip } from "./org-ui";

export function TeamAutomation({ team }: { team: TeamId }) {
  const { state: org, notifyAdmin } = useOrg();
  const [notified, setNotified] = useState<string | null>(null);
  const tasks = org.tasks.filter((t) => t.agentId === officeInfo(team).agentId);

  return (
    <section className="team-auto board" aria-label="자동화 진행 상황">
      <h2>자동화 진행 상황</h2>
      {tasks.length ? (
        tasks.map((t) => {
          const total = Math.max(1, t.steps.length);
          const pct = Math.round((t.step / total) * 100);
          const stepName = t.steps[Math.min(t.step, t.steps.length - 1)] ?? "";
          return (
            <div key={t.id} className={`auto-item ${t.status === "blocked" ? "blocked" : ""}`}>
              <b>{t.title.replace(/-/g, "\u2011")}</b>
              <span className="auto-row">
                <StatusChip status={t.status} />
                <span className="muted">
                  {Math.min(t.step + 1, total)}/{total} · {stepName}
                </span>
              </span>
              <span className="bar" aria-hidden="true">
                <i style={{ width: `${pct}%` }} />
              </span>
              <span className="muted auto-next">{t.reason ?? t.next}</span>
              {t.status === "blocked" &&
                (notified === t.id ? (
                  <span className="muted auto-next">관리자에게 알렸어요</span>
                ) : (
                  <button
                    className="btn-s sm"
                    onClick={() => {
                      notifyAdmin(team, `${t.title} — ${t.reason}`);
                      setNotified(t.id);
                    }}
                  >
                    관리자에게 알리기
                  </button>
                ))}
            </div>
          );
        })
      ) : (
        <p className="muted auto-next" style={{ margin: 0 }}>진행 중인 자동화가 없어요.</p>
      )}
    </section>
  );
}
