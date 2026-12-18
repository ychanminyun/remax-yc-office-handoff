"use client";

import { OfficeEntryPanel } from "../../../workspace/office-entry-panel";
import { useEffect, useState } from "react";
import { LANG_META, ROLE_META, updateAgentProfile, type MockMode, type Role } from "../../../workspace/domain";
import { useOffice } from "../../../workspace/store";
import { appearanceOptions } from "../../appearance-options";
import { useOfficeTheme } from "../../office-theme";
import { PageHead, Panel } from "../../../workspace/ui";

const MOCK: { k: MockMode; l: string }[] = [
  { k: "normal", l: "정상 (1.4초)" },
  { k: "slow", l: "느린 워커 (첫 시도 9초 → 리스 만료·회수)" },
  { k: "fail_once", l: "1회 일시 실패 후 재시도 성공" },
  { k: "always_fail", l: "항상 실패 (3회 후 FAILED)" },
];

export default function SettingsPage() {
  const { state, me, reset, setMockMode } = useOffice();
  const {pref:themePref,setPref:setThemePref,available,saving,error} = useOfficeTheme();
  const isMgr = me.role === "manager";
  useEffect(() => {
    if (location.hash !== "#office-entry") return;
    const frame = requestAnimationFrame(() => document.getElementById("office-entry")?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, []);
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="page">
      <PageHead title="설정" />
      {!isMgr && <div className="banner warn">워크스페이스 설정 변경은 매니저 권한이 필요합니다. 내 화면 모드는 변경할 수 있습니다.</div>}

      <Panel title="화면 모드" action={<span className="faint small">내 화면에만 적용</span>}>
        <div className="settings-theme-grid" role="radiogroup" aria-label="화면 모드">
          {appearanceOptions.map((t) => (
            <button key={t.k} role="radio" disabled={!available || saving} aria-checked={themePref === t.k} className={`theme-card ${themePref === t.k ? "on" : ""}`} onClick={() => setThemePref(t.k)}>
              <span className={`swatch ${t.k}`}><i /><i /></span>
              <b>{t.l}</b>
              <small>{t.hint}</small>
            </button>
          ))}
        </div>
        {error && <p role="status" className="muted">{error}</p>}
      </Panel>

      <div className="grid-2">
        <Panel title="워크스페이스">
          <dl className="kv">
            <dt>이름</dt><dd>{state.workspace.name}</dd>
            <dt>UI 언어</dt><dd>한국어</dd>
            <dt>기본 게시 언어</dt><dd>{LANG_META[state.workspace.defaultLang]}</dd>
            <dt>시간대</dt><dd>{state.workspace.timezone} (저장은 UTC)</dd>
            <dt>연동</dt><dd className="faint">SNS·MLS·CRM 미설정 — 게시는 수동 기록</dd>
          </dl>
        </Panel>

        <div id="office-entry" style={{minWidth:0}}><OfficeEntryPanel /></div>
      </div>

      <Panel title="역할별 에이전트 설정">
        <div className="grid-2">
          {state.agentProfiles.map((p) => <AgentCard key={p.id} role={p.role} />)}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="모의 모드 (Mock 어댑터)">
          <p className="small muted" style={{ marginTop: 0 }}>실제 모델 연결 전, 결정적인 Mock 어댑터로 성공·실패·재시도·느린 워커를 재현합니다.</p>
          <div className="stack">
            {MOCK.map((m) => (
              <label key={m.k} className="check">
                <input type="radio" name="mock" checked={state.mockMode === m.k} onChange={() => setMockMode(m.k)} disabled={!isMgr} />
                {m.l}
              </label>
            ))}
          </div>
        </Panel>
        <Panel title="데모 데이터">
          <p className="small muted" style={{ marginTop: 0 }}>데이터는 이 브라우저(localStorage)에만 저장됩니다. 초기화하면 ‘YC 데모 콘도’ 시드로 돌아갑니다.</p>
          {confirmReset ? (
            <div className="row">
              <span className="small">모든 변경이 사라집니다. 계속할까요?</span>
              <button className="btn-s danger" onClick={() => { reset(); setConfirmReset(false); }}>초기화</button>
              <button className="btn-s ghost" onClick={() => setConfirmReset(false)}>취소</button>
            </div>
          ) : (
            <button className="btn-s" disabled={!isMgr} onClick={() => setConfirmReset(true)}>데모 데이터 초기화</button>
          )}
        </Panel>
      </div>
    </div>
  );
}

function AgentCard({ role }: { role: Role }) {
  const { state, me, act } = useOffice();
  const p = state.agentProfiles.find((x) => x.role === role)!;
  const [text, setText] = useState(p.instructions);
  const isMgr = me.role === "manager";
  return (
    <div className="panel" style={{ boxShadow: "none" }}>
      <div className="panel-body stack">
        <div className="row between">
          <b>{ROLE_META[role].label} 에이전트</b>
          <label className="check small"><input type="checkbox" disabled={!isMgr} checked={p.active} onChange={(e) => act((s, a, now) => updateAgentProfile(s, a, role, { active: e.target.checked }, now))} />활성</label>
        </div>
        <span className="small faint">지침 v{p.instructionVersion} · 출력: {ROLE_META[role].outputs}{role === "manager" ? " (제안만, 승인 불가)" : ""}</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} disabled={!isMgr} style={{ minHeight: 64 }} />
        {isMgr && text !== p.instructions && (
          <div><button className="btn-s sm" onClick={() => act((s, a, now) => updateAgentProfile(s, a, role, { instructions: text }, now), "지침을 새 버전으로 저장했습니다.")}>지침 저장</button></div>
        )}
      </div>
    </div>
  );
}
