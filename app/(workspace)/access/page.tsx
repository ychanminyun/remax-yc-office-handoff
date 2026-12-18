"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useOrg, VIS_LABEL, type Access, type Visibility } from "../../../workspace/org";
import { Crumbs } from "../../../workspace/org-ui";
import { PageHead, Panel } from "../../../workspace/ui";

const VIS_HELP: Record<Visibility, string> = {
  public: "링크가 있으면 누구나 · 읽기만",
  admin: "대표 · 관리자만 (새 에이전트 기본값)",
  password: "대표 · 관리자 + 비밀번호를 받은 사람",
};

function Editor({ agentId, initial }: { agentId: string; initial: Access }) {
  const { setAccess, agent } = useOrg();
  const [d, setD] = useState<Access>(initial);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const a = agent(agentId);

  const save = () => {
    let next = d;
    if (d.visibility === "password") {
      if (pw || pw2 || !d.hasPassword) {
        if (!pw) return setErr("비밀번호를 입력하세요.");
        if (pw !== pw2) return setErr("두 비밀번호가 달라요.");
        // 데모: 비밀번호 원문은 어디에도 저장하지 않고 '설정됨'만 기록해요.
        next = { ...d, hasPassword: true };
      }
    }
    setAccess(agentId, next);
    setPw("");
    setPw2("");
    setErr(null);
    setSaved(true);
  };

  return (
    <div className="stack">
      <Panel title={`${a?.name ?? agentId} · 누가 볼 수 있나요`}>
        <div className="stack">
          {(["public", "admin", "password"] as Visibility[]).map((v) => (
            <label key={v} className={`opt ${d.visibility === v ? "on" : ""}`}>
              <input type="radio" name="vis" checked={d.visibility === v} onChange={() => { setD({ ...d, visibility: v }); setSaved(false); }} />
              <span>
                <b>{VIS_LABEL[v]}</b>
                <small>{VIS_HELP[v]}</small>
              </span>
            </label>
          ))}
          <p className="note" style={{ margin: 0 }}>사무실 화면에 들어오는 권한이에요. 에이전트가 Notion · Drive에 쓰는 권한은 <Link href="/connections?tab=perms">연결 및 권한</Link>에서 따로 정해요.</p>
        </div>
      </Panel>

      {d.visibility === "password" && (
        <Panel title="비밀번호 · 방문자 권한">
          <div className="stack">
            <span className="muted" style={{ fontSize: 13 }}>{d.hasPassword ? "비밀번호가 설정되어 있어요. 바꿀 때만 새로 입력하세요." : "아직 비밀번호가 없어요."}</span>
            <div className="form-grid">
              <label className="field">
                <span>새 비밀번호</span>
                <input type="password" autoComplete="new-password" value={pw} onChange={(e) => { setPw(e.target.value); setErr(null); setSaved(false); }} />
              </label>
              <label className="field">
                <span>한 번 더 입력</span>
                <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => { setPw2(e.target.value); setErr(null); setSaved(false); }} />
              </label>
            </div>
            <div className="between">
              <span>읽기 <small className="muted">업무 · 결과물 · 일정 보기</small></span>
              <button className={`tg ${d.guestRead ? "on" : ""}`} aria-pressed={d.guestRead} onClick={() => { setD({ ...d, guestRead: !d.guestRead, guestWrite: d.guestRead ? false : d.guestWrite }); setSaved(false); }}>{d.guestRead ? "ON" : "OFF"}</button>
            </div>
            <div className="between">
              <span>쓰기 <small className="muted">메모 · 자료 링크 · 수정 요청</small></span>
              <button className={`tg ${d.guestWrite ? "on" : ""}`} aria-pressed={d.guestWrite} disabled={!d.guestRead} onClick={() => { setD({ ...d, guestWrite: !d.guestWrite }); setSaved(false); }}>{d.guestWrite ? "ON" : "OFF"}</button>
            </div>
            <label className="field" style={{ maxWidth: 220 }}>
              <span>접근 만료일 (선택)</span>
              <input type="date" value={d.expires} onChange={(e) => { setD({ ...d, expires: e.target.value }); setSaved(false); }} />
            </label>
            <p className="note" style={{ margin: 0 }}>방문자는 승인 · 권한 변경 · 이름 변경 · 외부 발송을 할 수 없어요. 비밀번호를 바꾸면 들어와 있던 방문자는 모두 로그아웃돼요.</p>
          </div>
        </Panel>
      )}

      {err && <p className="err-text" role="alert">{err}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
        {saved && <span className="muted" style={{ fontSize: 13 }}>저장했어요.</span>}
        <button className="btn-s primary" onClick={save}>저장</button>
      </div>
    </div>
  );
}

function AccessPage() {
  const params = useSearchParams();
  const { state: org } = useOrg();
  const sel = org.agents.find((a) => a.id === params.get("agent")) ?? org.agents[0];
  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: "접근 설정", href: "/access" }, { label: sel.name }]} />
      <PageHead title="접근 설정" />
      <div className="split" style={{ display: "grid", gridTemplateColumns: "minmax(200px, 260px) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <nav className="list-pick" aria-label="에이전트">
          {org.agents.map((a) => (
            <Link key={a.id} href={`/access?agent=${a.id}`} className={a.id === sel.id ? "on" : ""} aria-current={a.id === sel.id ? "page" : undefined}>
              <b>{a.name}</b>
              <small>{VIS_LABEL[org.access[a.id]?.visibility ?? "admin"]}</small>
            </Link>
          ))}
        </nav>
        <Editor key={sel.id} agentId={sel.id} initial={org.access[sel.id]} />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AccessPage />
    </Suspense>
  );
}
