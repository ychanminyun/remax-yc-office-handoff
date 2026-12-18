"use client";

import Link from "next/link";
import { useState } from "react";
import { useOrg } from "../../../workspace/org";
import { Crumbs, Kpis, StatusChip } from "../../../workspace/org-ui";
import { useOffice } from "../../../workspace/store";
import { PageHead, Panel } from "../../../workspace/ui";

export default function ChiefPage() {
  const { state: org, reassign, toggleHold } = useOrg();
  const { state } = useOffice();
  const [editing, setEditing] = useState<string | null>(null);
  const [target, setTarget] = useState("");

  const active = org.tasks.filter((t) => t.status !== "wait");
  const blocked = org.tasks.filter((t) => t.status === "blocked" && !t.held);
  const approvals = org.tasks.filter((t) => t.status === "approval" && !t.held);
  const reviews = state.tasks.filter((t) => t.status === "IN_REVIEW");
  const name = (id: string) => org.agents.find((a) => a.id === id)?.name ?? id;

  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: "AI 총괄 실장" }]} />
      <PageHead title="AI 총괄 실장">
        <Link href="/queue?new=1" className="btn-s primary">
          + 새 업무 요청
        </Link>
      </PageHead>
      <p className="muted" style={{ margin: "-10px 0 0" }}>
        요청을 분석하고 담당 AI를 배정한 뒤, 진행과 결과를 보고해요.
      </p>

      <Kpis
        items={[
          { label: "현재 배정", value: active.filter((t) => !t.held).length },
          { label: "막힌 업무", value: blocked.length, tone: blocked.length ? "bad" : undefined },
          { label: "승인 대기", value: approvals.length + reviews.length, tone: approvals.length + reviews.length ? "warn" : undefined },
        ]}
      />

      <Panel title="현재 배정">
        <div className="tbl-wrap">
          <table className="org-table">
            <thead>
              <tr>
                <th>업무</th>
                <th>담당</th>
                <th>상태</th>
                <th className="act" aria-label="관리" />
              </tr>
            </thead>
            <tbody>
              {active.map((t) => (
                <tr key={t.id} style={t.held ? { opacity: 0.55 } : undefined}>
                  <td>
                    {t.title}
                    {t.held && <span className="muted"> · 보류 중</span>}
                  </td>
                  <td>
                    {editing === t.id ? (
                      <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <select value={target || t.agentId} onChange={(e) => setTarget(e.target.value)} aria-label="새 담당">
                          {org.agents.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        <button
                          className="btn-s sm primary"
                          onClick={() => {
                            if (target && target !== t.agentId) reassign(t.id, target);
                            setEditing(null);
                            setTarget("");
                          }}
                        >
                          적용
                        </button>
                        <button className="btn-s sm ghost" onClick={() => setEditing(null)}>
                          취소
                        </button>
                      </span>
                    ) : (
                      <Link href={`/agents/${t.agentId}`}>{name(t.agentId)}</Link>
                    )}
                  </td>
                  <td>
                    <StatusChip status={t.status} />
                  </td>
                  <td className="act">
                    <details className="more">
                      <summary className="btn-s sm" aria-label={`${t.title} 관리`}>
                        ⋯
                      </summary>
                      <div className="more-pop">
                        <button
                          onClick={(e) => {
                            setEditing(t.id);
                            setTarget(t.agentId);
                            (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                          }}
                        >
                          배정 변경
                        </button>
                        <button
                          onClick={(e) => {
                            toggleHold(t.id);
                            (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                          }}
                        >
                          {t.held ? "보류 해제" : "보류"}
                        </button>
                      </div>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="막힌 업무">
          {blocked.length ? (
            <div className="stack">
              {blocked.map((t) => (
                <div key={t.id} className="run-card blocked">
                  <div className="between">
                    <b>{t.title}</b>
                    <StatusChip status="blocked" />
                  </div>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {name(t.agentId)} · {t.reason}
                  </span>
                  <div>
                    <Link href={t.reason?.includes("Dropbox") ? "/connections" : "/connections?tab=perms"} className="btn-s sm">
                      연결 및 권한에서 해결
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">막힌 업무가 없어요.</p>
          )}
        </Panel>
        <Panel title="승인 대기" action={<Link href="/reviews" className="btn-s sm">승인함</Link>}>
          {approvals.length + reviews.length ? (
            <ul className="pill-list" style={{ display: "grid", gap: 6, margin: 0, padding: 0, listStyle: "none" }}>
              {approvals.map((t) => (
                <li key={t.id}>
                  {t.title} <span className="muted">— {name(t.agentId)}</span>
                </li>
              ))}
              {reviews.map((t) => (
                <li key={t.id}>
                  <Link href={`/tasks/${t.id}`}>{state.campaigns.find((c) => c.id === t.campaignId)?.name ?? "캠페인"} · {t.format}</Link> <span className="muted">— 검토 요청</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">승인할 결과물이 없어요.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
