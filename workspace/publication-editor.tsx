"use client";

import Link from "next/link";
import { useState } from "react";
import { archiveLocalItem } from "./office-trash-client";
import { CHANNEL_META, cancelPlan, draftOf, formatDateTime, isoToTorontoLocal, planPublication, recordPublication, torontoLocalToIso } from "./domain";
import { useOffice } from "./store";
import { ChannelTag, StatusBadge } from "./ui";

const DAY = 86400000;

export function PlanRow({ taskId }: { taskId: string }) {
  const { state, me, act } = useOffice();
  const t = state.tasks.find((x) => x.id === taskId)!;
  const [at, setAt] = useState(() => isoToTorontoLocal(new Date(Date.now() + 2 * DAY).toISOString()).slice(0, 11) + "10:00");
  const v = draftOf(state, t.approvedVersionId);
  return (
    <div className="row between">
      <span className="row">
        <ChannelTag channel={t.channel} />
        <Link href={`/tasks/${t.id}`}><b>{state.campaigns.find(campaign => campaign.id === t.campaignId)?.name}</b> · {t.format}</Link>
        <span className="badge tone-ok">승인 v{v?.number}</span>
      </span>
      {me.role === "manager" && (
        <span className="row">
          <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="게시 예정 시각" />
          <button className="btn-s sm primary" onClick={() => act((s, a, now) => planPublication(s, a, t.id, { versionId: t.approvedVersionId!, plannedAt: torontoLocalToIso(at) }, now), "게시 예정으로 등록했습니다.")}>날짜 지정</button>
        </span>
      )}
    </div>
  );
}

export function PubModal({ pubId, onClose, readOnly = false }: { pubId: string; onClose: () => void; readOnly?: boolean }) {
  const { state, me, act } = useOffice();
  const p = state.publications.find((x) => x.id === pubId)!;
  const t = state.tasks.find((x) => x.id === p.taskId)!;
  const campaignName = state.campaigns.find(campaign => campaign.id === t.campaignId)?.name;
  const isMgr = me.role === "manager" && !readOnly;
  const [at, setAt] = useState(isoToTorontoLocal(p.plannedAt));
  const [url, setUrl] = useState("");
  const [pubAt, setPubAt] = useState(() => isoToTorontoLocal(new Date().toISOString()));
  const v = draftOf(state, p.versionId);
  const live = !p.canceledAt && !p.publishedAt;
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="게시 일정" onClick={(e) => e.stopPropagation()}>
        <header className="panel-head">
          <h2 className="row"><ChannelTag channel={t.channel} />{campaignName}</h2>
          <button className="btn-s sm ghost" onClick={onClose}>닫기</button>
        </header>
        <div className="panel-body">
          <dl className="kv">
            <dt>작업 상태</dt><dd><StatusBadge status={t.status} /></dd>
            <dt>계획 버전</dt><dd>v{v?.number} {p.versionId === t.approvedVersionId ? "(현재 승인본)" : "(현재 승인본 아님)"}</dd>
            <dt>게시 예정</dt><dd>{formatDateTime(p.plannedAt)}</dd>
            {p.canceledAt && <><dt>취소</dt><dd>{formatDateTime(p.canceledAt)} · {p.cancelReason}</dd></>}
            {p.publishedAt && (
              <>
                <dt>게시 시각</dt><dd>{formatDateTime(p.publishedAt)} (입력값)</dd>
                <dt>서버 기록</dt><dd>{formatDateTime(p.recordedAt)}</dd>
                <dt>URL</dt><dd><a href={p.url!} target="_blank" rel="noreferrer">{p.url}</a></dd>
              </>
            )}
          </dl>
          {t.flags.map((f) => <div key={f} className="banner warn small">{f}</div>)}
          {isMgr && live && (
            <>
              <div className="row">
                <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="새 게시 예정 시각" />
                <button className="btn-s sm" onClick={() => { const r = act((s, a, now) => planPublication(s, a, t.id, { versionId: p.versionId, plannedAt: torontoLocalToIso(at) }, now), "일정을 변경했습니다."); if (r.ok) onClose(); }}>일정 변경</button>
                <button className="btn-s sm danger" onClick={() => {
                  const result = act((s, a, now) => cancelPlan(s, a, t.id, now), "일정을 취소했습니다. 승인은 유지됩니다.");
                  if (!result.ok) return;
                  archiveLocalItem({
                    kind: "calendar", team: "hq", title: campaignName ?? "게시 일정", detail: formatDateTime(p.plannedAt),
                  }, { source: "publication", task: t.id, version: t.lockVersion + 1, plan: p.id });
                  onClose();
                }}>일정 취소</button>
              </div>
              <div className="stack" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <b className="small">수동 게시 기록</b>
                <label className="field"><span>게시 URL (https · {CHANNEL_META[t.channel].domains.join(", ")})</span>
                  <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t.channel === "instagram" ? "https://www.instagram.com/p/…" : "https://www.youtube.com/watch?v=…"} />
                </label>
                <label className="field"><span>실제 게시 시각 (토론토)</span>
                  <input type="datetime-local" value={pubAt} onChange={(e) => setPubAt(e.target.value)} />
                </label>
                <button
                  className="btn-s primary"
                  onClick={() => {
                    const r = act((s, a, now) => recordPublication(s, a, { workspaceId: state.workspace.id, taskId: t.id, versionId: p.versionId, url, publishedAt: torontoLocalToIso(pubAt) }, now), "게시 기록을 저장했습니다.");
                    if (r.ok) onClose();
                  }}
                >
                  게시 기록 저장
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
