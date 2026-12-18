"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import {
  CAMPAIGN_TYPE_META,
  CHANNELS,
  CHANNEL_META,
  LANG_META,
  ROLE_META,
  addChannelTask,
  applyCandidate,
  canReadCampaign,
  confirmBrief,
  currentBrief,
  deriveShorts,
  draftOf,
  formatDate,
  formatDateTime,
  requestAgentRun,
  saveBriefVersion,
} from "../../../../workspace/domain";
import { BriefForm } from "../../../../workspace/brief-form";
import { useOffice } from "../../../../workspace/store";
import { ChannelTag, Empty, NotFound, PageHead, Panel, RunBadge, StatusBadge, formatDue } from "../../../../workspace/ui";

export default function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { state, me, act } = useOffice();
  const [editing, setEditing] = useState(false);
  const c = state.campaigns.find((x) => x.id === id);
  if (!c || !canReadCampaign(state, me.id, c.id)) return <NotFound what="캠페인" />;
  const isMgr = me.role === "manager";
  const brief = currentBrief(state, c)!;
  const tasks = state.tasks.filter((t) => t.campaignId === c.id && (isMgr || t.assigneeRole === me.role || (me.role === "youtube_shorts" && state.tasks.some((x) => x.sourceTaskId === t.id))));
  const versions = state.briefVersions.filter((b) => b.campaignId === c.id).sort((a, b) => b.version - a.version);
  const events = state.events.filter((e) => e.targetId === c.id || tasks.some((t) => t.id === e.targetId)).slice(0, 14);
  const suggestions = state.candidates.filter((x) => x.kind === "brief_summary" && x.targetId === c.id);
  const summaryRun = state.runs.find((r) => r.purpose === "brief_summary" && r.targetId === c.id);
  const confirmed = !!c.confirmedBriefVersionId;
  const missingChannels = CHANNELS.filter((ch) => !state.tasks.some((t) => t.campaignId === c.id && t.channel === ch && !t.sourceTaskId));

  return (
    <div className="page">
      <PageHead eyebrow={`${CAMPAIGN_TYPE_META[c.type]} · 브리프 v${brief.version}`} title={c.name}>
        {isMgr && !editing && <button className="btn-s" onClick={() => setEditing(true)}>브리프 수정</button>}
        {isMgr && (
          <button
            className={`btn-s ${confirmed ? "" : "primary"}`}
            onClick={() => act((s, a, now) => confirmBrief(s, a, c.id, now), "브리프를 확정했습니다. 기존 채널 작업은 그대로 두고 빠진 작업만 만듭니다.")}
          >
            {confirmed ? "브리프 다시 확정 (빠진 작업만)" : "브리프 확정 → 작업 생성"}
          </button>
        )}
      </PageHead>

      {!confirmed && <div className="banner warn">브리프 확정 전입니다. 확정하면 선택한 채널마다 작업이 하나씩 생깁니다.</div>}
      {brief.facts.some((f) => f.public && f.status !== "verified") && (
        <div className="banner warn">확인 필요 팩트가 있습니다: {brief.facts.filter((f) => f.public && f.status !== "verified").map((f) => f.label).join(", ")} — 해당 값이 들어간 결과물은 승인되지 않습니다.</div>
      )}

      {editing && (
        <Panel title={`브리프 수정 → v${brief.version + 1}로 저장`}>
          <p className="muted small" style={{ marginTop: 0 }}>공개 팩트·CTA·언어가 바뀌면 승인본은 재검토로 돌아가고 기존 게시 계획이 취소됩니다.</p>
          <BriefForm
            initial={{ type: c.type, name: c.name, dueAt: c.dueAt, ...brief, facts: brief.facts.map((f) => ({ ...f })) }}
            campaignFields={false}
            submitLabel="새 버전 저장"
            onCancel={() => setEditing(false)}
            onSubmit={(v) => {
              const res = act((s, a, now) =>
                saveBriefVersion(s, a, c.id, { goal: v.goal, target: v.target, language: v.language, cta: v.cta, references: v.references, channels: v.channels, facts: v.facts }, now),
              );
              if (res.ok) {
                setEditing(false);
              }
            }}
          />
        </Panel>
      )}

      <div className="split">
        <div className="stack">
          <Panel title="공통 브리프">
            <dl className="kv">
              <dt>목표</dt><dd>{brief.goal || <span className="faint">미입력</span>}</dd>
              <dt>타깃</dt><dd>{brief.target || <span className="faint">미입력</span>}</dd>
              <dt>게시 언어</dt><dd>{LANG_META[brief.language]}</dd>
              <dt>CTA</dt><dd>{brief.cta || <span className="faint">미입력</span>}</dd>
              <dt>참고 자료</dt><dd>{brief.references || "—"}</dd>
              <dt>채널</dt><dd className="pill-list">{brief.channels.map((ch) => <ChannelTag key={ch} channel={ch} />)}</dd>
              <dt>캠페인 마감</dt><dd>{formatDateTime(c.dueAt)} ({formatDue(c.dueAt)})</dd>
              <dt>담당 매니저</dt><dd>{state.members.find((m) => m.id === c.managerId)?.name}</dd>
            </dl>
          </Panel>

          <Panel title="매물 팩트">
            {brief.facts.length === 0 ? (
              <Empty title="등록된 팩트가 없습니다" />
            ) : (
              <div className="facts">
                {brief.facts.map((f) => (
                  <div key={f.key} className={`fact ${f.status !== "verified" ? "unverified" : ""} ${f.public ? "" : "private"}`}>
                    <b>{f.label}</b>
                    <span>{f.value || <span className="faint">누락</span>}</span>
                    <span className={`badge ${f.status === "verified" ? "tone-ok" : "tone-warn"}`}>{f.status === "verified" ? "확인됨" : "확인 필요"}</span>
                    <small>
                      출처: {f.source || "없음"}{f.checkedAt ? ` · 확인일 ${formatDate(f.checkedAt)}` : ""}{f.public ? "" : " · 비공개 (AI 입력 제외)"}
                    </small>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title="담당별 결과물"
            action={
              isMgr && confirmed && missingChannels.length > 0 ? (
                <select
                  value=""
                  onChange={(e) => e.target.value && act((s, a, now) => addChannelTask(s, a, c.id, e.target.value as (typeof CHANNELS)[number], now), "채널 작업을 추가했습니다.")}
                  aria-label="채널별 작업 추가"
                >
                  <option value="">+ 채널 작업 추가</option>
                  {missingChannels.map((ch) => <option key={ch} value={ch}>{CHANNEL_META[ch].label}</option>)}
                </select>
              ) : null
            }
          >
            {tasks.length === 0 ? (
              <Empty icon="🧩" title="아직 작업이 없습니다">{isMgr ? "브리프를 확정하면 채널별 작업이 생깁니다." : ""}</Empty>
            ) : (
              <div className="stack">
                {tasks.map((t) => {
                  const cur = draftOf(state, t.currentVersionId);
                  const appr = draftOf(state, t.approvedVersionId);
                  const src = t.sourceTaskId ? state.tasks.find((x) => x.id === t.sourceTaskId) : null;
                  const srcV = draftOf(state, t.sourceVersionId);
                  return (
                    <div key={t.id} className="panel" style={{ boxShadow: "none" }}>
                      <div className="panel-body stack" style={{ gap: 8 }}>
                        <div className="row between">
                          <span className="row">
                            <ChannelTag channel={t.channel} />
                            <Link href={`/tasks/${t.id}`}><b>{t.format}</b></Link>
                            <StatusBadge status={t.status} />
                          </span>
                          <span className="small muted">{ROLE_META[t.assigneeRole].label} · {state.members.find((m) => m.id === t.assigneeId)?.name ?? "미배정"} · {formatDue(t.dueAt)}</span>
                        </div>
                        <div className="small muted">
                          현재 v{cur?.number ?? 0}{appr ? ` · 승인본 v${appr.number}` : ""}
                          {src && ` · 원본 롱폼 승인 v${srcV?.number ?? "?"} 참고`}
                        </div>
                        {t.flags.map((f) => <div key={f} className="banner warn small">{f}</div>)}
                        {isMgr && t.channel === "youtube_long" && t.approvedVersionId && (
                          <div>
                            <button className="btn-s sm" onClick={() => act((s, a, now) => deriveShorts(s, a, t.id, now), "롱폼 승인본에서 쇼츠 파생 작업을 만들었습니다.")}>
                              쇼츠용 작업 만들기
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>

        <div className="stack">
          {isMgr && (
            <Panel title="매니저 제안">
              <p className="muted small" style={{ marginTop: 0 }}>브리프 요약과 작업 분배안을 제안합니다. 적용은 사람이 합니다.</p>
              <div className="row">
                <button
                  className="btn-s sm"
                  onClick={() =>
                    act(
                      (s, a, now) => requestAgentRun(s, a, { purpose: "brief_summary", targetId: c.id, idempotencyKey: `summary:${c.id}:${c.currentBriefVersionId}` }, now),
                      "브리프 요약·배정 제안을 요청했습니다.",
                    )
                  }
                >
                  요약 · 배정 제안 받기
                </button>
                {summaryRun && <RunBadge status={summaryRun.status} />}
              </div>
              {suggestions.map((sg) => (
                <div key={sg.id} className="comment" style={{ marginTop: 10 }}>
                  {sg.stale && <div className="badge tone-warn" style={{ marginBottom: 6 }}>{sg.staleReason}</div>}
                  <p style={{ margin: "0 0 6px" }}>{sg.content.summary}</p>
                  <p style={{ margin: "0 0 6px" }} className="muted">{sg.content.assignment}</p>
                  <p className="small faint" style={{ margin: 0 }}>마감 제안: 롱폼 D-{sg.content.due_youtube_long} · 인스타 D-{sg.content.due_instagram} · 쇼츠 D-{sg.content.due_youtube_shorts} (캠페인 마감 기준)</p>
                  <div className="row" style={{ marginTop: 8 }}>
                    {sg.appliedAt ? (
                      <span className="badge tone-ok">적용됨 · {formatDateTime(sg.appliedAt)}</span>
                    ) : (
                      <button className="btn-s sm" onClick={() => act((s, a, now) => applyCandidate(s, a, sg.id, 0, now), "제안의 마감 조정을 적용했습니다.")}>마감 제안 적용</button>
                    )}
                  </div>
                </div>
              ))}
            </Panel>
          )}

          <Panel title="브리프 버전">
            <ul className="feed">
              {versions.map((b) => (
                <li key={b.id}>
                  <time>{formatDateTime(b.createdAt)}</time>
                  <span>
                    v{b.version}
                    {b.id === c.confirmedBriefVersionId && <span className="badge tone-ok" style={{ marginLeft: 6 }}>확정</span>}
                    {b.id === c.currentBriefVersionId && <span className="badge tone-neutral" style={{ marginLeft: 6 }}>현재</span>}
                    <div className="faint small">CTA: {b.cta || "—"} · 팩트 {b.facts.length}개</div>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="변경 이력">
            {events.length ? (
              <ul className="feed">
                {events.map((e) => (
                  <li key={e.id}><time>{formatDateTime(e.at)}</time><span>{e.summary}</span></li>
                ))}
              </ul>
            ) : <Empty title="기록 없음" />}
          </Panel>
        </div>
      </div>
    </div>
  );
}
