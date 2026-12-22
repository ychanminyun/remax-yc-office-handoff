"use client";
import {useResultInbox} from "./approval-results";
import type { BridgeJob } from "./bridge-jobs";
import { inDemo, officeLocal, officeStorageKey } from "../demo-view";


// 대표실 · 결재함 (팀 화면) — 결재함 페이지와 팀 사무실 보드(대표실을 골랐을 때) 두 곳에서 같이 써요.
// - 위: 상태 버튼(결재 대기 · 수정 중 · 게시 대기 · 승인 완료 · 보관함 · 취소 완료 · 전체보기)
// - 아래: 담당(방) 칩. 대표실의 팀장 카드를 누르면 그 방이 골라져요.
// - 팀 계정은 관리자 승인함에 요청을 보낼 수 있어요.
// 승인 완료는 로그인한 팀과 서버로 공유하고, 결재함의 다른 상태와 보관 설정은 브라우저에 저장해요.

import { archiveLocalItem } from "./office-trash-client";
import { useAuthMe } from "../app/login/auth-client";
import { APPROVAL_DATA, approvalCardIds, canonicalApprovalCardId, teamForPendingApprovalCard, type ApprovalItem as Item, type St } from "./approval-card-data";
import { approvalCardStoragePrefix as PREFIX, decodeApprovalStorage as decode, readApprovalStorage as read, readLocalApproval as entry, type LocalApprovalEntry as Entry } from "./approval-card-storage";
import { saveCardApproval, useSyncedCardApprovals } from "./use-synced-card-approvals";
import { sharePreview } from "../share-preview";
import { ApprovalRequestList, ForwardApprovalButton } from "./approval-request-ui";
import { defaultRetention, expireApproval } from "./approval-lifecycle.mjs";
import type { OfficeApprovalSummary } from "./office-approval-summary";
import { useId, useEffect, useState, useSyncExternalStore } from "react";
import type { TeamId } from "./org";
import type { Room } from "./team-floor";

const STATUS: { k: St | "all"; l: string }[] = [
  { k: "pending", l: "결재 대기" },
  { k: "revising", l: "수정 중" },
  { k: "toPublish", l: "게시 대기" },
  { k: "approved", l: "승인 완료" },
  { k: "archived", l: "보관함" },
  { k: "canceled", l: "취소 완료" },
  { k: "all", l: "전체보기" },
  { k: "trash", l: "쓰레기통" },
];
const ST_LABEL = Object.fromEntries(STATUS.map((s) => [s.k, s.l])) as Record<St, string>;
const resultStatus: Partial<Record<BridgeJob["status"], St>> = {
  awaiting_approval: "pending", needs_input: "pending", human_approved: "approved", canceled: "canceled",
};

type Rule = { amount: number; unit: string };
type Policy = { move: Rule; purge: Rule };
const policy = (team: TeamId): Policy => decode(read("retention:"+team), decode(read("retention"), defaultRetention));
function write(id: string, value: Entry | Policy) {
  officeLocal.setItem(PREFIX+id,JSON.stringify(value));
  window.dispatchEvent(new Event("yc-approval-change"));
}
function sweep() {
  const rules={yt:policy("yt"),kr:policy("kr")}, now=Date.now();
  for(const id of approvalCardIds) {
    const old=entry(id), next=expireApproval(old,id.startsWith("y")?rules.yt:rules.kr,now);
    if(next!==old) write(id,next);
  }
}
function subscribe(listener: () => void) {
  const onStorage=(e:StorageEvent)=>{if(!e.key || e.key.startsWith(officeStorageKey(PREFIX))) listener();};
  window.addEventListener("storage",onStorage);
  window.addEventListener("yc-approval-change",listener);
  return ()=>{window.removeEventListener("storage",onStorage);window.removeEventListener("yc-approval-change",listener);};
}
const snapshot = () => JSON.stringify([...approvalCardIds.map(read),...["hq","yt","kr"].map(t=>read("retention:"+t))]);
export type { ApprovalItem } from "./approval-card-data";

export function useApprovalItems(team: TeamId): Item[] {
  return useApprovalCardInbox(team).items;
}

function useApprovalCardInbox(team: TeamId) {
  const state=useSyncExternalStore(subscribe,snapshot,()=>"");
  useEffect(()=>{
    sweep();
    const timer=window.setInterval(sweep,30000);
    window.addEventListener("focus",sweep);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",sweep);};
  },[]);
  const sync = useSyncedCardApprovals(team);
  const localOnly = inDemo() || sharePreview;
  if (team !== "hq" && team !== "yt" && team !== "kr") return { items: [], sync, localOnly };
  const items = APPROVAL_DATA[team].flatMap(item => {
    const id = canonicalApprovalCardId(item.id);
    if (sync.ids.has(id)) return [{ ...item, status: "approved" as const }];
    const delta: Entry = state ? entry(item.id) : {};
    if (team === "hq" && item.status === "pending" && !item.humanDecision
      && (delta.teamCompleted || (delta.status !== "approved" && delta.status !== "toPublish"))) return [];
    if (sync.teamIds.has(id) || delta.teamCompleted) return [{ ...item, status: "approved" as const, teamCompleted: true }];
    if (item.status === "pending" && !item.humanDecision && !delta.status) {
      return localOnly ? [{ ...item, status: "approved" as const, teamCompleted: true }] : [];
    }
    if (delta.status === "deleted") return [];
    if (!localOnly && team !== "hq" && item.status === "pending" && delta.status === "approved") return [item];
    return [{ ...item, status: delta.status ?? item.status }];
  });
  return { items, sync, localOnly };
}
function RetentionSettings({team}:{team:TeamId}) {
  const [draft,setDraft]=useState<Policy>(()=>policy(team));
  const [saved,setSaved]=useState(false);
  return <form className="ap-retention" onSubmit={e=>{e.preventDefault();for (const target of team==="hq"?["yt","kr","hq"]:[team]) write("retention:"+target,draft);sweep();setSaved(true);}}>
    <small>{team==="hq"?"두 팀의 결재함에 적용합니다.":"이 팀 결재함에 적용합니다."} 사무실을 열면 지난 기한도 반영해요.</small>
    {(["move","purge"] as const).map(k=><label key={k}>{k==="move"?"취소 후 쓰레기통으로 이동":"쓰레기통 이동 후 영구 삭제"}
      <input aria-label={k==="move"?"자동 이동 기간":"자동 삭제 기간"} type="number" min="1" max="365" required value={draft[k].amount || ""} onChange={e=>{setSaved(false);setDraft({...draft,[k]:{...draft[k],amount:Number(e.target.value)}});}} />
      <select aria-label={k==="move"?"자동 이동 단위":"자동 삭제 단위"} value={draft[k].unit} onChange={e=>{setSaved(false);setDraft({...draft,[k]:{...draft[k],unit:e.target.value}});}}>
        <option value="day">일</option><option value="week">주</option><option value="month">개월</option>
      </select></label>)}
    <small>이미 기한이 지난 항목은 저장 시 정리되며, 영구 삭제 후에는 복구할 수 없어요.</small>
    <button className="btn-s" type="submit">보관 기간 적용</button>{saved && <span role="status">저장했어요.</span>}
  </form>;
}

export function ApprovalBox({ summary, team, rooms: allRooms, room: roomProp, onRoom, startRoom = "all", showRequests = true }: { team: TeamId; rooms: Room[]; room?: string; onRoom?: (id: string) => void; startRoom?: string; showRequests?: boolean; summary?: OfficeApprovalSummary }) {
  const cardPrefix = useId();
  const rooms = allRooms.filter((r) => r.kind === "desks");
  const { items, sync, localOnly } = useApprovalCardInbox(team);
  const isRequestTeam = team === "yt" || team === "kr";
  const session = useAuthMe(team === "hq" || isRequestTeam);
  const requestTeam = isRequestTeam && session?.user?.role !== "admin"
    && (session?.user?.teamId ?? session?.user?.role) === team ? team : null;
  const canApprove = team === "hq" && (session?.user?.role === "admin" || session?.demo === "admin");
  const [saving, setSaving] = useState<string | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<{ text: string; error?: true } | null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [confirm,setConfirm]=useState<string[]>([]);
  const [settings,setSettings]=useState(false);
  const inbox=useResultInbox(team, requestTeam);
  const [st, setSt] = useState<St | "all">("pending");
  const [roomState, setRoomState] = useState<string>(startRoom);
  const room = roomProp ?? roomState;
  const setRoom = onRoom ?? setRoomState;
  const [selectionRoom, setSelectionRoom] = useState(room);
  if (selectionRoom !== room) {
    setSelectionRoom(room);
    setSelected([]);
    setConfirm([]);
  }

  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? id;
  const inRoom = (i: Item) => room === "all" || i.room === room;
  const matches = (i:Item,k:St|"all") => k==="all" ? i.status!=="trash" : i.status===k;
  const resultRooms = new Map(rooms.flatMap(r => r.agents.map(agent => [agent.id, r.id] as const)));
  const inResultRoom = (job: BridgeJob, target: string) => target === "all" || resultRooms.get(job.agent) === target;
  const resultMatches = (job: BridgeJob, status: St | "all") => status === "all" || resultStatus[job.status] === status;
  const shown=items.filter(i=>matches(i,st)&&inRoom(i));
  const shownResults = inbox.items.filter(job => resultMatches(job,st) && inResultRoom(job,room))
    .sort((a,b) => (b.closedAt ?? b.assignedAt) - (a.closedAt ?? a.assignedAt));
  const count=(k:St|"all")=>items.filter(i=>matches(i,k)&&inRoom(i)).length
    + inbox.items.filter(job => resultMatches(job,k) && inResultRoom(job,room)).length;
  const cleanup=st==="trash" || st==="canceled";
  const picked=shown.filter(i=>selected.includes(i.id)).map(i=>i.id);
  const reset=()=>{setSelected([]);setConfirm([]);};
  const set=(id:string,patch:Partial<Item>)=>write(canonicalApprovalCardId(id),{...entry(id),...patch,...(patch.status?{since:Date.now()}:{})});
  async function approve(item: Item) {
    if (!canApprove || item.status !== "pending" || saving || (!localOnly && !sync.ready)) return;
    setSaving(item.id);
    setApprovalNotice(null);
    try {
      if (localOnly) {
        set(item.id, { status: "approved" });
        setApprovalNotice({ text: "승인했어요. 승인 완료에서 확인할 수 있어요." });
      } else {
        await saveCardApproval(canonicalApprovalCardId(item.id));
        setApprovalNotice({ text: "승인했어요. 팀 결재함에 반영했어요." });
      }
    } catch (error) {
      setApprovalNotice({ text: error instanceof Error ? error.message : "승인 상태를 저장하지 못했어요.", error: true });
    } finally { setSaving(null); }
  }
  function change(ids:string[], dest:"trash"|"canceled"|"deleted") {
    for(const id of ids) {
      const old=entry(id);
      if (!shown.some(i=>i.id===id) || (old.status!=="trash" && old.status!=="canceled")) continue;
      if(dest==="deleted") write(canonicalApprovalCardId(id),{status:"deleted"});
      else set(id,{status:dest});
    }
    reset();
  }

  return (
    <div className="ap-wrap">
      {showRequests && canApprove && room === "all" && <ApprovalRequestList
        requests={summary?.requests}
        cards={summary?.pending ?? items.filter(item => item.status === "pending")}
        onCard={id => {
          reset();
          setSt("pending");
          requestAnimationFrame(() => {
            const card = document.getElementById(cardPrefix + id);
            card?.focus({preventScroll:true});
            card?.scrollIntoView({block:"center"});
          });
        }}/>}

      <div className="ap-status" role="tablist" aria-label="결재 상태">
        {STATUS.map((s) => (
          <button key={s.k} role="tab" aria-selected={st === s.k} className={st === s.k ? "on" : ""} onClick={() => { reset();setSt(s.k); }}>
            {s.l}
            <span>{count(s.k)}</span>
          </button>
        ))}
      </div>
      <div className="ap-rooms" role="group" aria-label="담당 방">
        <button type="button" className={room === "all" ? "on" : ""}
          aria-pressed={room === "all"} onClick={() => {reset();setRoom("all");}}>
          전체 담당
        </button>
        {rooms.map((r) => (
          <button type="button" key={r.id} className={room === r.id ? "on" : ""}
            aria-pressed={room === r.id} onClick={() => {reset();setRoom(r.id);}}>
            <i style={{ background: r.floor }} />
            {r.name}
            <span>{items.filter((i) => i.room === r.id && i.status === "pending").length
              + inbox.items.filter(job => resultMatches(job,"pending") && inResultRoom(job,r.id)).length}</span>
          </button>
        ))}
      </div>

      {cleanup && <div className="ap-clean">
        <button className="btn-s" aria-expanded={settings} onClick={()=>setSettings(!settings)}>자동 정리 설정</button>
        {settings && <RetentionSettings key={team} team={team} />}
        {!!shown.length && <div className="ap-actions">
          <label><input type="checkbox" checked={picked.length===shown.length} onChange={()=>{setConfirm([]);setSelected(picked.length===shown.length?[]:shown.map(i=>i.id));}}/> 전체 선택</label>
          <span>{picked.length}개 선택</span>
          {st==="canceled" && <button className="btn-s" disabled={!picked.length} onClick={()=>change(picked,"trash")}>선택 항목 쓰레기통으로</button>}
          {st==="trash" && <button className="btn-s" disabled={!picked.length} onClick={()=>change(picked,"canceled")}>선택 항목 복구</button>}
          <button className="btn-s" disabled={!picked.length} onClick={()=>setConfirm(picked)}>선택 항목 영구 삭제</button>
        </div>}
      </div>}
      {confirm.length>0 && <div className="ap-warn" role="alertdialog" aria-label="영구 삭제 확인">
        {confirm.length}개를 영구 삭제할까요? 삭제하면 복구할 수 없어요.
        <div className="ap-actions"><button className="btn-s" onClick={()=>setConfirm([])}>돌아가기</button>
        <button className="btn-s" onClick={()=>change(confirm,"deleted")}>영구 삭제 확인</button></div>
      </div>}
      {!localOnly && sync.error && <div className="row">
        <p role="alert">{sync.error}</p>
        <button type="button" className="btn-s" onClick={sync.refresh}>다시 불러오기</button>
      </div>}
      {approvalNotice && <p role={approvalNotice.error ? "alert" : "status"}>{approvalNotice.text}</p>}
      {inbox.error && <p role="alert">{inbox.error}</p>}
      {shown.length === 0 && shownResults.length === 0 ? (
        <p className="muted">이 조건에 맞는 항목이 없어요.</p>
      ) : (
        <div className="ap-grid">
          {shownResults.map(inbox.card)}
          {shown.map((i) => {
            const cardId = canonicalApprovalCardId(i.id);
            const cardTeam = i.humanDecision ? teamForPendingApprovalCard(cardId) : undefined;
            return <article key={i.id} id={cardPrefix+i.id} tabIndex={-1} className="ap-card">
              <div className="between">
                <span className="ap-tag">{i.tag}</span>
                <span style={{ display: "flex", gap: 6 }}>
                  <span className="badge">{roomName(i.room)}</span>
                  <span className={`badge ${i.status === "pending" ? "tone-warn" : ""}`}>{i.teamCompleted ? "팀장 승인 완료" : i.status === "pending" && !i.humanDecision ? "팀장 검토" : ST_LABEL[i.status]}</span>
                </span>
              </div>
              <h2>{i.title}</h2>
              {(i.status==="canceled" || i.status==="trash") && <div className="ap-actions">
                {cleanup && <label><input type="checkbox" aria-label={i.title+" 선택"} checked={picked.includes(i.id)} onChange={()=>{setConfirm([]);setSelected(picked.includes(i.id)?picked.filter(id=>id!==i.id):[...picked,i.id]);}}/> 선택</label>}
                <button className="btn-s" onClick={()=>change([i.id],i.status==="trash"?"canceled":"trash")}>{i.status==="trash"?"취소 완료로 복구":"쓰레기통으로 이동"}</button>
                <button className="btn-s" onClick={()=>setConfirm([i.id])}>바로 영구 삭제</button>
              </div>}
              <span className="muted">{i.sub}</span>
              <div className="ap-box">
                <b>{i.who}</b>
                <span>{i.body}</span>
                {i.rec && <div className="ap-rec">{i.rec}</div>}
                {i.opts.length > 0 && (
                  <>
                    <span className="ap-h">비교한 안</span>
                    {i.opts.map((o) => (
                      <div key={o.k} className="ap-opt">
                        <span className="ap-k">{o.k}</span>
                        <span style={{ flex: 1 }}>{o.t}</span>
                        {o.pick ? <span className="badge tone-ok">팀장 추천</span> : <span className="muted" style={{ fontSize: 12 }}>차선안</span>}
                      </div>
                    ))}
                  </>
                )}
                {(i.pros || i.cons) && (
                  <div className="ap-pc">
                    <span>
                      <span className="ap-h">장점</span>
                      {i.pros}
                    </span>
                    <span>
                      <span className="ap-h">단점</span>
                      {i.cons}
                    </span>
                  </div>
                )}
                {i.fixed.length > 0 && (
                  <>
                    <span className="ap-h">전달 전 수정한 내용</span>
                    <ul>
                      {i.fixed.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              {i.humanDecision && <div className="ap-box"><b>사람이 결정해야 할 내용</b><span>{i.humanDecision}</span></div>}
              {i.warn && <div className="ap-warn">{i.warn}</div>}
              {i.memo && <div className="ap-memo">메모: {i.memo}</div>}
              {i.status === "pending" && (
                <div className="ap-actions">
                  {canApprove && <button type="button" className="btn-s primary" disabled={(!localOnly && !sync.ready) || saving !== null} onClick={() => void approve(i)}>
                    {saving === i.id ? "승인 중…" : "승인"}
                  </button>}
                  <button className="btn-s" disabled={saving === i.id} onClick={() => set(i.id, { status: "revising" })}>
                    수정 요청
                  </button>
                  <button className="btn-s" disabled={saving === i.id} onClick={() => set(i.id, { status: "archived" })}>
                    보류
                  </button>
                  <button className="btn-s ghost" disabled={saving === i.id} onClick={() => {
                    const canceledAt = Date.now();
                    archiveLocalItem({ kind: "task", team, title: i.title, detail: ["제안 취소", i.body].join("\n") },
                      { source: "approval-card", id: i.id, canceledAt });
                    write(canonicalApprovalCardId(i.id), { ...entry(i.id), status: "canceled", since: canceledAt });
                  }}>
                    제안 취소
                  </button>
                  {requestTeam && requestTeam === cardTeam && <ForwardApprovalButton team={requestTeam} source={{kind:"card", id:cardId}}/>}
                </div>
              )}
            </article>;
          })}
        </div>
      )}
    </div>
  );
}
