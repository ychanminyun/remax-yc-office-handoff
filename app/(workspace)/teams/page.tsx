"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useDistrict } from "../../street/use-building-layout";
import { TeamCreation } from "../../../workspace/team-creation";
import { TeamWidgets } from "../../../workspace/team-widgets";
import {ExecutionPolicyPanel} from "../../../workspace/execution-policy-panel";
import { inDemo } from "../../../demo-view";
import { useHumanUsers } from "../../../workspace/human-users";
import { PageHead } from "../../../workspace/ui";
import { officeTabLabel, refreshDirectory, SERVICES, teamApi, useDirectory, type DirectoryTeam, type Permission } from "../../../workspace/team-directory";

type LoginKey = { id: string; team: string; label: string };
const demoKeys: LoginKey[] = [
  { id: "demo-hq", team: "hq", label: "관리자 예시" },
  { id: "demo-yt", team: "yt", label: "이지현 사무실 사용자 예시" },
];
type Office = Omit<DirectoryTeam, "id"> & { id: DirectoryTeam["id"] | "hq" };

function Shield() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M12 22c5-3 8-6.5 8-11V5l-8-3-8 3v6c0 4.5 3 8 8 11Z"/>
  </svg>;
}

function Eye({ open }: { open: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>
    {open && <path d="m3 3 18 18"/>}
  </svg>;
}

function TeamLogin({ team, keys, update, demo }: {
  team: Office; keys: LoginKey[]; update: (change?: (current: LoginKey[]) => LoginKey[]) => Promise<void>; demo: boolean;
}) {
  const [target, setTarget] = useState<LoginKey>();
  const [label, setLabel] = useState("");
  const [password, setPassword] = useState("");
  const [created, setCreated] = useState<{ label: string; password: string }>();
  const [visible, setVisible] = useState(false);
  const [draftVisible, setDraftVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!created) return;
    const timer = window.setTimeout(() => { setCreated(undefined); setVisible(false); }, 120_000);
    return () => window.clearTimeout(timer);
  }, [created]);

  function edit(key?: LoginKey) {
    setTarget(key);
    setDraftVisible(Boolean(key));
    setLabel(key?.label ?? "");
    setPassword("");
    setVisible(false);
    setCreated(undefined);
    setError("");
    setStatus("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = label.trim();
    if (target && !window.confirm(target.label + "의 비밀번호를 재설정하고 다른 세션을 종료할까요?")) return;
    setBusy(true);
    setStatus("");
    setError("");
    try {
      let savedLabel;
      if (demo) {
        const id = target?.id ?? crypto.randomUUID();
        savedLabel = name || target?.label || "팀 로그인 · " + id.slice(0, 8);
        const next = { id, team: team.id, label: savedLabel };
        await update(current => [...current.filter(key => key.id !== next.id), next]);
      } else {
        const saved = await teamApi<{ label: string }>(target ? "reset-key" : "key",
          { id: team.id, label: name, password, ...(target ? { key: target.id } : {}) });
        savedLabel = saved.label;
      }
      setCreated({ label: savedLabel, password });
      setVisible(Boolean(target && draftVisible));
      setDraftVisible(false);
      setStatus(target ? "비밀번호를 재설정했어요." : "팀 로그인을 추가했어요.");
      setTarget(undefined);
      setLabel("");
      setPassword("");
      if (!demo) await update();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "저장할 수 없어요."); }
    finally { setBusy(false); }
  }
  async function revoke(key: LoginKey) {
    if (busy || !window.confirm(key.label + "의 로그인과 사용 중인 세션을 해제할까요?")) return;
    setBusy(true);
    setError("");
    try {
      if (demo) await update(current => current.filter(item => item.id !== key.id));
      else { await teamApi("revoke", { id: team.id, key: key.id }); await update(); }
      if (target?.id === key.id || created?.label === key.label) edit();
      setStatus("로그인을 해제했어요.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "로그인을 해제할 수 없어요."); }
    finally { setBusy(false); }
  }

  return <div className="team-widget-stack">
    <form className="team-settings-form" onSubmit={submit}>
      <label>관리용 이름 (선택)<input value={label} onChange={event => setLabel(event.target.value)} maxLength={60}
        placeholder="비워두면 자동으로 지정" autoComplete="off"/></label>
      <label>새 비밀번호<input value={password} onChange={event => setPassword(event.target.value)}
        type={target && draftVisible ? "text" : "password"} required autoComplete="new-password"
        autoCapitalize="none" spellCheck={false}/></label>
      {target && <button type="button" className="btn-s" aria-label={draftVisible ? "새 비밀번호 숨기기" : "새 비밀번호 표시"}
        onClick={() => setDraftVisible(!draftVisible)}><Eye open={draftVisible}/></button>}
      <button type="button" className="btn-s" disabled={busy} onClick={() => setPassword(crypto.randomUUID())}>비밀번호 생성</button>
      <button className="btn-s primary" disabled={busy}>{target ? "새 비밀번호 저장" : "로그인 추가"}</button>
      {target && <button type="button" className="btn-s" onClick={() => edit()}>취소</button>}
    </form>
    {created && <div className="team-key-preview">
      <label>{created.label} · 새 비밀번호
        <input aria-label="방금 저장한 비밀번호" type={visible ? "text" : "password"} readOnly value={created.password} autoComplete="off"/>
      </label>
      <button type="button" className="btn-s" aria-label={visible ? "비밀번호 숨기기" : "비밀번호 표시"} onClick={() => setVisible(!visible)}><Eye open={visible}/></button>
      <button type="button" className="btn-s" onClick={async () => {
        try { await navigator.clipboard.writeText(created.password); setStatus("비밀번호를 복사했어요."); }
        catch { setVisible(true); setError("자동 복사 권한을 확인하거나 표시된 비밀번호를 직접 복사하세요."); }
      }}>복사</button>
      <button type="button" className="btn-s" onClick={() => { setCreated(undefined); setVisible(false); }}>닫기</button>
      <small>이 화면에서 2분 동안 확인할 수 있어요.</small>
    </div>}
    <ul className="team-credentials">{keys.map(key => <li key={key.id}>
      <strong>{key.label}</strong><span className="team-key-mask" aria-label="비밀번호 설정됨">********</span>
      <button type="button" className="btn-s" disabled={busy} onClick={() => edit(key)}>재설정</button>
      <button type="button" className="btn-s danger" disabled={busy} onClick={() => void revoke(key)}>로그인 해제</button>
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
    {demo && <small className="muted">데모에서 변경한 로그인은 실제 계정에 적용되지 않아요.</small>}
  </div>;
}

function TeamPermissions({ team }: { team: Office }) {
  const [perms, setPerms] = useState(team.permissions);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  return <div className="team-widget-stack">
    {team.id !== "hq" && <form className="team-settings-form" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      try {
        if (!inDemo()) { await teamApi("permissions", { id: team.id, permissions: perms }); await refreshDirectory(); }
        setStatus("팀 연동 권한을 저장했어요.");
      } catch (error) { setStatus(error instanceof Error ? error.message : "저장할 수 없어요."); }
      finally { setBusy(false); }
    }}>
      {Object.entries(SERVICES).map(([id, name]) => <label key={id}>{name}
        <select aria-label={name} value={perms[id as keyof typeof SERVICES] ?? "none"}
          onChange={event => setPerms({ ...perms, [id]: event.target.value as Permission })}>
          <option value="none">허용 안 함</option><option value="read">읽기</option><option value="write">읽기·쓰기</option>
        </select>
      </label>)}
      <button className="btn-s primary" disabled={busy}>권한 저장</button>
    </form>}
    {status && <p role="status">{status}</p>}
    <Link className="btn-s" href={"/connections?team=" + encodeURIComponent(team.id)}>연결센터 열기</Link>
  </div>;
}

export default function TeamsPage() {
  const teams = useDirectory();
  const { users, error, demo } = useHumanUsers(true);
  const [keys, setKeys] = useState<LoginKey[]>();
  const [keyError, setKeyError] = useState("");
  function setId(team:string) {
    const url = new URL(window.location.href);
    url.searchParams.set("team",team);
    url.hash = "";
    window.history.pushState(window.history.state,"",url);
  }
  const buildings = useDistrict(), query = useSearchParams();
  const id = query.get("team") ?? "yt";
  const hq: Office = { id: "hq", name: officeTabLabel("hq"), template: "yt", config: {}, permissions: {} };
  const offices = [hq, ...teams];
  const selected = offices.find(team => team.id === id);
  useEffect(() => {
    if (!selected || location.hash !== "#team-widget-permissions") return;
    const frame = requestAnimationFrame(() => document.getElementById("team-widget-permissions")?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [selected?.id]);
  const currentBuilding = buildings.find(building => building.floors.some(floor => floor.id === query.get("fromTeam")));

  async function updateKeys(change?: (current: LoginKey[]) => LoginKey[]) {
    if (change) { setKeys(current => change(current ?? [])); return; }
    setKeys(await teamApi<LoginKey[]>("keys"));
    setKeyError("");
  }
  useEffect(() => {
    if (inDemo()) { setKeys(demoKeys); return; }
    let active = true;
    teamApi<LoginKey[]>("keys").then(rows => { if (active) setKeys(rows); })
      .catch(() => { if (active) setKeyError("로그인 목록을 불러올 수 없어요."); });
    return () => { active = false; };
  }, []);
  function loginSummary(team: string) {
    const names = users?.filter(user => user.team === team && user.active).map(user => user.name);
    return <span className="team-login-summary">{demo ? "데모 접속" : "현재 접속"} · {error ? "확인할 수 없음"
      : !names ? "확인 중" : names.length ? names.join(", ") : "접속 중인 사용자 없음"}</span>;
  }
  return <main className="page"><PageHead title="팀 추가"/>
    <TeamWidgets widgets={{
      create: <TeamCreation buildings={buildings} initialBuilding={query.get("building") ?? currentBuilding?.id ?? "exchange"} onCreated={setId}/>,
      offices: <div className="team-widget-stack">
        <div className="team-card-list">{offices.map(team => {
          const building = buildings.find(item => item.floors.some(floor => floor.id === team.id));
          const configured = keys?.some(key => key.team === team.id);
          return <article key={team.id} className="team-office-card" data-selected={team.id === id}>
            {building && <small>{building.name} · {building.floors.findIndex(floor => floor.id === team.id) + 1}층</small>}
            <div className="team-office-card-title">
              <strong>{officeTabLabel(team.id)}</strong>
              <button type="button" className="btn-s team-shield" data-configured={configured} aria-pressed={team.id === id}
                aria-label={officeTabLabel(team.id) + " 로그인 및 연동 권한"}
                onClick={() => {
                  setId(team.id);
                  requestAnimationFrame(() => {
                    const login = document.querySelector("#team-widget-login");
                    login?.scrollIntoView({ block: "nearest" });
                    login?.querySelector("input")?.focus({ preventScroll: true });
                  });
                }}><Shield/> 로그인 및 연동 권한</button>
            </div>
            <small className="team-key-status" data-configured={configured}>{configured === undefined ? (keyError ? "비밀번호 상태 확인 불가" : "확인 중") : configured ? "비밀번호 설정됨" : "비밀번호 미설정"}</small>
            {loginSummary(team.id)}
          </article>;
        })}</div>
        {selected && <Link className="btn-s" href={"/hq?officeTeam=" + encodeURIComponent(selected.id)}>{officeTabLabel(selected.id)} 열기</Link>}
      </div>,
      login: keyError ? <div className="row"><p role="alert">{keyError}</p><button type="button" className="btn-s" onClick={() => void updateKeys().catch(() => {})}>다시 불러오기</button></div>
        : !keys ? <p role="status">로그인 목록을 불러오는 중…</p>
        : selected && <TeamLogin key={selected.id} team={selected} keys={keys.filter(item => item.team === selected.id)} update={updateKeys} demo={demo}/>,
      permissions: selected && <div className="stack" key={selected.id}>
        <ExecutionPolicyPanel team={selected.id} scope="team"/>
        <TeamPermissions team={selected}/>
      </div>,
    }}/>
  </main>;
}
