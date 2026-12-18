"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  CAMPAIGN_TYPE_META,
  CHANNELS,
  LANG_META,
  canReadCampaign,
  createCampaign,
  currentBrief,
  formatDateTime,
  type CampaignType,
  type Channel,
} from "../../../workspace/domain";
import { BriefForm, emptyBrief } from "../../../workspace/brief-form";
import { useOffice } from "../../../workspace/store";
import { ChannelTag, Empty, PageHead, Panel, StatusBadge, formatDue } from "../../../workspace/ui";

type Stage = "all" | "brief" | "active" | "review" | "done";
const STAGES: { k: Stage; l: string }[] = [
  { k: "all", l: "전체" },
  { k: "brief", l: "브리프 작성" },
  { k: "active", l: "제작 중" },
  { k: "review", l: "검토 대기" },
  { k: "done", l: "게시 완료" },
];

export default function CampaignsPage() {
  const { state, me, act, now } = useOffice();
  const router = useRouter();
  const params = useSearchParams();
  const [creating, setCreating] = useState(params?.get("new") === "1");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<Stage>("all");
  const [type, setType] = useState<"all" | CampaignType>("all");
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [due, setDue] = useState<"all" | "7" | "late">("all");
  const isMgr = me.role === "manager";

  const rows = state.campaigns
    .filter((c) => canReadCampaign(state, me.id, c.id))
    .map((c) => {
      const tasks = state.tasks.filter((t) => t.campaignId === c.id && (isMgr || t.assigneeRole === me.role));
      const st: Stage = !c.confirmedBriefVersionId
        ? "brief"
        : tasks.length && tasks.every((t) => t.status === "PUBLISHED")
          ? "done"
          : tasks.some((t) => t.status === "IN_REVIEW")
            ? "review"
            : "active";
      return { c, tasks, st };
    })
    .filter(({ c, st, tasks }) => {
      if (q && !c.name.toLowerCase().includes(q.toLowerCase())) return false;
      if (stage !== "all" && st !== stage) return false;
      if (type !== "all" && c.type !== type) return false;
      if (channel !== "all" && !tasks.some((t) => t.channel === channel)) return false;
      const d = Date.parse(c.dueAt) - now;
      if (due === "7" && (d < 0 || d > 7 * 86400000)) return false;
      if (due === "late" && d >= 0) return false;
      return true;
    });

  return (
    <div className="page">
      <PageHead title="캠페인">
        {isMgr && !creating && <button className="btn-s primary" onClick={() => setCreating(true)}>+ 캠페인 생성</button>}
      </PageHead>

      {creating && isMgr && (
        <Panel title="새 캠페인 브리프">
          <BriefForm
            initial={emptyBrief()}
            campaignFields
            submitLabel="캠페인 만들기"
            onCancel={() => setCreating(false)}
            onSubmit={(v) => {
              const res = act((s, a, now) => createCampaign(s, a, v, now), "캠페인을 만들었습니다. 브리프를 확정하면 채널 작업이 생깁니다.");
              if (res.ok) router.push(`/campaigns/${res.value}`);
            }}
          />
        </Panel>
      )}

      <div className="filters">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="캠페인 검색" aria-label="캠페인 검색" />
        <div className="chips" role="group" aria-label="단계">
          {STAGES.map((s) => (
            <button key={s.k} className={stage === s.k ? "on" : ""} onClick={() => setStage(s.k)}>{s.l}</button>
          ))}
        </div>
        <select value={type} onChange={(e) => setType(e.target.value as typeof type)} aria-label="콘텐츠 유형">
          <option value="all">모든 유형</option>
          {Object.entries(CAMPAIGN_TYPE_META).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={channel} onChange={(e) => setChannel(e.target.value as typeof channel)} aria-label="채널">
          <option value="all">모든 채널</option>
          {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={due} onChange={(e) => setDue(e.target.value as typeof due)} aria-label="마감">
          <option value="all">모든 마감</option>
          <option value="7">7일 이내</option>
          <option value="late">마감 지남</option>
        </select>
      </div>

      <Panel title={`캠페인 ${rows.length}`}>
        {rows.length === 0 ? (
          <Empty icon="📁" title={state.campaigns.length ? "조건에 맞는 캠페인이 없습니다" : "아직 캠페인이 없습니다"}>
            {isMgr ? "‘캠페인 생성’으로 첫 브리프를 작성하세요." : "배정된 캠페인이 생기면 여기에 보입니다."}
          </Empty>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>캠페인</th><th>유형</th><th>단계</th><th>채널 작업</th><th>언어</th><th>마감</th></tr>
              </thead>
              <tbody>
                {rows.map(({ c, tasks, st }) => {
                  const b = currentBrief(state, c);
                  return (
                    <tr key={c.id}>
                      <td><Link href={`/campaigns/${c.id}`}><b>{c.name}</b></Link><div className="faint small">브리프 v{b?.version}</div></td>
                      <td>{CAMPAIGN_TYPE_META[c.type]}</td>
                      <td><span className={`badge ${st === "brief" ? "tone-warn" : st === "review" ? "tone-review" : st === "done" ? "tone-done" : "tone-work"}`}>{STAGES.find((x) => x.k === st)?.l}</span></td>
                      <td>
                        <div className="pill-list">
                          {tasks.length ? tasks.map((t) => (
                            <span key={t.id} className="row" style={{ gap: 3 }}><ChannelTag channel={t.channel} /><StatusBadge status={t.status} /></span>
                          )) : <span className="faint small">확정 전</span>}
                        </div>
                      </td>
                      <td>{b ? LANG_META[b.language] : "—"}</td>
                      <td className="small">{formatDue(c.dueAt)}<div className="faint">{formatDateTime(c.dueAt)}</div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
