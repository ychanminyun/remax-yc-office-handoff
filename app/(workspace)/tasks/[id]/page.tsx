"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CHANNEL_META,
  ROLE_META,
  UNVERIFIED_MARK,
  REVIEW_CHECKLIST,
  activePlan,
  applyCandidate,
  approvalBlockers,
  briefOf,
  canReadTask,
  cancelRun,
  currentBrief,
  draftOf,
  formatDate,
  formatDateTime,
  isEditableStatus,
  isoToTorontoLocal,
  planPublication,
  requestAgentRun,
  reviewTask,
  revokeApproval,
  saveDraft,
  submitForReview,
  torontoLocalToIso,
  versionsOf,
  type DraftVersion,
  type Task,
} from "../../../../workspace/domain";
import { useOffice } from "../../../../workspace/store";
import { useOrg, type OrgTask } from "../../../../workspace/org";
import { StatusChip, Steps } from "../../../../workspace/org-ui";
import { HQ_YOUTUBE_DEPARTMENT, officeTabLabel, type OfficeId } from "../../../../workspace/team-directory";
import { jobStatuses, officeTimestamp, type OfficeJob } from "../../../../workspace/office-management";
import { managementApi, useManagementData } from "../../../../workspace/use-office-management";
import { ContentPreview } from "../../../../workspace/preview";
import { Empty, NotFound, PageHead, Panel, RunBadge, StatusBadge, formatDue } from "../../../../workspace/ui";

export default function TaskPage() {
  const { id } = useParams<{ id: string }>();
  const { state, me, ready } = useOffice();
  const { state: org, agent, ready: orgReady } = useOrg();
  const task = state.tasks.find((t) => t.id === id);
  const queued = org.tasks.find(item => item.id === id);
  const { data, error, refresh } = useManagementData<{ items: OfficeJob[] }>("office-jobs",
    { team: "all", id }, ready && orgReady && !task && !queued);
  if (task) {
    const access = canReadTask(state, me.id, task.id);
    return access ? <TaskWorkspace key={task.id} task={task} readOnly={access === "read"} /> : <NotFound what="작업" />;
  }
  if (queued) return <QueueTaskDetails task={queued} owner={agent(queued.agentId)?.name ?? queued.agentId} />;
  const job = data?.items[0];
  if (job) return <OfficeJobDetails job={job} admin={me.role === "manager"} refresh={refresh}/>;
  if (!data && !error) return <p role="status">업무를 불러오는 중…</p>;
  return error ? <p role="alert">{error}</p> : <NotFound what="업무" />;
}

function OfficeJobDetails({ job, admin, refresh }: { job: OfficeJob; admin:boolean; refresh:()=>Promise<void> }) {
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState("");
  const canDecide=admin && job.status==="awaiting_approval" && job.bridge && job.result && job.review;
  async function decide(step:"approve"|"reject") {
    if (!canDecide || busy || step==="reject" && !window.confirm("이 결과물을 반려할까요?")) return;
    setBusy(true);
    setFeedback("");
    try {
      await managementApi("office-jobs",{team:job.team},{action:"bridge",step,id:job.id,version:job.version});
      setFeedback(step==="approve" ? "결과물을 승인했어요." : "결과물을 반려했어요.");
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : "결재를 저장하지 못했어요.");
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  return <div className="page">
    <PageHead title={job.title || job.prompt} eyebrow={officeTabLabel(job.team as OfficeId)}>
      <Link className="btn-s" href="/queue">실행 대기열로 돌아가기</Link>
    </PageHead>
    <Panel title="업무 정보">
      <dl className="queue-task-details">
        <div><dt>담당 에이전트</dt><dd>{job.agentName}</dd></div>
        <div><dt>상태</dt><dd>{jobStatuses[job.status]}</dd></div>
        {job.dueAt != null && <div><dt>마감 일시 (토론토)</dt><dd>{officeTimestamp.format(job.dueAt)}</dd></div>}
        {job.assignment && <div><dt>업무 내용</dt><dd className="prewrap">{job.assignment}</dd></div>}
        {job.result && <div><dt>결과</dt><dd className="prewrap">{job.result}</dd></div>}
        {admin && job.review && <div><dt>팀장 의견</dt><dd className="prewrap">{job.review}</dd></div>}
      </dl>
      {canDecide && <div className="row">
        <button type="button" className="btn-s primary" disabled={busy} onClick={()=>void decide("approve")}>결과 승인</button>
        <button type="button" className="btn-s" disabled={busy} onClick={()=>void decide("reject")}>결과 반려</button>
      </div>}
      {feedback && <p role="status">{feedback}</p>}
    </Panel>
  </div>;
}

function QueueTaskDetails({ task, owner }: { task: OrgTask; owner: string }) {
  const { deleteTask } = useOrg();
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const brief = task.brief;
  const youtube = task.agentId === "video";
  const fields = [
    { label: "마감", value: task.due },
    { label: "다음 실행", value: task.next },
    { label: "대기 이유", value: task.reason },
    { label: "목표", value: brief?.goal },
    { label: "원본 링크", value: brief?.source },
    { label: "결과물 형식", value: brief?.output },
    { label: "저장 위치", value: brief?.save },
  ];
  return <div className="page">
    <PageHead title={task.title}>
      <StatusChip status={task.status} />
      {task.held && <span className="muted">보류 중</span>}
      <Link className="btn-s" href="/queue">실행 대기열로 돌아가기</Link>
      {confirmDelete ? <>
        <button type="button" className="btn-s danger" onClick={() => { deleteTask(task.id); router.push("/queue"); }}>업무 삭제 확인</button>
        <button type="button" className="btn-s" onClick={() => setConfirmDelete(false)}>취소</button>
      </> : <button type="button" className="btn-s" onClick={() => setConfirmDelete(true)}>업무 삭제</button>}
    </PageHead>
    <Panel title="업무 정보">
      <dl className="queue-task-details">
        <div>
          <dt>담당</dt>
          <dd><Link href={youtube ? HQ_YOUTUBE_DEPARTMENT : `/agents/${encodeURIComponent(task.agentId)}`} scroll={!youtube}>{owner}</Link></dd>
        </div>
        {fields.filter(field => field.value).map(({ label, value }) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
    </Panel>
    {task.steps.length > 0 && <Panel title="진행 단계">
      <Steps steps={task.steps} step={task.step} blocked={task.status === "blocked"}/>
    </Panel>}
  </div>;
}

function TaskDecision({task}:{task:Task}) {
  const {state,act}=useOffice();
  const [reason,setReason]=useState("");
  const [checks,setChecks]=useState<Record<string,boolean>>({});
  const [revoking,setRevoking]=useState(false);
  if (task.status==="APPROVED" || task.status==="PLANNED") return <div className="row">
    {revoking ? <>
      <input aria-label="승인 취소 사유" value={reason} onChange={event=>setReason(event.target.value)}/>
      <button type="button" className="btn-s danger" disabled={!reason.trim()} onClick={()=>
        act((s,a,at)=>revokeApproval(s,a,task.id,reason,at),"승인을 취소했어요.")}>승인 취소 확정</button>
      <button type="button" className="btn-s" onClick={()=>setRevoking(false)}>닫기</button>
    </> : <button type="button" className="btn-s sm" onClick={()=>setRevoking(true)}>승인 취소</button>}
  </div>;
  const versionId=task.submittedVersionId;
  if (task.status!=="IN_REVIEW" || !versionId) return null;
  const blockers=approvalBlockers(state,task.id,versionId);
  function decide(decision:"APPROVED"|"CHANGES_REQUESTED",versionId:string) {
    act((s,a,at)=>reviewTask(s,a,task.id,{versionId,decision,reason,checklist:checks},at),
      decision==="APPROVED"?"승인했어요.":"수정 요청을 보냈어요.");
  }
  return <div id="task-decision" className="stack">
    {blockers.length > 0 && <ul>{blockers.map(blocker=><li key={blocker}>{blocker}</li>)}</ul>}
    <fieldset className="stack">
      <legend>게시 전 확인</legend>
      {REVIEW_CHECKLIST.map(check=><label key={check.key} className="check">
        <input type="checkbox" checked={Boolean(checks[check.key])}
          onChange={event=>setChecks({...checks,[check.key]:event.target.checked})}/>{check.label}
      </label>)}
    </fieldset>
    <label className="field">검토 의견<textarea value={reason} onChange={event=>setReason(event.target.value)}/></label>
    <div className="row">
      <button type="button" className="btn-s" disabled={!reason.trim()} onClick={()=>decide("CHANGES_REQUESTED",versionId)}>수정 요청</button>
      <button type="button" className="btn-s primary" disabled={Boolean(blockers.length) || !REVIEW_CHECKLIST.every(check=>checks[check.key])}
        onClick={()=>decide("APPROVED",versionId)}>승인</button>
    </div>
  </div>;
}

function TaskWorkspace({ task, readOnly }: { task: Task; readOnly: boolean }) {
  const { state, me, act } = useOffice();
  const camp = state.campaigns.find((c) => c.id === task.campaignId)!;
  const brief = currentBrief(state, camp)!;
  const versions = versionsOf(state, task.id);
  const current = draftOf(state, task.currentVersionId);
  const meta = CHANNEL_META[task.channel];
  const editable = !readOnly && isEditableStatus(task.status);
  const isMgr = me.role === "manager";

  // 편집 기준점(lockVersion)을 열 때 고정 → 다른 곳에서 저장되면 409 충돌
  const [baseLock, setBaseLock] = useState(task.lockVersion);
  const [content, setContent] = useState<Record<string, string>>(() => ({ ...(current?.content ?? {}) }));
  const [assetIds, setAssetIds] = useState<string[]>(current?.assetIds ?? []);
  const [format, setFormat] = useState(task.format);
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [view, setView] = useState<"edit" | "preview">(editable ? "edit" : "preview");
  const [openVersion, setOpenVersion] = useState<string | null>(null);
  const [planAt, setPlanAt] = useState(() => isoToTorontoLocal(new Date(Date.now() + 2 * 86400000).toISOString()).slice(0, 11) + "10:00");

  // 내가 편집 중이 아닐 때 서버(저장소) 최신값을 반영
  useEffect(() => {
    if (!dirty) {
      // 편집 중이 아닐 때만 최신 저장본으로 동기화 (편집 중이면 409 충돌 배너로 안내)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setContent({ ...(current?.content ?? {}) });
      setAssetIds(current?.assetIds ?? []);
      setFormat(task.format);
      setBaseLock(task.lockVersion);
    }
  }, [task.lockVersion, current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const outdated = dirty && baseLock !== task.lockVersion;
  const campaignAssets = state.assets.filter((a) => a.campaignIds.includes(camp.id) || assetIds.includes(a.id));
  const reviews = state.reviews.filter((r) => r.taskId === task.id).slice().reverse();
  const lastChange = reviews.find((r) => r.decision === "CHANGES_REQUESTED" || r.decision === "REVOKED");
  const runs = state.runs.filter((r) => r.targetId === task.id);
  const candidates = state.candidates.filter((c) => c.targetId === task.id && c.kind === "channel_draft" && !c.appliedAt);
  const plan = activePlan(state, task.id);
  const src = task.sourceTaskId ? state.tasks.find((t) => t.id === task.sourceTaskId) : null;
  const srcVersion = draftOf(state, task.sourceVersionId);
  const shownVersion = openVersion ? draftOf(state, openVersion) : null;
  const briefUsed = briefOf(state, current?.briefVersionId);
  const unverified = Object.values(content).some((v) => v.includes(UNVERIFIED_MARK));

  const save = () => {
    const res = act((s, a, now) => saveDraft(s, a, task.id, { expectedLock: baseLock, content, assetIds, format }, now), "새 버전을 저장했습니다.");
    if (res.ok) {
      setDirty(false);
      setConflict(false);
    } else if (res.code === 409) setConflict(true);
    return res.ok;
  };
  const submit = () => {
    if (dirty && !save()) return;
    act((s, a, now) => submitForReview(s, a, task.id, { expectedLock: s.tasks.find((t) => t.id === task.id)!.lockVersion }, now), task.status === "CHANGES_REQUESTED" ? "수정본을 제출했습니다." : "검토를 요청했습니다.");
  };

  // 상태에 맞는 주요 버튼 하나
  let primary: React.ReactNode = null;
  if (!readOnly) {
    if (task.status === "QUEUED" || task.status === "DRAFTING")
      primary = <button className="btn-s primary" onClick={submit} disabled={!current && !dirty}>검토 요청</button>;
    else if (task.status === "CHANGES_REQUESTED") primary = <button className="btn-s primary" onClick={submit}>수정본 제출</button>;
    else if (task.status === "IN_REVIEW") primary = isMgr ? <a href="#task-decision" className="btn-s primary">승인 결정</a> : <span className="badge tone-review">매니저 검토 중</span>;
    else if (task.status === "APPROVED")
      primary = isMgr ? (
        <span className="row">
          <input type="datetime-local" value={planAt} onChange={(e) => setPlanAt(e.target.value)} aria-label="게시 예정 시각 (토론토)" />
          <button className="btn-s primary" onClick={() => act((s, a, now) => planPublication(s, a, task.id, { versionId: task.approvedVersionId!, plannedAt: torontoLocalToIso(planAt) }, now), "캘린더에 추가했습니다.")}>캘린더에 추가</button>
        </span>
      ) : <span className="badge tone-ok">승인됨 · 매니저가 일정 등록</span>;
    else if (task.status === "PLANNED") primary = <Link href={"/hq?publication="+encodeURIComponent(task.id)+"#publishing-calendar"} className="btn-s primary">캘린더에서 보기</Link>;
    else primary = <Link href={"/hq?publication="+encodeURIComponent(task.id)+"#publishing-calendar"} className="btn-s">게시 기록 보기</Link>;
  }

  return (
    <div className="page">
      <PageHead
        eyebrow={`${meta.label} · ${ROLE_META[task.assigneeRole].label}`}
        title={<>{task.title ?? camp.name} <span className="muted" style={{ fontSize: 16 }}>· {task.format}</span></>}
      >
        <StatusBadge status={task.status} />
        {primary}
      </PageHead>

      {readOnly && <div className="banner info">연결된 원본 롱폼입니다. 쇼츠 담당은 읽기만 할 수 있습니다.</div>}
      {task.status === "CHANGES_REQUESTED" && lastChange && (
        <div className="banner warn">수정 요청: {lastChange.reason} <span className="faint">— {formatDateTime(lastChange.decidedAt)}</span></div>
      )}
      {task.flags.map((f) => <div key={f} className="banner warn">{f}</div>)}
      {(conflict || outdated) && (
        <div className="banner bad">
          다른 곳에서 이 작업이 먼저 저장되었습니다 (409). 최신 v{current?.number ?? 0}를 확인한 뒤 내 변경으로 다시 저장할 수 있습니다.
          <button className="btn-s sm" onClick={() => setOpenVersion(task.currentVersionId)}>최신 버전 보기</button>
          <button className="btn-s sm" onClick={() => { setBaseLock(task.lockVersion); setConflict(false); }}>내 변경 유지하고 기준 갱신</button>
          <button className="btn-s sm ghost" onClick={() => { setDirty(false); setConflict(false); }}>내 변경 버리기</button>
        </div>
      )}
      {src && (
        <div className="banner info">
          원본: <Link href={`/tasks/${src.id}`}><b>롱폼 승인 v{srcVersion?.number ?? "?"}</b></Link> 기준 파생 작업
          {!src.approvedVersionId && " — 원본이 현재 승인 상태가 아닙니다."}
        </div>
      )}

      <div className="split">
        <div className="stack">
          <Panel
            title={view === "edit" && editable ? "편집기" : "미리보기"}
            action={
              <div className="chips">
                {editable && <button className={view === "edit" ? "on" : ""} onClick={() => setView("edit")}>편집</button>}
                <button className={view === "preview" ? "on" : ""} onClick={() => setView("preview")}>미리보기</button>
              </div>
            }
          >
            {view === "edit" && editable ? (
              <div className="stack">
                <label className="field">
                  <span>형식</span>
                  <select value={format} onChange={(e) => { setFormat(e.target.value); setDirty(true); }}>
                    {[...new Set([...meta.formats, task.format])].map((f) => <option key={f}>{f}</option>)}
                  </select>
                </label>
                {meta.fields.map((f) => (
                  <label key={f.key} className="field">
                    <span>{f.label} {f.required && <i>*</i>}</span>
                    {f.multiline ? (
                      <textarea value={content[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => { setContent({ ...content, [f.key]: e.target.value }); setDirty(true); }} />
                    ) : (
                      <input value={content[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => { setContent({ ...content, [f.key]: e.target.value }); setDirty(true); }} />
                    )}
                  </label>
                ))}
                <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                  <span>첨부 자료</span>
                  {campaignAssets.length === 0 ? (
                    <span className="faint small">캠페인에 연결된 자료가 없습니다. <Link href="/assets">자료실</Link>에서 연결하세요.</span>
                  ) : (
                    campaignAssets.map((a) => (
                      <label key={a.id} className="check">
                        <input type="checkbox" checked={assetIds.includes(a.id)} onChange={(e) => { setAssetIds(e.target.checked ? [...assetIds, a.id] : assetIds.filter((x) => x !== a.id)); setDirty(true); }} />
                        <span>
                          {a.title}{" "}
                          <span className={`badge ${a.rights === "confirmed" ? "tone-ok" : "tone-warn"}`}>{a.rights === "confirmed" ? "권리 확인" : "권리 미확인"}</span>
                          {!a.reachable && <span className="badge tone-bad">원본 접근 불가</span>}
                        </span>
                      </label>
                    ))
                  )}
                </fieldset>
                {unverified && <div className="banner warn small">본문에 [확인 필요] 표시가 있습니다. 확인된 값으로 바꾸기 전에는 승인되지 않습니다.</div>}
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  {dirty && <span className="faint small">저장하지 않은 변경</span>}
                  <button className="btn-s" onClick={save} disabled={!dirty}>저장 (새 버전)</button>
                </div>
              </div>
            ) : current ? (
              <ContentPreview v={current} compareTo={versions[1]} />
            ) : (
              <Empty icon="📝" title="아직 저장된 버전이 없습니다">{editable ? "편집기에서 작성하거나 AI 초안을 요청하세요." : ""}</Empty>
            )}
          </Panel>

          {shownVersion && (
            <Panel title={`v${shownVersion.number} (읽기 전용)`} action={<button className="btn-s sm ghost" onClick={() => setOpenVersion(null)}>닫기</button>}>
              <p className="small muted" style={{ marginTop: 0 }}>
                {formatDateTime(shownVersion.createdAt)} · {shownVersion.author.kind === "human" ? state.members.find((m) => m.id === (shownVersion.author as { id: string }).id)?.name : `AI 초안 (적용: ${state.members.find((m) => m.id === (shownVersion.author as { appliedBy: string }).appliedBy)?.name})`} · 근거 브리프 v{briefOf(state, shownVersion.briefVersionId)?.version}
              </p>
              <ContentPreview v={shownVersion} />
            </Panel>
          )}

          <Panel title="검토 의견">
            {isMgr && !readOnly && <TaskDecision key={task.submittedVersionId ?? task.approvedVersionId ?? task.id} task={task}/>}
            {reviews.length === 0 ? (
              <Empty icon="💬" title="아직 검토 의견이 없습니다" />
            ) : (
              <div className="stack">
                {reviews.map((r) => (
                  <div key={r.id} className={`comment ${r.decision === "APPROVED" ? "approved" : r.decision === "REVOKED" ? "revoked" : "changes"}`}>
                    <b>{r.decision === "APPROVED" ? "승인" : r.decision === "REVOKED" ? "승인 취소·재검토" : "수정 요청"}</b> · v{draftOf(state, r.versionId)?.number}
                    {r.reason && <div>{r.reason}</div>}
                    <small>{state.members.find((m) => m.id === r.reviewerId)?.name ?? "시스템"} · {formatDateTime(r.decidedAt)}</small>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="작업 정보">
            <dl className="kv">
              <dt>담당</dt><dd>{state.members.find((m) => m.id === task.assigneeId)?.name ?? "미배정"}</dd>
              <dt>마감 (내부)</dt><dd>{formatDateTime(task.dueAt)} · {formatDue(task.dueAt)}</dd>
              <dt>게시 예정</dt><dd>{plan ? (plan.publishedAt ? `게시됨 ${formatDateTime(plan.publishedAt)}` : formatDateTime(plan.plannedAt)) : "—"}</dd>
              <dt>현재 버전</dt><dd>v{current?.number ?? 0}{briefUsed && briefUsed.id !== brief.id ? ` (브리프 v${briefUsed.version} 기준)` : ""}</dd>
              <dt>승인 버전</dt><dd>{task.approvedVersionId ? `v${draftOf(state, task.approvedVersionId)?.number}` : "—"}</dd>
            </dl>
          </Panel>

          {!readOnly && (
            <Panel title="AI 초안">
              <div className="row">
                <button
                  className="btn-s sm"
                  disabled={!editable}
                  onClick={() => act((s, a, now) => requestAgentRun(s, a, { purpose: "channel_draft", targetId: task.id, idempotencyKey: `draft:${task.id}:${task.lockVersion}` }, now), "AI 초안 생성을 요청했습니다.")}
                >
                  초안 생성 요청
                </button>
                {!editable && <span className="faint small">검토·승인 단계에서는 요청할 수 없습니다</span>}
              </div>
              {runs.slice(0, 3).map((r) => (
                <div key={r.id} className="small" style={{ marginTop: 8 }}>
                  <div className="row between">
                    <RunBadge status={r.status} />
                    <span className="faint">시도 {r.attempts} · {formatDateTime(r.createdAt)}</span>
                    {(r.status === "QUEUED" || r.status === "RUNNING") && <button className="btn-s sm ghost" onClick={() => act((s, a, now) => cancelRun(s, a, r.id, now))}>취소</button>}
                  </div>
                  {r.error && <div className="faint">{r.error}</div>}
                  {r.attemptLog.length > 1 && (
                    <details><summary className="faint">시도 이력 {r.attemptLog.length}</summary>
                      <ul className="feed">{r.attemptLog.map((l, i) => <li key={i}><time>{formatDateTime(l.at)}</time><span>{l.worker} · {l.outcome}</span></li>)}</ul>
                    </details>
                  )}
                </div>
              ))}
              {candidates.map((c) => (
                <div key={c.id} className="comment" style={{ marginTop: 10 }}>
                  <div className="row between">
                    <b>초안 후보</b>
                    {c.stale && <span className="badge tone-warn">{c.staleReason}</span>}
                  </div>
                  <details>
                    <summary className="small muted">내용 보기</summary>
                    <ContentPreview v={{ ...(current ?? ({} as DraftVersion)), channel: task.channel, content: c.content } as DraftVersion} />
                  </details>
                  <div className="row" style={{ marginTop: 6 }}>
                    <button
                      className="btn-s sm"
                      disabled={!editable || dirty}
                      title={dirty ? "저장하지 않은 변경이 있습니다" : ""}
                      onClick={() => act((s, a, now) => applyCandidate(s, a, c.id, task.lockVersion, now), "AI 후보를 새 버전으로 적용했습니다.")}
                    >
                      새 버전으로 적용
                    </button>
                    {dirty && <span className="faint small">내 편집을 먼저 저장하세요</span>}
                  </div>
                </div>
              ))}
            </Panel>
          )}

          <Panel title="브리프·근거 자료">
            <p className="small" style={{ marginTop: 0 }}><b>목표</b> {brief.goal || "—"}<br /><b>CTA</b> {brief.cta || "—"}</p>
            <div className="facts">
              {brief.facts.filter((f) => f.public).map((f) => (
                <div key={f.key} className={`fact ${f.status !== "verified" ? "unverified" : ""}`}>
                  <b>{f.label}</b>
                  <span>{f.value || <span className="faint">누락</span>}</span>
                  <span className={`badge ${f.status === "verified" ? "tone-ok" : "tone-warn"}`}>{f.status === "verified" ? "확인" : "확인 필요"}</span>
                  <small>{f.source || "출처 없음"}{f.checkedAt ? ` · ${formatDate(f.checkedAt)}` : ""}</small>
                </div>
              ))}
            </div>
            <p className="small" style={{ marginBottom: 0 }}><Link href={`/campaigns/${camp.id}`}>캠페인 브리프 전체 보기 →</Link></p>
          </Panel>

          {src && srcVersion && (
            <Panel title={`원본 롱폼 v${srcVersion.number}`}>
              <details><summary className="small muted">챕터·스크립트 보기</summary><ContentPreview v={srcVersion} /></details>
            </Panel>
          )}

          <Panel title={`버전 이력 ${versions.length}`}>
            {versions.length === 0 ? <span className="faint small">없음</span> : (
              <div className="versions">
                {versions.map((v) => (
                  <button key={v.id} className={openVersion === v.id ? "on" : ""} onClick={() => setOpenVersion(openVersion === v.id ? null : v.id)}>
                    <span>
                      v{v.number} · {v.author.kind === "agent" ? "AI 초안" : state.members.find((m) => m.id === (v.author as { id: string }).id)?.name}
                    </span>
                    <span className="faint">
                      {v.id === task.approvedVersionId ? "승인본 · " : v.id === task.submittedVersionId ? "제출본 · " : ""}
                      {formatDateTime(v.createdAt)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

