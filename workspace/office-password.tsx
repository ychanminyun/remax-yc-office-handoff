"use client";

import { useEffect, useState, type FormEvent } from "react";
import { inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";
import { teamApi, useOfficeDisplayName, type OfficeId } from "./team-directory";
import { PasswordField } from "./password-field";
import { Panel } from "./ui";

type Login = { id: string; team: string; label: string };

export function OfficePassword({ team }: { team: OfficeId }) {
  const name = useOfficeDisplayName(team);
  const [demo, setDemo] = useState(false);
  const [logins, setLogins] = useState<Login[]>();
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const target = logins?.find(entry => entry.id === selected);

  useEffect(() => {
    if (sharePreview || inDemo()) { setDemo(true); return; }
    let active = true;
    teamApi<Login[]>("keys").then(rows => {
      if (!active) return;
      const entries = rows.filter(entry => entry.team === team);
      setLogins(entries);
      setSelected(entries.length === 1 ? entries[0].id : "");
    }).catch(() => {
      if (active) setError("로그인 설정을 불러오지 못했습니다. 관리자 로그인 상태를 확인하세요.");
    });
    return () => { active = false; };
  }, [team, retry]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || demo || !logins || (logins.length && !target)) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = String(fields.get("password") ?? "");
    if (!password.trim()) return setError("새 비밀번호를 입력하세요.");
    if (password !== fields.get("confirm")) return setError("두 비밀번호가 일치하지 않습니다.");
    setBusy(true);
    setError("");
    try {
      const saved = await teamApi<Pick<Login,"id"|"label">>(target ? "reset-key" : "key",
        target ? { id: team, key: target.id, password } : { id: team, label: name.slice(0,60), password });
      form.reset();
      if (!target) setLogins([{ ...saved, team }]);
      setSelected(saved.id);
      setEditing(false);
      setNotice(name + " 비밀번호를 저장했습니다. 지금부터 새 비밀번호로 로그인할 수 있습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다. 다시 시도하세요.");
    } finally { setBusy(false); }
  }

  return <Panel title={name + " 로그인 비밀번호"} action={<span className="muted">
    {demo ? "데모" : logins ? logins.length ? "설정됨" : "미설정" : error ? "확인 불가" : "확인 중"}
  </span>}>
    <div className="stack">
      {demo && <p>데모에서는 비밀번호를 저장할 수 없습니다. 데모 종료 후 관리자로 로그인하세요.</p>}
      {logins && <>
        <p className="muted">{team === "hq" ? "관리자 사무실 로그인에만 사용합니다. ChatGPT 계정 비밀번호는 그대로 유지됩니다." : "선택한 사무실의 팀 로그인에 사용합니다."}</p>
        {logins.length > 1 && <label>변경할 로그인
          <select value={selected} disabled={busy} onChange={e => {
            setSelected(e.target.value); setEditing(false); setError(""); setNotice("");
          }}>
            <option value="">로그인을 선택하세요</option>
            {logins.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>}
        {editing ? <form className="stack" onSubmit={save} onChange={() => setError("")}>
          {target && <p>저장하면 이 비밀번호로 접속한 다른 세션이 종료되고 연결된 ChatGPT 계정은 다시 연결해야 합니다.</p>}
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,16rem),1fr))",gap:16}}>
            <PasswordField label="새 비밀번호" name="password" disabled={busy}/>
            <PasswordField label="새 비밀번호 확인" name="confirm" disabled={busy}/>
          </div>
          <div className="pxw-row">
            <button className="btn-s primary" type="submit" disabled={busy}>{busy ? "저장 중…" : "비밀번호 저장"}</button>
            <button className="btn-s" type="button" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>취소</button>
          </div>
        </form> : <div><button type="button" className="btn-s primary" disabled={!!logins.length && !target}
          onClick={() => { setNotice(""); setEditing(true); }}>{logins.length ? "비밀번호 변경" : "비밀번호 설정"}</button></div>}
      </>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {error && !logins && <button type="button" className="btn-s" onClick={() => { setError(""); setRetry(retry + 1); }}>다시 시도</button>}
    </div>
  </Panel>;
}
