"use client";

import type { OfficeApprovalSummary } from "./office-approval-summary";
import Link from "next/link";
import { floorLogin } from "../app/street/district";
import { useRef, useState, type ReactNode } from "react";
import { approvalInboxes, approvalLabels, approvalPageSize, approvalRefreshMs, approvalWaitLabel, type ApprovalSource, type ApprovalInbox, decisionLabels, senderLabels, type ApprovalList, type ApprovalRequest, type ApprovalStatus, type Decision } from "./approval-requests";
import { officeTimestamp } from "./office-management";
import { officeTabLabel, type OfficeId } from "./team-directory";
import { managementApi, useManagementData } from "./use-office-management";
import { Panel } from "./ui";
import "./approval-requests.css";

const resource = "approval-requests";
function refreshRequests() {
  window.dispatchEvent(new Event("yc-office-updated:" + resource));
  window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
}

const tones: Record<ApprovalStatus, string> = { pending: "warn", accepted: "ok", rejected: "bad", reconsider: "review" };

export function ApprovalRequestList({ requests, cards = [], onCard, team, inbox = "agent", admin = team === undefined, allowSubmit = false, startPending = admin }: {
  team?: OfficeId; inbox?: ApprovalInbox; admin?: boolean; allowSubmit?: boolean; startPending?: boolean;
  requests?: OfficeApprovalSummary["requests"];
  cards?: OfficeApprovalSummary["pending"];
  onCard?: (id:string) => void;
}) {
  const [status, setStatus] = useState<ApprovalStatus | "all">(startPending ? "pending" : "all");
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState("");
  const shared = status === "pending" && page === 0 && inbox === "agent" ? requests : undefined;
  const query = useManagementData<ApprovalList>(resource, {
    team: team ?? "all", inbox, status, offset: String(page * approvalPageSize),
  }, !shared, approvalRefreshMs);
  const {data,error,refresh} = shared ?? query;
  const showCards = page === 0 && (status === "pending" || status === "all") && cards.length > 0;

  return <Panel title={approvalInboxes[inbox]} action={inbox === "human" ? <span className="muted">토론토 동부 시간</span>
    : status === "pending" && data ? <span className="badge">결재 대기 {data.total + cards.length}건</span> : null}>
    <div className="stack">
      {allowSubmit && team && inbox === "human" && <AdminApprovalRequest team={team} onSubmitted={() => {
        setStatus("all");
        setPage(0);
        setNotice("관리자에게 승인 요청을 보냈어요.");
        refreshRequests();
      }}/>}
      <div className="row approval-filters" role="group" aria-label="승인 요청 상태">
        {(["pending", "accepted", "rejected", "reconsider", "all"] as const).map(filter =>
          <button key={filter} type="button" className="btn-s" aria-pressed={status === filter}
            onClick={() => { setStatus(filter); setPage(0); setNotice(""); }}>
            {filter === "all" ? "전체" : approvalLabels[filter]}
          </button>
        )}
      </div>
      {notice && <p className="approval-feedback" role="status">{notice}</p>}
      {error && <div className="row"><p role="alert">{error}</p><button type="button" className="btn-s" onClick={() => void refresh()}>다시 불러오기</button></div>}
      {!data && !error && <p role="status">승인 요청을 불러오는 중…</p>}
      {!showCards && data?.items.length === 0 && <p className="muted">이 상태의 승인 요청이 없어요.</p>}
      {data?.items.map(item => <RequestCard key={item.id} item={item} admin={admin} onDecided={decision => {
        setNotice(decisionLabels[decision] + " 처리했어요.");
        setPage(0);
        refreshRequests();
      }}/>)}
      {showCards && cards.map(card =>
        <button type="button" className="btn-s approval-card-jump" key={card.id} onClick={() => onCard?.(card.id)}>
          <span>{card.title}</span><span className="muted">상세 보기 →</span>
        </button>)}
      {(page > 0 || data?.more) && <div className="row">
        <button type="button" className="btn-s" disabled={page === 0} onClick={() => setPage(page - 1)}>이전 요청</button>
        <button type="button" className="btn-s" disabled={!data?.more} onClick={() => setPage(page + 1)}>다음 요청</button>
      </div>}
    </div>
  </Panel>;
}

export function AdminApprovalRequest({ team, draft, onSubmitted }: {
  team: OfficeId;
  draft?: { title: string; detail: string };
  onSubmitted?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef<string | null>(null);
  if (!open) return <div className="row">
    <button type="button" className={draft ? "btn-s sm" : "btn-s primary"} onClick={() => {
      setSent(false);
      setError("");
      if (draft) {
        requestId.current = null;
        setTitle(draft.title);
        setDetail(draft.detail);
      }
      setOpen(true);
    }}>관리자 승인 요청</button>
    {sent && <span role="status">관리자에게 승인 요청을 보냈어요.</span>}
  </div>;

  return <form className="approval-form stack" onSubmit={async event => {
    event.preventDefault();
    if (saving || !title.trim() || !detail.trim()) return;
    setSaving(true);
    setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      await managementApi(resource, { team, inbox:"human" }, { action:"submit", id:requestId.current, title, detail });
      requestId.current = null;
      setTitle("");
      setDetail("");
      setOpen(false);
      if (onSubmitted) onSubmitted();
      else {
        setSent(true);
        refreshRequests();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "승인 요청을 보내지 못했어요.");
    } finally {
      setSaving(false);
    }
  }}>
    <label className="field"><span>요청 제목</span>
      <input autoFocus required maxLength={160} disabled={saving} value={title}
        onChange={event => { requestId.current = null; setTitle(event.target.value); }}/>
    </label>
    <label className="field"><span>요청 내용</span>
      <textarea required maxLength={24000} rows={4} disabled={saving} value={detail}
        onChange={event => { requestId.current = null; setDetail(event.target.value); }}/>
    </label>
    {error && <p role="alert">{error}</p>}
    <div className="row">
      <button type="submit" className="btn-s primary" disabled={saving || !title.trim() || !detail.trim()}>관리자에게 보내기</button>
      <button type="button" className="btn-s" disabled={saving} onClick={() => setOpen(false)}>취소</button>
    </div>
  </form>;
}

export function ForwardApprovalButton({ team, source, requiresTeamLogin = false }: {
  team: "yt" | "kr";
  source: ApprovalSource;
  requiresTeamLogin?: boolean;
}) {
  const sending = useRef(false);
  const [requestedAt, setRequestedAt] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [showLogin, setShowLogin] = useState(false);

  async function forward() {
    if (sending.current || requestedAt !== undefined) return;
    if (requiresTeamLogin) {
      setShowLogin(true);
      return;
    }
    setShowLogin(false);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await managementApi<{requestedAt:number}>(resource, { team, personal: "1" }, {
        action: "forward", kind: source.kind, sourceId: source.id,
        ...(source.kind === "job" ? { version: source.version } : {}),
      });
      setRequestedAt(result.requestedAt);
      refreshRequests();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "승인 요청을 보내지 못했어요.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <>
    {requestedAt === undefined
      ? <button type="button" className="btn-s primary approval-forward-button" disabled={busy} onClick={() => void forward()}>
        {busy ? "보내는 중…" : "관리자 승인요청"}
      </button>
      : <span role="status">요청 보냄 · <ApprovalTime value={requestedAt}/> · <Link href="/team/approvals?inbox=human">보낸 요청 보기</Link></span>}
    {showLogin && <span role="status">
      이 요청은 해당 사무실에서 보낼 수 있어요. <a href={floorLogin(team)}>{officeTabLabel(team)} 로그인</a>
    </span>}
    {error && <span role="alert">{error}</span>}
  </>;
}

function ApprovalTime({ value }: { value: number }) {
  return <time dateTime={new Date(value).toISOString()}>{officeTimestamp.format(value)}</time>;
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="muted">{label}</dt><dd>{children}</dd></div>;
}

function RequestCard({ item, admin, onDecided }: { item: ApprovalRequest; admin: boolean; onDecided: (decision: Decision) => void }) {
  const [review, setReview] = useState(false);
  const [reconsider, setReconsider] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function decide(status: Decision) {
    if (saving || (status === "reconsider" && !reason.trim())) return;
    setSaving(true);
    setError("");
    try {
      await managementApi(resource, { team: item.team }, { action: "decide", id: item.id, status, reason });
      setReview(false);
      onDecided(status);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "검토 결과를 저장하지 못했어요.");
    } finally { setSaving(false); }
  }

  const teamRequest = item.senderRole === "human" && (item.team === "yt" || item.team === "kr");
  const waiting = teamRequest && item.status === "pending" ? approvalWaitLabel(item.requestedAt, Date.now()) : null;
  return <article className="approval-request stack">
    <div className="between approval-title">
      <h3>{item.title}</h3>
      <div className="row">
        <span className={`badge tone-${tones[item.status]}`}>{approvalLabels[item.status]}</span>
        {waiting && <span className={`badge tone-${waiting === "일주일 이상" ? "bad" : "warn"}`}>
          {waiting} {admin ? "미처리" : "관리자 답변 없음"}
        </span>}
      </div>
    </div>
    <dl className="approval-meta">
      <Meta label="사무실">{officeTabLabel(item.team as OfficeId)}</Meta>
      <Meta label="보낸 사람">{item.sender} · {senderLabels[item.senderRole]}</Meta>
      {item.automated ? <Meta label="요청 방식">팀장 자동 검토</Meta>
        : item.senderRole !== "human" && <Meta label="제출한 사용자">{item.submittedBy}</Meta>}
      <Meta label={teamRequest ? (admin ? "접수 시각" : "보낸 시각") : "요청 시각"}><ApprovalTime value={item.requestedAt}/></Meta>
      {item.decidedAt !== null && <Meta label="처리 시각"><ApprovalTime value={item.decidedAt}/> · {item.reviewedBy}</Meta>}
    </dl>
    <p className="approval-detail">{item.detail}</p>
    {item.humanDecision && <div className="approval-detail approval-reason"><b>사람이 결정해야 할 내용</b><p>{item.humanDecision}</p></div>}
    {item.reason && <div className="approval-detail approval-reason"><b>재검토 사유</b><p>{item.reason}</p></div>}
    {admin && item.status === "pending" && <>
      {!review ? <div><button type="button" className="btn-s" onClick={() => setReview(true)}>검토하기</button></div>
      : <div className="stack">
        <div className="row">
          <button type="button" className="btn-s primary" disabled={saving} onClick={() => void decide("accepted")}>수락</button>
          <button type="button" className="btn-s danger" disabled={saving} onClick={() => void decide("rejected")}>거절</button>
          <button type="button" className="btn-s" disabled={saving} aria-expanded={reconsider} onClick={() => setReconsider(!reconsider)}>재검토 요청</button>
          <button type="button" className="btn-s" disabled={saving} onClick={() => { setReview(false); setReconsider(false); setError(""); }}>닫기</button>
        </div>
        {reconsider && <form className="approval-form stack" onSubmit={event => { event.preventDefault(); void decide("reconsider"); }}>
          <label className="field"><span>재검토 사유</span><textarea autoFocus rows={3} required maxLength={4000} value={reason} onChange={event => setReason(event.target.value)}/></label>
          <div><button type="submit" className="btn-s primary" disabled={saving || !reason.trim()}>사유와 함께 보내기</button></div>
        </form>}
        {error && <p role="alert">{error}</p>}
      </div>}
    </>}
  </article>;
}
