"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

type Account = { linked: boolean; email?: string; floor?: string };
const endpoint = "/api/auth/chatgpt-link";

export function ChatAccount({floor = "hq"}: {floor?: string}) {
  const serial = useRef(0);
  const confirming = useSearchParams().get("connectChatGPT") === "1";
  const [account, setAccount] = useState<Account>();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (confirming && account) panel.current?.scrollIntoView({block:"nearest",inline:"nearest"});
  }, [confirming, account]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;

    async function load() {
      const current = ++serial.current;
      try {
        const r = await fetch(endpoint + (confirming ? "?confirm=1" : ""), {cache:"no-store"});
        if (r.status === 401) { if (active && current === serial.current) location.replace("/login"); return; }
        if (!r.ok) throw Error();
        const data: Account = await r.json();
        if (data.floor && data.floor !== floor) throw Error();
        if (active && current === serial.current) { setAccount(data); setError(""); }
      } catch {
        if (active && current === serial.current) { setAccount(undefined); setError("계정을 확인하지 못했습니다."); }
      }
    }
    void load();
    window.addEventListener("pageshow",load);
    window.addEventListener("focus",load);
    return () => { active=false; window.removeEventListener("pageshow",load); window.removeEventListener("focus",load); };
  }, [confirming, floor]);

  async function change() {
    if (!account?.email || busy) return;
    if (account.linked && !window.confirm("이 사무실과 내 ChatGPT 계정의 연결을 해제할까요?")) return;
    ++serial.current;
    setBusy(true);
    try {
      const r = await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:account.linked ? "unlink" : "link",floor:account.floor,email:account.email})});
      if (!r.ok) throw Error();
      const next: Account = await r.json();
      if (next.floor && next.floor !== floor) throw Error();
      ++serial.current;
      setAccount(next);
      setError("");
      if (confirming) location.replace(location.pathname);
    } catch { ++serial.current; setAccount(undefined); setError("계정을 다시 확인한 뒤 시도해 주세요."); }
    finally { setBusy(false); }
  }

  const path = usePathname() || "/";
  return <section ref={panel} className="ws-chat-account" aria-label="내 ChatGPT 계정">
    <strong>{account?.linked ? "ChatGPT 연결됨" : "내 ChatGPT 계정"}</strong>
    {confirming && !account?.email && account && <span>ChatGPT 인증을 완료해 주세요.</span>}
    {account?.email && <bdi>{account.email}</bdi>}
    {error && <><span role="alert">{error}</span><button type="button" onClick={()=>location.reload()}>다시 확인</button></>}
    {!account && !error && <span>연결 확인 중…</span>}
    {account && (account.email ?
      <button type="button" disabled={busy} onClick={change}>{account.linked ? "연결 해제" : "이 계정 연결"}</button> :
      <a target="_top" href={"/signin-with-chatgpt?return_to="+encodeURIComponent(path+"?connectChatGPT=1")}>ChatGPT 계정 연결</a>)}
    {confirming && !account?.linked && <a href={path}>취소</a>}
  </section>;
}
