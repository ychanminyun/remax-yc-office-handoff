"use client";

import { useState } from "react";
import {
  CAMPAIGN_TYPE_META,
  CHANNELS,
  CHANNEL_META,
  LANG_META,
  isoToTorontoLocal,
  torontoLocalToIso,
  type BriefInput,
  type CampaignType,
  type Fact,
  type Lang,
} from "./domain";

export interface BriefFormValue extends BriefInput {
  type: CampaignType;
  name: string;
  dueAt: string;
}

const LISTING_FACTS: Fact[] = ["매물명", "가격", "면적", "주소", "층수"].map((label, i) => ({
  key: `f${i}`,
  label,
  value: "",
  source: "",
  checkedAt: null,
  status: "needs_check",
  public: true,
}));

export function emptyBrief(): BriefFormValue {
  return {
    type: "listing",
    name: "",
    dueAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    goal: "",
    target: "",
    language: "BOTH",
    cta: "",
    references: "",
    channels: ["instagram", "youtube_long", "youtube_shorts"],
    facts: LISTING_FACTS.map((f) => ({ ...f })),
  };
}

/** 캠페인 생성·브리프 수정 공용 폼. campaignFields=false면 브리프 필드만 편집 */
export function BriefForm({
  initial,
  campaignFields,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: BriefFormValue;
  campaignFields: boolean;
  submitLabel: string;
  onSubmit: (v: BriefFormValue) => void;
  onCancel?: () => void;
}) {
  const [v, setV] = useState<BriefFormValue>(initial);
  const set = <K extends keyof BriefFormValue>(k: K, val: BriefFormValue[K]) => setV((p) => ({ ...p, [k]: val }));
  const setFact = (i: number, patch: Partial<Fact>) =>
    setV((p) => ({ ...p, facts: p.facts.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <div className="form-grid">
        {campaignFields && (
          <>
            <label className="field">
              <span>콘텐츠 유형 <i>*</i></span>
              <select value={v.type} onChange={(e) => set("type", e.target.value as CampaignType)}>
                {Object.entries(CAMPAIGN_TYPE_META).map(([k, l]) => (
                  <option key={k} value={k}>{l}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>캠페인 이름 <i>*</i></span>
              <input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="예: YC 데모 콘도" required />
            </label>
            <label className="field">
              <span>캠페인 마감 (토론토) <i>*</i></span>
              <input type="datetime-local" value={isoToTorontoLocal(v.dueAt)} onChange={(e) => set("dueAt", torontoLocalToIso(e.target.value))} required />
            </label>
          </>
        )}
        <label className="field">
          <span>게시 언어</span>
          <select value={v.language} onChange={(e) => set("language", e.target.value as Lang)}>
            {Object.entries(LANG_META).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </label>
        <label className="field wide">
          <span>목표</span>
          <input value={v.goal} onChange={(e) => set("goal", e.target.value)} placeholder="예: 첫 주 쇼잉 예약 10건" />
        </label>
        <label className="field">
          <span>타깃</span>
          <input value={v.target} onChange={(e) => set("target", e.target.value)} />
        </label>
        <label className="field">
          <span>CTA</span>
          <input value={v.cta} onChange={(e) => set("cta", e.target.value)} placeholder="예: DM으로 쇼잉 예약" />
        </label>
        <label className="field wide">
          <span>참고 자료</span>
          <textarea value={v.references} onChange={(e) => set("references", e.target.value)} style={{ minHeight: 56 }} />
        </label>
        <fieldset className="field wide" style={{ border: 0, padding: 0, margin: 0 }}>
          <span>채널 선택</span>
          <div className="row">
            {CHANNELS.map((c) => (
              <label key={c} className="check">
                <input
                  type="checkbox"
                  checked={v.channels.includes(c)}
                  onChange={(e) => set("channels", e.target.checked ? [...v.channels, c] : v.channels.filter((x) => x !== c))}
                />
                {CHANNEL_META[c].label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="field">
        <span>팩트와 출처 — 확인되지 않은 값은 게시 문안에 확정값으로 쓰지 않습니다</span>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>항목</th>
                <th>값</th>
                <th>출처</th>
                <th>확인</th>
                <th>공개</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {v.facts.map((f, i) => (
                <tr key={f.key}>
                  <td><input value={f.label} onChange={(e) => setFact(i, { label: e.target.value })} style={{ width: 96 }} /></td>
                  <td><input value={f.value} onChange={(e) => setFact(i, { value: e.target.value })} /></td>
                  <td><input value={f.source} onChange={(e) => setFact(i, { source: e.target.value })} placeholder="계약서, 평면도…" /></td>
                  <td>
                    <select
                      value={f.status}
                      onChange={(e) =>
                        setFact(i, { status: e.target.value as Fact["status"], checkedAt: e.target.value === "verified" ? new Date().toISOString() : null })
                      }
                    >
                      <option value="verified">확인됨</option>
                      <option value="needs_check">확인 필요</option>
                    </select>
                  </td>
                  <td>
                    <input type="checkbox" checked={f.public} onChange={(e) => setFact(i, { public: e.target.checked })} aria-label="공개 가능" />
                  </td>
                  <td>
                    <button type="button" className="btn-s ghost sm" onClick={() => setV((p) => ({ ...p, facts: p.facts.filter((_, j) => j !== i) }))}>삭제</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <button
            type="button"
            className="btn-s sm"
            onClick={() =>
              setV((p) => ({
                ...p,
                facts: [...p.facts, { key: `f${Date.now()}`, label: "", value: "", source: "", checkedAt: null, status: "needs_check", public: true }],
              }))
            }
          >
            + 팩트 추가
          </button>
        </div>
      </div>

      <div className="row" style={{ justifyContent: "flex-end" }}>
        {onCancel && <button type="button" className="btn-s" onClick={onCancel}>취소</button>}
        <button type="submit" className="btn-s primary">{submitLabel}</button>
      </div>
    </form>
  );
}
