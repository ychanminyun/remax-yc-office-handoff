"use client";

import { useEffect, useRef, useState } from "react";
import { inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";

export type HumanUser = { name: string; team: string; teamName: string; active: boolean };

const sample: HumanUser[] = [
  { name: "관리자 예시", team: "hq", teamName: "관리자 사무실", active: true },
  { name: "이지현 사무실 사용자 예시", team: "yt", teamName: "이지현 사무실", active: true },
  { name: "이경은 사무실 사용자 예시", team: "kr", teamName: "이경은 사무실", active: false },
];

export function OfficePresence() {
  useEffect(() => {
    if (sharePreview || inDemo()) return;
    const ping = () => {
      if (!document.hidden) void fetch("/api/teams/presence", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", keepalive: true,
      }).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, 30_000);
    document.addEventListener("visibilitychange", ping);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ping);
    };
  }, []);
  return null;
}

export function useHumanUsers(enabled: boolean) {
  const [users, setUsers] = useState<HumanUser[] | null>(null);
  const [error, setError] = useState(false);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    if (sharePreview || inDemo()) { setUsers(sample); setDemo(true); return; }
    let live = true;
    const load = async () => {
      try {
        const response = await fetch("/api/teams/human-users", { cache: "no-store" });
        if (!response.ok) throw Error();
        const people: HumanUser[] = await response.json();
        if (live) { setUsers(people); setError(false); }
      } catch {
        if (live) setError(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 15_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [enabled]);
  return { users, error, demo };
}

export function HumanUserMenu() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (menu.current && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);
  const { users, error, demo } = useHumanUsers(open);
  return <details ref={menu} className="human-menu" onToggle={event => setOpen(event.currentTarget.open)}
    onKeyDown={event => {
      if (event.key !== "Escape") return;
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
    <summary className="btn-s" aria-label="인간 사용자">인간 사용자 <span aria-hidden="true">▾</span></summary>
    {open && <div className="human-menu-panel">
      <p className="muted">{demo ? "데모 사용자 예시" : "최근 2분 동안 접속이 확인된 사용자를 표시해요."}</p>
      {error ? <p role="alert">사용자 목록을 불러오지 못했어요.</p> : !users ? <p role="status">사용자 불러오는 중…</p>
        : [true, false].map(active => {
          const people = users.filter(user => user.active === active);
          return <section key={String(active)}>
            <h2>{active ? "현재 접속 중" : "비활성"}</h2>
            {people.length ? <ul>{people.map((user, index) =>
              <li key={user.team + ":" + user.name + ":" + index}><b>{user.name}</b><span>{user.teamName}</span></li>
            )}</ul> : <p className="muted">사용자 없음</p>}
          </section>;
        })}
    </div>}
  </details>;
}
