"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuthMe } from "../../login/auth-client";
import { trashLabels, trashPageSize, type TrashItem, type TrashKind, type TrashList } from "../../../workspace/office-trash";
import { listTrash, localWorkRestore, openTrash, removeLocalWork, trashChanged } from "../../../workspace/office-trash-client";
import { restoreLocalApproval } from "../../../workspace/approval-card-storage";
import { restorePublication, restoreScheduledTask } from "../../../workspace/domain";
import { officeTimestamp } from "../../../workspace/office-management";
import { useOrg } from "../../../workspace/org";
import { useOffice } from "../../../workspace/store";
import { officeTabLabel, type OfficeId } from "../../../workspace/team-directory";
import { PageHead, Panel } from "../../../workspace/ui";
import { restoreDemoCalendarWork } from "../../../workspace/use-office-management";
import "./trash.css";

export default function TrashPage({ teamView = false }: { teamView?: boolean }) {
  const session = useAuthMe();
  if (!session) return <div className="page" role="status">휴지통을 여는 중…</div>;
  const admin = session.user?.role === "admin" || session.demo === "admin";
  if (!session.user && !admin) return null;
  return <TrashBin team={teamView && !admin ? session.user?.teamId : undefined}/>;
}

function TrashBin({ team }: { team?: string }) {
  const { ready: calendarReady, act } = useOffice();
  const { ready: queueReady, restoreQueuedTask, restoreNote } = useOrg();
  const [kind, setKind] = useState<TrashKind | "all">("all");
  const [page, setPage] = useState(0);
  const [list, setList] = useState<TrashList>();
  const [opened, setOpened] = useState<TrashItem>();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = useCallback(async () => {
    try {
      const next = await listTrash(kind,page * trashPageSize,team);
      if (page > 0 && !next.items.length) setPage(page - 1);
      setList(next);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "휴지통을 불러오지 못했어요."); }
  }, [kind, page, team]);

  useEffect(() => {
    void refresh();
    const update = () => { void refresh(); };
    window.addEventListener("focus", update);
    window.addEventListener(trashChanged, update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener(trashChanged, update);
    };
  }, [refresh]);

  async function inspect(id: string) {
    setConfirm("");
    setError("");
    if (opened?.id === id) { setOpened(undefined); return; }
    try { setOpened(await openTrash<TrashItem>({ id }, undefined, team)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "항목을 열지 못했어요."); }
  }

  async function changeItem(id: string, action: "purge" | "restore") {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const local = action === "restore" ? localWorkRestore(id,team) : undefined;
      if (local) {
        if (local.source === "campaign") {
          const result = act((state, actor, at) => restoreScheduledTask(state, actor, local.id, local.version, local.status, at));
          if (!result.ok) throw Error(result.message);
        } else if (local.source === "queue") {
          restoreQueuedTask(local.task);
        } else if (local.source === "note") {
          restoreNote(local.note);
        } else if (local.source === "approval-card") {
          restoreLocalApproval(local.id, local.canceledAt);
        } else if (local.source === "publication") {
          const result = act((state, actor, at) => restorePublication(state, actor, local.task, local.version, local.plan, at));
          if (!result.ok) throw Error(result.message);
        } else if (local.source === "office") {
          restoreDemoCalendarWork(local);
        }
        removeLocalWork(id);
      } else {
        await openTrash({}, { action, id },team);
      }
      for (const resource of ["office-jobs", "office-calendar", "office-tools", "approval-requests", "office-layout", "attendance"]) {
        window.dispatchEvent(new Event("yc-office-updated:" + resource));
      }
      setOpened(undefined);
      setConfirm("");
      setNotice(action === "restore" ? "항목을 복구했어요." : "항목을 영구 삭제했어요.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : action === "restore" ? "업무를 되돌리지 못했어요." : "항목을 삭제하지 못했어요.");
    }
    finally { setBusy(false); }
  }

  function filter(value: TrashKind | "all") {
    if (value === kind) return;
    setKind(value);
    setPage(0);
    setList(undefined);
    setOpened(undefined);
    setConfirm("");
    setError("");
    setNotice("");
  }

  return <div className="page">
    <PageHead title="휴지통"/>
    <Panel title="삭제된 항목">
      <div className="stack">
        <p className="muted trash-policy">삭제하거나 취소한 날부터 3개월 뒤 자동으로 영구 삭제돼요.</p>
        <div className="row trash-filters" role="group" aria-label="항목 종류">
          <button type="button" className="btn-s" aria-pressed={kind === "all"} onClick={() => filter("all")}>전체</button>
          {(Object.keys(trashLabels) as TrashKind[]).map(key => <button type="button" key={key} className="btn-s"
            aria-pressed={kind === key} onClick={() => filter(key)}>{trashLabels[key]}</button>)}
        </div>
        {notice && <p role="status">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {!list && !error && <p role="status">항목을 불러오는 중…</p>}
        {list?.items.length === 0 && <p className="muted">이 조건에 맞는 삭제 항목이 없어요.</p>}
        {list?.items.map(item => <article className="trash-item" key={item.id}>
          <div className="trash-item-header">
            <div>
              <span className="badge">{trashLabels[item.kind]}</span>
              <h3>{item.title}</h3>
              <p className="muted">{item.team ? officeTabLabel(item.team as OfficeId) : "공용 모음함"} · 삭제{" "}
                <time dateTime={new Date(item.deletedAt).toISOString()}>{officeTimestamp.format(item.deletedAt)}</time>
                {" · "}영구 삭제 예정 {officeTimestamp.format(item.purgeAt)}</p>
            </div>
            <div className="row">
              <button type="button" className="btn-s sm" aria-expanded={opened?.id === item.id}
                onClick={() => void inspect(item.id)}>{opened?.id === item.id ? "내용 닫기" : "내용 보기"}</button>
              <button type="button" className="btn-s sm" disabled={busy || !item.canRestore || (Boolean(localWorkRestore(item.id, team)) && (!calendarReady || !queueReady))}
                title={item.canRestore ? undefined : "이 항목에는 복구할 원본이 저장되어 있지 않아요."}
                onClick={() => void changeItem(item.id, "restore")}>복구</button>
              <button type="button" className="btn-s sm" disabled={busy} onClick={() => setConfirm(item.id)}>영구 삭제</button>
            </div>
          </div>
          {opened?.id === item.id && <pre className="trash-detail">{opened.detail || "저장된 세부 내용이 없어요."}</pre>}
          {confirm === item.id && <div className="row trash-confirm">
            <span>영구 삭제한 항목은 복구할 수 없어요.</span>
            <button type="button" className="btn-s danger" disabled={busy} onClick={() => void changeItem(item.id, "purge")}>영구 삭제 확인</button>
            <button type="button" className="btn-s" disabled={busy} onClick={() => setConfirm("")}>취소</button>
          </div>}
        </article>)}
        {(page > 0 || list?.more) && <div className="row">
          <button type="button" className="btn-s" disabled={!page} onClick={() => setPage(page - 1)}>이전</button>
          <button type="button" className="btn-s" disabled={!list?.more} onClick={() => setPage(page + 1)}>다음</button>
        </div>}
      </div>
    </Panel>
  </div>;
}
