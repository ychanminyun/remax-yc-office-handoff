"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useAuthMe } from "../app/login/auth-client";
import { FLOOR_DISPLAY_NAME_LIMIT, isContentTeam, parseFloorDisplayName } from "../app/street/district";
import { refreshDirectory, teamApi, useOfficeDisplayName, type OfficeId } from "./team-directory";

export function EditableOfficeName({ team, pill = false }: { team: OfficeId; pill?: boolean }) {
  const name = useOfficeDisplayName(team);
  const contentTeam = isContentTeam(team);
  const session = useAuthMe(contentTeam);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const user = session?.user;
  const canEdit = contentTeam && (user?.role === "admin" || (user?.teamId ?? user?.role) === team
    || session?.demo === "admin" || session?.demo === team);
  const next = parseFloorDisplayName(draft);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || saving || !next || next === name) return;
    setSaving(true);
    setError("");
    try {
      await teamApi("office-display-name", { id: team, name: next });
      await refreshDirectory();
      dialog.current?.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "사무실 이름을 저장하지 못했어요.");
    } finally {
      setSaving(false);
    }
  }

  return <>
    <span className={pill ? `team-chip ${team} office-display-name` : "office-display-name"}>
      <strong>{name}</strong>
      {canEdit && <button className="office-name-pencil" type="button" aria-label="사무실 이름 수정" title="사무실 이름 수정"
        aria-haspopup="dialog" onClick={() => {
          setDraft(name);
          setError("");
          dialog.current?.showModal();
        }}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m15 5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Zm9 0h7"/>
        </svg>
      </button>}
    </span>
    {canEdit && <dialog ref={dialog} className="fp-room-editor office-name-dialog" aria-labelledby={titleId}
      onCancel={event => { if (saving) event.preventDefault(); }}>
      <form className="fp-sheet" onSubmit={save}>
        <header className="fp-sheet-head"><b id={titleId}>사무실 이름 수정</b></header>
        <label className="field">
          <span>사무실 이름</span>
          <input autoFocus value={draft} maxLength={FLOOR_DISPLAY_NAME_LIMIT} disabled={saving} required
            onChange={event => setDraft(event.target.value)}/>
        </label>
        {error && <p role="alert" className="err-text">{error}</p>}
        <footer className="fp-sheet-foot">
          <button type="button" className="btn-s" disabled={saving} onClick={() => dialog.current?.close()}>취소</button>
          <button type="submit" className="btn-s primary" disabled={saving || !next || next === name}>
            {saving ? "저장 중…" : "저장"}
          </button>
        </footer>
      </form>
    </dialog>}
  </>;
}
