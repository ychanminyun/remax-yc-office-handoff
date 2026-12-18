"use client";

import { PasswordField } from "../../workspace/password-field";
import { useEffect, useState, type FormEvent } from "react";
import { loginDestination, type FloorId } from "../street/district";


type OwnerState = { setup: boolean; available: boolean };

export function TeamLogin({ team, next }: {team:FloorId;next:string}) {
  const [owner, setOwner] = useState<OwnerState | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const destination = loginDestination(team,next);
  useEffect(() => {
    if (team !== "hq") return;
    let active = true;
    fetch("/api/company/owner", {cache:"no-store"}).then(response => response.json()).then(result => {
      if (active) setOwner(result);
    }).catch(() => { if (active) setOwner({setup:false,available:false}); });
    return () => { active = false; };
  }, [team]);

  const label = team === "hq" ? "관리자 로그인" : "팀 로그인";

  async function login(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    const form = event.currentTarget;
    const password = new FormData(form).get("password");
    const request = (route:string,body:unknown) => fetch("/api/company/" + route,{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
    }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw Error(result.error ?? "로그인할 수 없어요.");
    });
    try {
      if (owner?.setup) await request("owner",{label:"사이트 관리자",password});
      await request("login",{id:team,password});
      form.reset();
      location.assign(destination);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "로그인할 수 없어요.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="team-login" onSubmit={login}>
    <PasswordField key={team} name="password" label={owner?.setup ? "새 비밀번호" : "비밀번호"}
      autoComplete={owner?.setup ? "new-password" : "current-password"} disabled={busy}/>
    <div className="yc-login-actions">
      <button className="yc-btn" disabled={busy || team === "hq" && !owner}>{label}</button>
    </div>
    {message && <p className="yc-note err" role="status">{message}</p>}
    <p className="yc-small">사무실 비밀번호로 로그인한 뒤 내 ChatGPT 계정을 연결할 수 있습니다.</p>
  </form>;
}
