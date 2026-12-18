"use client";

import { useSearchParams } from "next/navigation";
import { formatDate, updateAsset, type Asset } from "../../../workspace/domain";
import { useOffice } from "../../../workspace/store";
import {SharedAssetsPanel} from "../../../workspace/shared-assets-panel";
import { Empty, Panel } from "../../../workspace/ui";

const KIND: Record<Asset["kind"], string> = { image: "이미지", video: "영상", doc: "문서", link: "원본 링크" };

export default function AssetsPage() {
  const {me}=useOffice();
  const trash=useSearchParams().get("assetTrash");
  const isMgr=me.role==="manager";
  if (trash==="admin" && isMgr) return <SharedAssetsPanel visibility="admin"/>;
  return <>
    <SharedAssetsPanel/>
    {isMgr && trash!=="shared" && <details className="page">
      <summary><strong>관리자 전용 자료</strong></summary>
      <SharedAssetsPanel visibility="admin"/>
      <details>
        <summary>이 브라우저에 저장된 캠페인 자료</summary>
        <LegacyAssets/>
      </details>
    </details>}
  </>;
}

function LegacyAssets() {
  const {state,me,act}=useOffice();
  const isMgr=me.role==="manager";
  const assets=state.assets;
  return (
    <div className="stack">
      <Panel title={`자료 ${assets.length}`}>
        {assets.length === 0 ? (
          <Empty icon="🖼️" title="자료가 없습니다" />
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>자료</th><th>유형</th><th>공개 권한</th><th>원본</th><th>캠페인</th><th>사용 범위</th></tr></thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id}>
                    <td><b>{a.title}</b><div className="faint small">{formatDate(a.createdAt)}</div></td>
                    <td>{KIND[a.kind]}</td>
                    <td>
                      {isMgr ? (
                        <select
                          value={a.rights}
                          onChange={(e) => act((s, u, now) => updateAsset(s, u, a.id, { rights: e.target.value as Asset["rights"] }, now), "권리 상태를 변경했습니다.")}
                          aria-label={`${a.title} 공개 권한`}
                        >
                          <option value="confirmed">확인됨</option>
                          <option value="unconfirmed">미확인</option>
                        </select>
                      ) : (
                        <span className={`badge ${a.rights === "confirmed" ? "tone-ok" : "tone-warn"}`}>{a.rights === "confirmed" ? "확인됨" : "미확인"}</span>
                      )}
                    </td>
                    <td>
                      {a.url.startsWith("https://example.com/") ? <span className="muted">예시 자료 · 원본 없음</span> : a.reachable ? <a href={a.url} target="_blank" rel="noreferrer" className="small">열기 ↗</a> : <span className="badge tone-bad">접근 불가</span>}
                      {isMgr && (
                        <div>
                          <button className="btn-s ghost sm" onClick={() => act((s, u, now) => updateAsset(s, u, a.id, { reachable: !a.reachable }, now))}>
                            {a.reachable ? "접근 불가로 표시" : "접근 복구"}
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="pill-list">
                        {a.campaignIds.map((cid) => <span key={cid} className="badge tone-neutral">{state.campaigns.find((c) => c.id === cid)?.name}</span>)}
                        {isMgr && (
                          <select
                            value=""
                            onChange={(e) => e.target.value && act((s, u, now) => updateAsset(s, u, a.id, { campaignIds: [...a.campaignIds, e.target.value] }, now), "캠페인에 연결했습니다.")}
                            aria-label="캠페인 연결"
                          >
                            <option value="">+ 연결</option>
                            {state.campaigns.filter((c) => !a.campaignIds.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="small">{a.note || <span className="faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
