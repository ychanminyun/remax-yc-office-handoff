"use client";
import {needsSearch} from "./agent-access";
import {AccessPanel} from "./access-panel";
import {directOrder} from "./direct-office";

import { AttendanceDialog, type AttendanceSubject } from "./attendance-dialog";
import { useManagementData } from "./use-office-management";
import type { OfficeConnection } from "./office-management";
import { ConnectionManager } from "./connection-manager";
import { JobHistory } from "./job-history";
import { OfficeStaffOverview, StaffStatus } from "./office-staff-overview";
import { isFloorId } from "../app/street/district";
import { PageHead, Panel } from "./ui";
import Link from "next/link";
import "./office-staff.css";
import { demoRole, inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";
import { codexPluginId, desktopInstructions, desktopTaskUrl, type AgentContext } from "./agent-context";
import { connectionServices, requestStatusLabel } from "./connection-requests";
import { useConnectionRequests } from "./use-connection-requests";
import { officeInfo,officeId,officeTabLabel,teamApi,useDirectory } from "./team-directory";
import { FRAME, looksFor, sheetUrl } from "./office-art";
import { planAgentTask, skillsOf, type RegisteredPlugin } from "./agent-capabilities";
import { TaskToolLinks, type ToolMatches } from "./task-tool-links";

// 팀 사무실 페이지 — 직원 관리 · 부서 관리 · 캘린더 · 결과물
// - 직원 관리: 채용(출입구로 걸어 들어와 자리로) · 프로필·설정 · 쉬게(라운지로) · 퇴사(출입구로 걸어 나가는 동안 취소 가능)
// - 부서 관리: 작업 단계(같은 번호 = 동시에 일함) · 최종 검수(늘 맨 뒤) · 설정 · 부서 신설
// - 아트: 키트 아트 디렉션 팔레트 (네이비 벽 · 오크 · 크림 · 민트)

import { useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTeam } from "./team";
import { useApprovalItems, type ApprovalItem } from "./approvals";
import { firstFree } from "./block-grid";
import { timeAgo, useOrg, type TeamId } from "./org";
import { CEO_AI, CEO_LEVELS, useCeoSettings, type CeoLevel } from "./ceo-settings";
import { useEffect } from "react";
import { DESK_LABEL, FLOOR_COLORS, loungeRoom, restLocation, type DeskStatus, type FloorAgent, type Room } from "./team-floor";
import { roomLooks, RoomEditor, useTeamOffice, type TeamOffice } from "./team-office";
import { AI_CHOICES, AI_PLUGINS, aiLabel, resolveAi } from "./ai-plugins";

export type OfficeBoardView = "office" | "dashboard" | "lounge";
export type OfficeWindowKind = "staff" | "depts" | "calendar" | "results" | "ceo" | "lounge" | "connect" | "profile";
export const OFFICE_TITLES: Record<OfficeWindowKind, string> = { staff:"직원 관리", depts:"부서 관리", calendar:"캘린더", results:"결과물", ceo:"대표와의 대화", lounge:"AI 라운지", connect:"연결센터", profile:"직원 프로필" };

type StaffView = "list" | "departments";

export function officePageHref(team:TeamId, admin:boolean, kind:OfficeWindowKind, options:{agent?:string;from?:string;dashboard?:boolean;fromStaff?:boolean;fromDept?:boolean;staffView?:StaffView}={}) {
  if (kind === "lounge") return boardHref(team, admin, options.from ?? null, "lounge");
  const query=new URLSearchParams({as:team});
  if(options.agent) query.set("agent",options.agent);
  if(options.from) query.set("from",options.from);
  if(options.dashboard) query.set("view","dashboard");
  if(options.staffView === "list" && (kind === "staff" || options.fromStaff)) query.set("staffView","list");
  if(options.fromDept) query.set("source","depts");
  else if(options.fromStaff) query.set("source","staff");
  return (admin?"/office/pages/":"/team/office/")+kind+"?"+query;
}

function boardHref(team:TeamId, admin:boolean, from:string|null, view:OfficeBoardView, talk?:string) {
  const path=admin?(from==="live"?"/live":from==="agent"&&team==="kr"?"/agents/"+officeInfo(team).agentId:"/hq"):"/team";
  const q=new URLSearchParams();
  q.set(admin?"officeTeam":"as",team);
  if(view !== "office")q.set("view",view);
  if(talk)q.set("talk",talk);
  return path+"?"+q;
}

const subscribeHydration = () => () => {};
export function OfficePage({admin=false}:{admin?:boolean}) {
  const path=usePathname() || "";
  const params=useSearchParams();
  const requested=params.get("as");
  const {team:loggedTeam}=useTeam();
  const directory=useDirectory();
  const team=admin?officeId(requested):loggedTeam;
  const interactive = useSyncExternalStore(subscribeHydration, () => true, () => false);
  if (!interactive) return <div className="page" aria-busy="true">사무실 여는 중…</div>;
  const section=path.split("/").filter(Boolean).pop() || "";
  if(!Object.hasOwn(OFFICE_TITLES,section))return <p>찾을 수 없는 사무실 페이지예요.</p>;
  const from=params.get("from");
  if (section === "lounge") return <LegacyLoungeLink href={boardHref(team, admin, from, "lounge")}/>;
  const dashboard=params.get("view")==="dashboard";
  const staffView: StaffView = params.get("staffView") === "list" ? "list" : "departments";
  const content=<OfficePageContent key={team+":"+section} team={team} admin={admin} kind={section as OfficeWindowKind}
    agentId={params.get("agent")} from={from} profileSource={params.get("source")} dashboard={dashboard} staffView={staffView}/>;
  if(section!=="staff" && section!=="depts") return content;
  const demo = demoRole(document.cookie);
  if(admin && demo && demo!=="admin") {
    return <div className="page"><PageHead title={OFFICE_TITLES[section]}/>
      <Panel><p>사무실별 보기는 관리자 계정에서 사용할 수 있어요.</p>
        <Link className="btn-s" href={officePageHref(loggedTeam,false,section)}>내 사무실 열기</Link>
      </Panel>
    </div>;
  }
  const selected = admin && isFloorId(requested) ? requested : team;
  const offices = [...new Set<TeamId>(["hq", "yt", "kr", ...directory.map(office=>office.id)])];
  return <div className={"page" + (section === "depts" ? " office-departments-page" : "")}>
    <PageHead title={OFFICE_TITLES[section]}>
      <Link className="btn-s" href={boardHref(selected,admin,from,dashboard ? "dashboard" : "office")}>사무실로 돌아가기</Link>
    </PageHead>
    {admin && <nav className="staff-office-tabs" aria-label="사무실 선택">
      {offices.map(id=><Link key={id} className="btn-s" aria-current={id===selected?"page":undefined}
        href={officePageHref(id,true,section,{from:from??undefined,dashboard,staffView})}>{officeTabLabel(id)}</Link>)}
    </nav>}
    {admin && selected !== "hq" && section === "depts" ? <OfficeStaffOverview key={selected} team={selected} view="depts"/> : content}
    {admin && selected === "hq" && section === "depts" && <JobHistory team="hq" overview/>}
  </div>;
}

function LegacyLoungeLink({ href }: { href: string }) {
  useEffect(() => { window.location.replace(href); }, [href]);
  return <div className="page"><Link href={href}>라운지 열기</Link></div>;
}

function OfficePageContent({team,admin,kind,agentId,from,profileSource,dashboard,staffView}: {
  team:TeamId;admin:boolean;kind:OfficeWindowKind;agentId:string|null;from:string|null;profileSource:string|null;dashboard:boolean;staffView:StaffView;
}) {
  const office=useTeamOffice(team);
  const [editRoom,setEditRoom]=useState<string|null>(null);
  const room=office.rooms.find(r=>r.id===editRoom);
  const profile=office.rooms.flatMap(r=>r.agents.map(a=>({r,a}))).find(p=>p.a.id===agentId);
  const officeUrl=boardHref(team,admin,from,dashboard ? "dashboard" : "office");
  const talk=(id:string)=>window.location.assign(boardHref(team,admin,from,"office",id));
  const title=OFFICE_TITLES[kind];
  const parent = kind === "profile" && (profileSource === "depts" || profileSource === "staff") ? profileSource : null;
  const pageOptions = { from: from ?? undefined, dashboard, staffView };
  const returnUrl = parent ? officePageHref(team, admin, parent, pageOptions) : officeUrl;
  const profileHref = (agent: string) => officePageHref(team, admin, "profile", {...pageOptions, agent, fromStaff: true});
  if (admin && team !== "hq" && (kind === "staff" || kind === "profile") && !office.floorReady) {
    return <Panel><p role={office.layoutError ? "alert" : "status"}>{office.layoutError || "사무실을 불러오는 중…"}</p></Panel>;
  }
  if(kind==="staff" || kind==="depts") return <Panel>
    {kind==="staff" ? <StaffWindow office={office} profileHref={profileHref} onTalk={talk} hiringAllowed={!admin || team === "hq"} admin={admin}
        view={staffView} viewHref={view => officePageHref(team, admin, "staff", {...pageOptions, staffView: view})}/>
      : <DeptWindow office={office} onSettings={setEditRoom} profileHref={admin ? agent=>officePageHref(team,true,"profile",{...pageOptions,agent,fromDept:true}) : undefined}/>}
    {room && <RoomEditor key={room.id} room={room} occupiedLooks={roomLooks(office.rooms.filter(item => item.id !== room.id))} onCancel={()=>setEditRoom(null)}
      onSave={async next => {
        const error = await office.saveRoomSettings(next);
        if (!error) setEditRoom(null);
        return error;
      }}/>}
  </Panel>;
  return <article className="office-page" aria-label={title}>
    <nav className="op-path" aria-label="사무실 페이지 경로"><a href={officeUrl}>{officeInfo(team).label}</a><span aria-hidden="true">›</span><span aria-current="page">{title}</span></nav>
    <header className="op-header"><h1>{title}</h1><a className="btn-s" href={returnUrl}>{parent ? OFFICE_TITLES[parent] + "로 돌아가기" : "사무실로 돌아가기"}</a></header>
    <div className="op-content">
      {kind==="calendar" && <CalendarWindow office={office}/>}
      {kind==="results" && <ResultsWindow office={office}/>}
      {kind==="ceo" && <CeoWindow team={team}/>}
      {kind==="connect" && <ConnectWindow team={team} admin={admin}/>}
      {kind==="profile" && (profile?<AgentProfile key={profile.a.id} office={office} room={profile.r} agent={profile.a} onTalk={talk} onRoom={()=>setEditRoom(profile.r.id)}/>:<p>이 사무실에서 직원을 찾을 수 없어요.</p>)}
    </div>
    {room && <RoomEditor key={room.id} room={room} occupiedLooks={roomLooks(office.rooms.filter(item => item.id !== room.id))} onCancel={()=>setEditRoom(null)} onSave={async next => {
        const error = await office.saveRoomSettings(next);
        if (!error) setEditRoom(null);
        return error;
      }}/>}
  </article>;
}

// ── 직원 관리 ────────────────────────────────────────────
function StaffWindow({ office, profileHref, onTalk, hiringAllowed, admin, view, viewHref }: {
  office: TeamOffice; profileHref: (agentId: string) => string; onTalk?: (agentId: string) => void;
  hiringAllowed: boolean; admin: boolean; view: StaffView; viewHref: (view: StaffView) => string;
}) {
  const desks = office.rooms.filter((r) => r.kind === "desks");
  const [schedule, setSchedule] = useState<AttendanceSubject | null>(null);
  const [hiring, setHiring] = useState(false);
  const [form, setForm] = useState({ name: "", room: desks[0]?.id ?? "", role: "" });
  const rows = desks.flatMap((r) => r.agents.map((a) => ({ a, r })));

  function actions(agent: FloorAgent, room: Room) {
    return <div className="staff-actions">
      {office.leaving.has(agent.id) ? (
        <button type="button" className="btn-s" onClick={() => office.cancelFire(agent.id)}>퇴사 취소</button>
      ) : <>
        {onTalk && <button type="button" className="btn-s" onClick={() => onTalk(agent.id)} title="채팅함에서 이 직원과 1:1로 대화해요">대화</button>}
        <Link className="btn-s" href={profileHref(agent.id)}>프로필·설정</Link>
        <button type="button" className="btn-s" aria-label={`${agent.name} 출퇴근 예약`}
          onClick={() => setSchedule({ scope: "agent", id: agent.id, name: agent.name, room: room.id })}>출퇴근 예약</button>
        <button type="button" className="btn-s" onClick={() => office.rest(agent.id, agent.status !== "idle")}>
          {agent.status === "idle" ? "일 시키기" : "휴식"}
        </button>
        <button type="button" className="btn-s danger" onClick={() => office.fire(agent.id)}>퇴사</button>
      </>}
    </div>;
  }


  return (
    <div className="stack">
      {schedule && <AttendanceDialog subject={schedule} controls={office.attendanceControls} onClose={() => setSchedule(null)}/>}

      <div className="row staff-wrap staff-view-bar">
        {hiringAllowed && <button type="button" className="btn-s primary" aria-expanded={hiring} onClick={() => setHiring((v) => !v)}>
          + 직원 채용
        </button>}
        <span className="muted">퇴사는 직원이 출입구로 걸어 나가는 동안 취소할 수 있어요.{!office.clockedIn && " 지금은 출근 전이라 바로 반영돼요."}</span>
        <nav className="row" aria-label="직원 보기 방식">
          <Link className="btn-s" href={viewHref("list")} aria-current={view === "list" ? "page" : undefined}>목록 보기</Link>
          <Link className="btn-s" href={viewHref("departments")} aria-current={view === "departments" ? "page" : undefined}>부서별 보기</Link>
        </nav>
      </div>
      {office.layoutError && <p role="alert">{office.layoutError}</p>}
      {hiring && (
        <form
          className="staff-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.name.trim() || !form.room) return;
            office.hire(form.room, { name: form.name.trim(), role: form.role.trim() });
            setForm({ ...form, name: "", role: "" });
            setHiring(false);
          }}
        >
          <label>
            이름
            <input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="예: 썸네일 AI" />
          </label>
          <label>
            부서
            <select aria-label="부서" value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })}>
              {desks.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            담당 업무
            <input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="예: 섬네일 문구 3안" />
          </label>
          <button type="submit" className="btn-s primary" disabled={!form.name.trim() || !form.room}>
            채용
          </button>
        </form>
      )}
      {view === "departments" ? <div className="staff-department-grid" aria-label={officeTabLabel(office.team) + " 부서별 직원"}>
        {desks.map(room => <section key={room.id} className="staff-department-card">
          <header>
            <span className="staff-department-color" style={{ backgroundColor: room.floor }} aria-hidden="true"/>
            <h3>{room.name}</h3>
            <span className="muted">{room.agents.length}명</span>
          </header>
          {room.agents.length ? <ul>
            {room.agents.map(agent => <li key={agent.id}>
              <div className="staff-card-person">
                <span className="od-staff-avatar" aria-hidden="true">
                  <i style={{ width: FRAME.w, height: FRAME.h, backgroundImage: `url(${sheetUrl(looksFor(agent.id, agent.look))})` }}/>
                </span>
                <div><h4>{agent.name}</h4><small className="muted">{agent.lead ? "팀장" : "팀원"}</small></div>
                <StaffStatus status={office.leaving.has(agent.id) ? "leave" : agent.status}/>
              </div>
              <p>{agent.role}</p>
              {agent.log && <p className="muted">{agent.log}</p>}
              {actions(agent, room)}
            </li>)}
          </ul> : <p className="muted staff-card-empty">등록된 직원이 없어요.</p>}
        </section>)}
      </div> : <div className="staff-table-scroll"><table className="staff-table staff-table-managed" aria-label="직원 목록">
        <thead><tr>
          <th scope="col">이름</th>
          <th scope="col">부서</th>
          {!admin && <th scope="col">직급</th>}
          <th scope="col">담당 업무</th>
          <th scope="col">상태</th>
          <th scope="col">{admin ? "지금 하는 일" : "AI"}</th>
          <th scope="col">관리</th>
        </tr></thead>
        <tbody>{rows.map(({ a, r }) => {
          const leaving = office.leaving.has(a.id);
          return (
            <tr key={a.id}>
              <th scope="row">{a.name}{admin && <small className="muted staff-lead">{a.lead ? "팀장" : "팀원"}</small>}</th>
              <td>{r.name}</td>
              {!admin && <td>{a.lead ? "팀장" : "팀원"}</td>}
              <td>{a.role}</td>
              <td><StaffStatus status={leaving ? "leave" : a.status}/></td>
              <td>{admin ? <span className="staff-work">{a.log || "—"}</span> : a.ai && a.ai !== "auto" ? aiLabel(a.ai) : "회사 기본"}</td>
              <td>{actions(a, r)}</td>
            </tr>
          );
        })}</tbody>
      </table></div>}
      {!rows.length && (view === "list" || desks.length === 0) && <p className="muted">등록된 에이전트가 없어요.</p>}
    </div>
  );
}

function BasicProfileForm({ a, office, onClose }: { a: FloorAgent; office: TeamOffice; onClose: () => void }) {
  const [d, setD] = useState(a);
  return (
    <form
      className="pxw-form profile"
      onSubmit={(e) => {
        e.preventDefault();
        office.updateAgent(a.id, { name: d.name.trim() || a.name, role: d.role, log: d.log, status: d.status, lead: d.lead, color: d.color });
        onClose();
      }}
    >
      <label>
        이름
        <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
      </label>
      <label>
        담당 업무
        <input value={d.role} onChange={(e) => setD({ ...d, role: e.target.value })} />
      </label>
      <label className="grow">
        지금 하는 일
        <textarea rows={2} value={d.log} onChange={(e) => setD({ ...d, log: e.target.value })} />
      </label>
      <label>
        상태
        <select value={d.status} onChange={(e) => setD({ ...d, status: e.target.value as DeskStatus })}>
          {(Object.keys(DESK_LABEL) as DeskStatus[]).map((s) => (
            <option key={s} value={s}>
              {DESK_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={!!d.lead} onChange={(e) => setD({ ...d, lead: e.target.checked })} />
        팀장
      </label>
      <span className="pxw-row end">
        <button type="button" className="px-btn ghost" onClick={onClose}>
          취소
        </button>
        <button type="submit" className="px-btn gold">
          저장
        </button>
      </span>
    </form>
  );
}

// ── 부서 관리 ────────────────────────────────────────────
function DeptWindow({ office, onSettings, profileHref }: { office: TeamOffice; onSettings: (roomId: string) => void; profileHref?: (agentId: string) => string }) {
  const [schedule, setSchedule] = useState<AttendanceSubject | null>(null);
  const [name, setName] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [deleteId, confirmDelete] = useState("");
  const desks = office.rooms.filter((r) => r.kind === "desks");
  const ordered = useMemo(() => {
    const base = desks.map((r, i) => ({ r, stage: r.stage ?? i + 1 }));
    return base.sort((a, b) => Number(!!a.r.final) - Number(!!b.r.final) || a.stage - b.stage || a.r.y - b.r.y || a.r.x - b.r.x);
  }, [desks]);
  const maxStage = Math.max(1, desks.length);
  const patch = (id: string, p: Partial<Room>) => office.saveRooms(office.rooms.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const slot = firstFree(office.rooms, 3, 6);
    const used = new Set(office.rooms.map((r) => r.floor));
    const floor = FLOOR_COLORS.find((c) => !used.has(c)) ?? FLOOR_COLORS[office.rooms.length % FLOOR_COLORS.length];
    const id = `d-${Date.now().toString(36)}`;
    office.saveRooms([...office.rooms, { id, name: n, sub: "새 부서", floor, kind: "desks", ...slot, w: 3, h: 6, desc: `${n} 업무를 맡아요.`, agents: [], stage: maxStage + 1 }]);
    if (profileHref) setExpanded(id);
    setName("");
  };

  const commonRooms = office.rooms.filter(room => room.kind !== "desks");
  function roomActions(room: Room) {
    return <div className="row staff-wrap">
      <button type="button" className="btn-s" onClick={() => { office.patchRoom(room.id, { hidden: !room.hidden }); confirmDelete(""); }}>
        {room.hidden ? "다시 표시" : "숨기기"}
      </button>
      {deleteId === room.id ? <>
        <span id={"delete-room-" + room.id}>{room.name}의 데스크와 직원 설정도 함께 삭제돼요.</span>
        <button type="button" className="btn-s" onClick={() => confirmDelete("")}>취소</button>
        <button type="button" className="btn-s danger" aria-describedby={"delete-room-" + room.id}
          onClick={() => { office.removeRoom(room.id); confirmDelete(""); }}>삭제 확인</button>
      </> : <button type="button" className="btn-s danger" onClick={() => confirmDelete(room.id)}>삭제</button>}
    </div>;
  }

  return (
    <div className="stack">
      <p className="muted">단계 번호가 같은 부서는 동시에 일해요. 뒤 단계는 앞 단계 결과가 필요할 때만 기다리고, 상관없는 일은 바로 시작해요. 번호를 바꿔 단계를 옮기고, 설정에서 데스크 · 에이전트를 고쳐요. 최종 검수는 늘 맨 뒤예요.</p>
      <ol className="staff-departments">
        {ordered.map(({ r, stage }) => (
          <li key={r.id} className={r.final ? "final" : ""}>
            <span className="staff-stage">{r.final ? "검수" : stage}</span>
            {profileHref ? <button type="button" className="staff-department-toggle" aria-expanded={expanded===r.id}
              aria-controls={"department-agents-" + r.id} onClick={() => { setExpanded(expanded===r.id ? null : r.id); confirmDelete(""); }}>
              <b>{r.name}</b><small className="muted">{r.agents.length}명{r.hidden && " · 숨김"}</small>
            </button> : <b>{r.name}<span className="muted"> · {r.agents.length}명</span></b>}
            <select aria-label={`${r.name} 종류`} value={r.final ? "final" : "work"} onChange={(e) => patch(r.id, { final: e.target.value === "final" })}>
              <option value="work">일반 작업</option>
              <option value="final">최종 검수</option>
            </select>
            {r.final ? (
              <span className="muted">맨 뒤 (자동)</span>
            ) : (
              <select aria-label={`${r.name} 단계`} value={stage} onChange={(e) => patch(r.id, { stage: Number(e.target.value) })}>
                {Array.from({ length: maxStage }, (_, k) => k + 1).map((k) => (
                  <option key={k} value={k}>
                    {k}단계
                  </option>
                ))}
              </select>
            )}
            <div className="attendance-dept-actions">
              <button type="button" className="btn-s" aria-label={`${r.name} 출퇴근 예약`}
                onClick={() => setSchedule({ scope: "room", id: r.id, name: r.name })}>출퇴근 예약</button>
              <button type="button" className="btn-s" onClick={() => onSettings(r.id)}>설정</button>
            </div>
            {profileHref && <div className="staff-department-content" id={"department-agents-" + r.id} hidden={expanded!==r.id}>
              {r.agents.length ? <ul className="staff-members">
                {r.agents.map(agent => <li key={agent.id}>
                  <Link href={profileHref(agent.id)}>{agent.name}</Link>
                  <StaffStatus status={agent.status}/>
                  <span>{agent.log || agent.role || "—"}</span>
                </li>)}
              </ul> : <p className="muted">이 부서에 등록된 에이전트가 없어요.</p>}
              {roomActions(r)}
            </div>}
          </li>
        ))}
      </ol>
      {profileHref && commonRooms.length > 0 && <details className="staff-department">
        <summary><strong>공용 공간 관리</strong></summary>
        <ul className="staff-common-rooms">
          {commonRooms.map(room => <li key={room.id}>
            <strong>{room.name}{room.hidden && <small className="muted"> · 숨김</small>}</strong>
            {roomActions(room)}
          </li>)}
        </ul>
      </details>}
      {schedule && <AttendanceDialog subject={schedule} controls={office.attendanceControls} onClose={() => setSchedule(null)}/>}

      <form
        className="row staff-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className="staff-department-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="새 부서 이름 (예: QC, 고객응대)" aria-label="새 부서 이름" />
        <button type="submit" className="btn-s primary" disabled={!name.trim()}>
          + 부서 신설
        </button>
      </form>
    </div>
  );
}

// ── 캘린더 ──────────────────────────────────────────────
type Ev = { day: string; time: string; title: string; status: string };
function eventsFor(items: ApprovalItem[], base: Date): Ev[] {
  // 데모: 게시 대기 = 이번 주 금요일, 결재 대기 = 승인 뒤 다음 주 월요일 예약
  const fri = new Date(base);
  fri.setDate(base.getDate() + ((5 - base.getDay() + 7) % 7));
  const mon = new Date(fri);
  mon.setDate(fri.getDate() + 3);
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  return items.flatMap((i) =>
    i.status === "toPublish" ? [{ day: key(fri), time: "11:00", title: i.title, status: "게시 예약" }] : i.status === "pending" ? [{ day: key(mon), time: "11:00", title: i.title, status: "승인되면 게시" }] : [],
  );
}
function CalendarWindow({ office }: { office: TeamOffice }) {
  const [today] = useState(() => new Date());
  const [m, setM] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const evs = eventsFor(useApprovalItems(office.team), today);
  const start = new Date(m);
  start.setDate(1 - m.getDay());
  const days = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  return (
    <div className="pxw-stack">
      <div className="pxw-row">
        <button type="button" className="px-btn" aria-label="이전 달" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() - 1, 1))}>
          ◀
        </button>
        <b className="pxw-month">
          {m.getFullYear()}.{String(m.getMonth() + 1).padStart(2, "0")}
        </b>
        <button type="button" className="px-btn" aria-label="다음 달" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + 1, 1))}>
          ▶
        </button>
        <button type="button" className="px-btn ghost" onClick={() => setM(new Date(today.getFullYear(), today.getMonth(), 1))}>
          이번 달
        </button>
      </div>
      {evs.length === 0 && <p className="pxw-empty">예약된 게시물이 없어요. 결재할 때 유튜브 · 인스타 항목에 게시 시각을 넣으면 여기에 나와요.</p>}
      <div className="pxw-cal" role="grid" aria-label="캘린더">
        {["일", "월", "화", "수", "목", "금", "토"].map((w) => (
          <span key={w} className="pxw-wd" role="columnheader">
            {w}
          </span>
        ))}
        {days.map((d) => {
          const out = d.getMonth() !== m.getMonth();
          const isToday = key(d) === key(today);
          const list = evs.filter((e) => e.day === key(d));
          return (
            <div key={key(d)} role="gridcell" className={`pxw-day ${out ? "out" : ""} ${isToday ? "today" : ""}`}>
              <span>{d.getDate()}</span>
              {list.map((e) => (
                <em key={e.title} title={`${e.time} · ${e.title} (${e.status})`}>
                  {e.time} {e.title}
                </em>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── 결과물 ──────────────────────────────────────────────
type Kind = "보고서" | "이미지" | "영상" | "PDF·Word";
const kindOf = (tag: string): Kind => (/SHORTS|UPLOAD/.test(tag) ? "영상" : /THUMB|B-ROLL|CAROUSEL/.test(tag) ? "이미지" : /PRINT/.test(tag) ? "PDF·Word" : "보고서");
function ResultsWindow({ office }: { office: TeamOffice }) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"전체" | Kind>("전체");
  const items = useApprovalItems(office.team)
    .filter((i) => i.status === "approved" || i.status === "toPublish" || i.status === "archived")
    .map((i) => ({ ...i, kind: kindOf(i.tag), roomName: office.rooms.find((r) => r.id === i.room)?.name ?? i.room }));
  const tabs: ("전체" | Kind)[] = ["전체", "보고서", "이미지", "영상", "PDF·Word"];
  const shown = items.filter((i) => (tab === "전체" || i.kind === tab) && (!q.trim() || (i.title + i.body + i.sub).includes(q.trim())));
  return (
    <div className="pxw-stack">
      <input className="pxw-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="제목이나 내용으로 찾기" aria-label="결과물 찾기" />
      <div className="pxw-tabs" role="tablist" aria-label="결과물 종류">
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t} <span>{t === "전체" ? items.length : items.filter((i) => i.kind === t).length}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="pxw-empty">{items.length === 0 ? "아직 결과물이 없어요. 대표 지시를 내리면 직원들이 만든 보고서 · 이미지 · 영상이 여기에 모여요." : "이 조건에 맞는 결과물이 없어요."}</p>
      ) : (
        <ul className="pxw-results">
          {shown.map((i) => (
            <li key={i.id}>
              <span className="pxw-kind">{i.kind}</span>
              <b>{i.title}</b>
              <span className="pxw-dim">
                {i.roomName} · {i.status === "toPublish" ? "게시 대기" : i.status === "archived" ? "보관" : "승인 완료"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── 대표와의 대화 ────────────────────────────────────────────
function CeoWindow({ team }: { team: TeamId }) {
  const [c, set] = useCeoSettings(team);
  const [goal, setGoal] = useState("");
  const done = c.goals.filter((g) => g.done).length;
  return (
    <div className="pxw-stack">
      <p className="pxw-note">대표에게 말하면 대표가 직원 배치 · AI 세팅 · 업무 지시 · 결재까지 처리해요. 얼마나 맡길지는 권한으로 정해요.</p>
      <div className="pxw-2">
        <label className="pxw-field">
          대표의 AI
          <select value={c.ai} onChange={(e) => set({ ai: e.target.value })}>
            {CEO_AI.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <span className="pxw-dim">회사 기본 AI = 연결센터에서 정한 AI. 판단이 많은 대표는 Opus를 권해요.</span>
        </label>
        <div className="pxw-field">
          자동 지시 (매일 아침 오늘 할 일)
          <button type="button" className={`px-btn ${c.autoDaily ? "mint" : ""}`} aria-pressed={c.autoDaily} onClick={() => set({ autoDaily: !c.autoDaily })}>
            {c.autoDaily ? "켜짐 · 매일 09:00" : "꺼짐"}
          </button>
        </div>
      </div>
      <fieldset className="pxw-box">
        <legend>대표 권한</legend>
        <div className="pxw-seg" role="radiogroup" aria-label="대표 권한">
          {([1, 2, 3, 4] as CeoLevel[]).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={c.level === l} className={c.level === l ? "on" : ""} onClick={() => set({ level: l })}>
              {l} {CEO_LEVELS[l].name}
            </button>
          ))}
        </div>
        <span className="pxw-dim">{CEO_LEVELS[c.level].desc}</span>
      </fieldset>
      <fieldset className="pxw-box">
        <legend>
          회사 목표 ({done}/{c.goals.length})
        </legend>
        <ul className="pxw-goals">
          {c.goals.map((g, i) => (
            <li key={i}>
              <label>
                <input type="checkbox" checked={g.done} onChange={() => set({ goals: c.goals.map((x, k) => (k === i ? { ...x, done: !x.done } : x)) })} />
                <span style={{ textDecoration: g.done ? "line-through" : undefined }}>{g.text}</span>
              </label>
              <button type="button" className="pxw-x" aria-label={`${g.text} 지우기`} onClick={() => set({ goals: c.goals.filter((_, k) => k !== i) })}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <form
          className="pxw-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!goal.trim()) return;
            set({ goals: [...c.goals, { text: goal.trim(), done: false }] });
            setGoal("");
          }}
        >
          <input className="pxw-input" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="목표 추가 (Enter)" aria-label="목표 추가" />
        </form>
      </fieldset>
      <label className="pxw-field">
        대표 노트 (대표가 늘 기억할 것)
        <textarea className="pxw-input" rows={3} value={c.note} onChange={(e) => set({ note: e.target.value })} placeholder="예: 게시물엔 항상 REMAX YC 로고 · 가격은 사실 확인표가 있어야 올림" />
      </label>
    </div>
  );
}

// ── 연결센터 ────────────────────────────────────────────
function ConnectWindow({ team, admin }: { team: TeamId; admin: boolean }) {
  const { requests, pending, error, change } = useConnectionRequests();
  return <div className="pxw-stack">
    <ConnectionManager team={team} admin={admin}/>
    <fieldset className="pxw-box">
      <legend>관리자에게 연결 요청</legend>
      {Object.entries(connectionServices).map(([id,label])=>{
        const service=id as keyof typeof connectionServices;
        const request=requests.find(item=>item.team===team&&item.service===service);
        return <div key={id} className="pxw-conn">
          <b>{label}</b>
          {request&&<span className="pxw-st st-setup">{requestStatusLabel[request.status]}</span>}
          {!admin&&request?.status!=="approved"&&<button type="button" className="px-btn" disabled={pending||request?.status==="pending"}
            onClick={()=>void change({action:"request",team,service})}>{request?.status==="pending"?"요청 접수됨":"관리자에게 요청"}</button>}
        </div>;
      })}
      {error&&<p className="pxw-note" role="alert">{error}</p>}
      {admin&&<a href="/connections?tab=requests">관리자 연결 요청함 열기</a>}
    </fieldset>
  </div>;
}

// ── 직원 프로필 ─────────────────────────────────────────
// 지금 하는 일 · 한마디 · 기억(맥락) · 업무 매뉴얼 · 스킬 · 직접 업무 시키기 · 상태(대기 / 작업 중 / 결재 대기)
const STATUS_PICK: { k: DeskStatus; l: string }[] = [
  { k: "idle", l: "대기" },
  { k: "run", l: "작업 중" },
  { k: "approval", l: "결재 대기" },
];
export const manualOf = (a: FloorAgent, room: Room) =>
  a.manual ?? `${room.name}에서 ${a.role.replace(/^팀장:\s*/, "")}을(를) 맡아요. 결과물은 팀 폴더에 저장하고, 대표 승인 전에는 밖으로 보내지 않아요.`;
const lineOf = (a: FloorAgent) =>
  a.line ?? (a.status === "approval" ? "결재 올려 뒀어요. 확인 부탁드려요!" : a.status === "idle" ? "다음 일 기다리는 중이에요." : a.status === "setup" ? "연결되면 바로 시작할게요." : "열심히 하는 중이에요.");

function AgentProfile({ office, agent: a, room, onTalk, onRoom }: { office: TeamOffice; agent: FloorAgent; room: Room; onTalk?: (id: string) => void; onRoom: () => void }) {
  const { addTask } = useOrg();
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [editingBasics, setEditingBasics] = useState(false);
  const [memory, setMemory] = useState(a.memory ?? "");
  const [manual, setManual] = useState(manualOf(a, room));
  const [skills, setSkills] = useState<string[]>(skillsOf(a));
  const [skill, setSkill] = useState("");
  const [plugins, setPlugins] = useState<RegisteredPlugin[]>(a.plugins ?? []);
  const [pluginName, setPluginName] = useState("");
  const [pluginId, setPluginId] = useState("");
  const [pluginKeywords, setPluginKeywords] = useState("");
  const [pluginProvider, setPluginProvider] = useState(() => resolveAi(a.ai));
  const [task, setTask] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState("");

  const [done, setDone] = useState<{ text: string; ai: string; listed: boolean } | null>(null);
  const [tools, setTools] = useState<ToolMatches>([]);
  const [saved, setSaved] = useState(false);
  const [baseline, setBaseline] = useState({ memory: a.memory ?? "", manual: manualOf(a, room), skills: skillsOf(a), plugins: a.plugins ?? [] });
  const [profileVersion, setProfileVersion] = useState<number | null>(() => sharePreview || inDemo() ? 0 : null);
  const [profileError, setProfileError] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [desktopNotice, setDesktopNotice] = useState("");
  const context = { memory, manual, skills, plugins };
  const dirty = JSON.stringify(context) !== JSON.stringify(baseline);
  const profileRoute = "agent-profile?" + new URLSearchParams({team:office.team, agent:a.id});
  const provider = resolveAi(a.ai);
  const handoffTask = task.trim() || done?.text || "";
  const instructions = (includeTask: boolean) => desktopInstructions(a.name, provider, context, includeTask ? handoffTask : undefined);
  const { plan: handoffPlan } = planAgentTask(handoffTask, {...a,...context}, provider);
  const {data:connectionRecords,error:connectionError}=useManagementData<OfficeConnection[]>("office-tools",{team:office.team});
  function blockedPlugins(names:string[], ai:"claude"|"chatgpt") {
    const platform=ai==="chatgpt"?"codex":"claude";
    return plugins.filter(plugin=>plugin.provider===ai && names.includes(plugin.name)).filter(plugin=>{
      const matches=(connectionRecords??[]).filter(record=>record.agent===a.id && record.provider===platform
        && (record.plugin ? record.plugin===plugin.name || record.plugin===plugin.nativeId : record.service===plugin.name));
      return matches.length>0 && matches.every(record=>record.state!=="connected" || record.access==="none");
    }).map(plugin=>plugin.name);
  }
  const blockedHandoff=blockedPlugins(handoffPlan.plugins,provider);
  const checkingPlugins=handoffPlan.plugins.length>0 && !connectionRecords;
  const desktopUrl = blockedHandoff.length || checkingPlugins ? null : desktopTaskUrl(provider, instructions(true), handoffPlan.skills,
    plugins.filter(plugin => plugin.provider === provider && handoffPlan.plugins.includes(plugin.name)));

  useEffect(() => {
    if (sharePreview || inDemo()) return;
    let active = true;
    teamApi<{context:AgentContext;version:number} | null>(profileRoute).then(record => {
      if (!active) return;
      if (record) {
        setMemory(record.context.memory);
        setManual(record.context.manual);
        setSkills(record.context.skills);
        setPlugins(record.context.plugins);
        setBaseline(record.context);
      }
      setProfileVersion(record?.version ?? 0);
    }).catch(error => { if (active) setProfileError(error instanceof Error ? error.message : "프로필을 불러오지 못했어요."); });
    return () => { active = false; };
  }, [profileRoute]);

  const save = async () => {
    if (profileVersion === null || savingProfile) return;
    setSavingProfile(true);
    setProfileError("");
    try {
      if (!sharePreview && !inDemo()) {
        const record = await teamApi<{version:number}>(profileRoute, {context,version:profileVersion});
        setProfileVersion(record.version);
      }
      office.updateAgent(a.id, context);
      setBaseline(context);
      setSaved(true);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "프로필을 저장하지 못했어요.");
    } finally {
      setSavingProfile(false);
    }
  };
  function downloadMarkdown(name: string, body: string) {
    const url = URL.createObjectURL(new Blob([body], {type:"text/markdown;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copyInstructions() {
    try {
      await navigator.clipboard.writeText(instructions(true));
      setDesktopNotice("복사했어요. 데스크톱 앱의 새 작업에 붙여 넣으세요.");
    } catch {
      setDesktopNotice("클립보드를 사용할 수 없어요. 업무 지시문을 내려받아 첨부하세요.");
    }
  }
  const assign = async () => {
    const t = task.trim();
    if (!t || assigning) return;
    setAssignError("");
    const choice = a.ai;
    const { missing } = planAgentTask(t, {...a, ...baseline}, choice);
    setTools(needsSearch(t)?[]:missing);
    setDone(null);
    if (missing.length&&!needsSearch(t)) return;
    setAssigning(true);
    try{
      const [job]=await directOrder(office.team,task,[a],office.rooms);
      setTask("");
      setDone({text:job.result+" / "+job.lead+" · "+job.review,ai:aiLabel(a.ai),listed:true});
    }catch(error){setAssignError(error instanceof Error?error.message:"실행 실패")}
    finally{setAssigning(false)}
  };
  return (
    <div className="pxw-stack ap">
      <div className="ap-top">
        <span className="ap-face" aria-hidden="true">{a.name.slice(0,1)}</span>
        <div className="ap-id">
          <span className={`pxw-st st-${a.status}`}>{DESK_LABEL[a.status]}</span>
          <b className="ap-name">{a.name}</b>
          <span className="pxw-dim">
            {room.name} · {a.lead ? "팀장" : "팀원"}
          </span>
          <span className="pxw-dim">AI: {aiLabel(a.ai)}{!a.ai || a.ai === "auto" ? " (자동 배정)" : ""}</span>
          <div><button type="button" className="px-btn" aria-expanded={editingBasics}
            onClick={() => setEditingBasics(!editingBasics)}>기본 정보 수정</button>
            <button type="button" className="px-btn" onClick={() => setScheduleOpen(true)}>출퇴근 예약</button>
          </div>
        </div>
      </div>
      {scheduleOpen && <AttendanceDialog subject={{ scope: "agent", id: a.id, name: a.name, room: room.id }}
        controls={office.attendanceControls} onClose={() => setScheduleOpen(false)}/>}
      {editingBasics && <BasicProfileForm a={a} office={office} onClose={() => setEditingBasics(false)} />}

      <div className="ap-box gold">
        <span className="pxw-h">지금 하는 일</span>
        <b className="ap-task-text">{a.status === "idle" && (a.log === "라운지에서 대기" || a.log === "자기 데스크에서 대기")
          ? restLocation(office.rooms) + " 대기" : a.log}</b>
        {!!a.taskTools?.skills.length && <span className="ap-task-text">선택한 스킬 · {a.taskTools.skills.join(" · ")}</span>}
        {!!a.taskTools?.plugins.length && <span className="ap-task-text">선택한 플러그인 · {a.taskTools.plugins.join(" · ")} · 연결 필요</span>}
        <span className="pxw-dim">다음: {a.next}</span>
      </div>
      <div className="ap-box dash">
        <span className="pxw-h">한마디</span>
        <span>{lineOf(a)}</span>
      </div>

      <fieldset className="pxw-box">
        <legend>업무 상태</legend>
        <div className="pxw-seg" role="group" aria-label="업무 상태">
          {STATUS_PICK.map((x) => (
            <button key={x.k} type="button" className={a.status === x.k ? "on" : ""} aria-pressed={a.status === x.k} onClick={() => office.updateAgent(a.id, { status: x.k })}>
              {x.l}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="pxw-box">
        <legend>이 직원의 AI</legend>
        <div className="pxw-seg" role="group" aria-label="이 직원의 AI">
          {AI_CHOICES.map((x) => (
            <button key={x.k} type="button" className={(a.ai ?? "auto") === x.k ? "on" : ""} aria-pressed={(a.ai ?? "auto") === x.k} onClick={() => office.updateAgent(a.id, { ai: x.k })}>
              {x.l}
            </button>
          ))}
        </div>
        <p className="pxw-note">
          {AI_PLUGINS[resolveAi(a.ai)].label} — {AI_PLUGINS[resolveAi(a.ai)].good}.
        </p>
      </fieldset>

      <AccessPanel team={office.team} agent={a.id} name={a.name}/>
      <fieldset className="pxw-box">
        <legend>직접 업무 시키기</legend>
        <form
          className="pxw-row"
          onSubmit={(e) => {
            e.preventDefault();
            void assign();
          }}
        >
          <textarea rows={2} className="pxw-input ap-task-input" value={task} onChange={(e) => setTask(e.target.value)} placeholder={`${a.name}에게 맡길 일 (예: 쇼츠 #14 자막 초안 오늘 안에)`} aria-label={`${a.name}에게 맡길 일`} />
          <button type="submit" className="px-btn gold" disabled={assigning || !task.trim()}>
            업무 시키기
          </button>
        </form>
        <TaskToolLinks tools={tools} />
        {done && <div className="pxw-note" role="status">
          <p className="ap-task-text">검토 결과 · {done.text}</p>
          <p>AI: {done.ai} · {done.listed ? "업무 기록에 저장했어요." : "지금 하는 일에 반영했어요."}</p>
        </div>}
      </fieldset>
      {assignError && <p role="alert">{assignError}</p>}
      <details><summary>이 직원의 지시 기록</summary><JobHistory team={office.team} agent={a.id}/></details>


      <fieldset className="pxw-box">
        <legend>기억 세팅 (맥락)</legend>
        {profileError && <p className="pxw-note" role="alert">{profileError}</p>}
        <textarea aria-label="기억 맥락" maxLength={24000} disabled={profileVersion === null} className="pxw-input" rows={3} value={memory} onChange={(e) => (setMemory(e.target.value), setSaved(false))} placeholder="이 직원이 늘 기억할 것 (예: 가격 · 면적은 확인표가 있어야 올림 / 섬네일은 얼굴 클로즈업이 반응 좋음)" />
        <div className="pxw-row">
          <button type="button" className="px-btn" disabled={!memory.trim()} onClick={() => downloadMarkdown("agent-memory.md", memory)}>기억 .md 다운로드</button>
        </div>
      </fieldset>
      <fieldset className="pxw-box" disabled={profileVersion === null}>
        <legend>업무 매뉴얼</legend>
        <textarea className="pxw-input" rows={3} maxLength={12000} value={manual} onChange={(e) => (setManual(e.target.value), setSaved(false))} />
      </fieldset>
      <fieldset className="pxw-box" disabled={profileVersion === null}>
        <legend>스킬</legend>
        <div className="pxw-chips">
          {skills.map((k) => (
            <span key={k}>
              {k}
              <button type="button" className="ap-x" aria-label={`${k} 스킬 빼기`} onClick={() => (setSkills(skills.filter((x) => x !== k)), setSaved(false))}>
                ×
              </button>
            </span>
          ))}
        </div>
        <form
          className="pxw-row"
          onSubmit={(e) => {
            e.preventDefault();
            const k = skill.trim();
            if (k && skills.length < 50 && !skills.includes(k)) setSkills([...skills, k]);
            setSkill("");
            setSaved(false);
          }}
        >
          <input className="pxw-input" value={skill} maxLength={160} onChange={(e) => setSkill(e.target.value)} placeholder="스킬 추가 (예: 섬네일 A/B 테스트)" aria-label="스킬 추가" />
          <button type="submit" className="px-btn" disabled={!skill.trim()}>
            + 추가
          </button>
        </form>
      </fieldset>

      <fieldset className="pxw-box" disabled={profileVersion === null}>
        <legend>플러그인</legend>
        <p className="pxw-note">실제로 설치한 플러그인 이름과 사용 조건을 등록하세요. 데스크톱 앱이 업무에 맞는 도구를 선택할 때 이 정보를 참고합니다.</p>
        <div className="pxw-chips">
          {plugins.map((plugin) => (
            <span key={plugin.provider + plugin.name}>
              {plugin.name} · {aiLabel(plugin.provider)}{plugin.nativeId && " · " + plugin.nativeId}
              <button type="button" className="ap-x" aria-label={plugin.name + " 플러그인 빼기"} onClick={() => {
                setPlugins(plugins.filter(item => item !== plugin));
                setSaved(false);
              }}>×</button>
            </span>
          ))}
        </div>
        <form className="pxw-row" onSubmit={(e) => {
          e.preventDefault();
          const name = pluginName.trim();
          if (!name || plugins.length >= 50 || plugins.some(plugin => plugin.provider === pluginProvider && plugin.name.toLowerCase() === name.toLowerCase())) return;
          const keywords = pluginKeywords.split(",").map(keyword => keyword.trim()).filter(Boolean);
          const nativeId = pluginProvider === "chatgpt" ? pluginId.trim() : "";
          if (nativeId && !codexPluginId.test(nativeId)) return;
          setPlugins([...plugins, { name, keywords, provider: pluginProvider, nativeId: nativeId || undefined }]);
          setPluginId("");
          setPluginName("");
          setPluginKeywords("");
          setSaved(false);
        }}>
          <input className="pxw-input" value={pluginName} onChange={(e) => setPluginName(e.target.value)} placeholder="플러그인 이름" aria-label="플러그인 이름" maxLength={80} />
          <input className="pxw-input" value={pluginKeywords} onChange={(e) => setPluginKeywords(e.target.value)} placeholder="사용할 때 (예: 촬영 일정, 리마인드)" aria-label="플러그인 선택 키워드" maxLength={240} />
          <select className="pxw-input ap-ai" aria-label="플러그인 AI" value={pluginProvider} onChange={(e) => setPluginProvider(resolveAi(e.target.value === "chatgpt" ? "chatgpt" : "claude"))}>
            <option value="claude">Claude</option>
            <option value="chatgpt">ChatGPT (Codex)</option>
          </select>
          {pluginProvider === "chatgpt" && <input className="pxw-input" value={pluginId} onChange={e => setPluginId(e.target.value)} placeholder="선택 · plugin@marketplace" aria-label="Codex 플러그인 ID" maxLength={150} />}
          <button type="submit" className="px-btn" disabled={!pluginName.trim() || (pluginProvider === "chatgpt" && !!pluginId.trim() && !codexPluginId.test(pluginId.trim()))}>+ 플러그인 추가</button>
        </form>
      </fieldset>

      <fieldset className="pxw-box" disabled={profileVersion === null}>
        <legend>데스크톱 AI에서 계속하기</legend>
        <p className="pxw-note">여기에 입력한 업무, 기억, 매뉴얼과 도구 목록을 {aiLabel(provider)} 새 작업의 입력란에 채웁니다. 앱에서 내용을 확인하고 보내세요.</p>
        <div className="pxw-row">
          {desktopUrl && <a className="px-btn gold" href={desktopUrl}>{provider === "claude" ? "Claude Cowork에서 열기" : "ChatGPT Codex에서 열기"}</a>}
          <button type="button" className="px-btn" onClick={copyInstructions}>업무 지시문 복사</button>
          <button type="button" className="px-btn" onClick={() => downloadMarkdown("yc-agent-task.md", instructions(true))}>업무 지시문 .md</button>
          <button type="button" className="px-btn" onClick={() => downloadMarkdown(provider === "claude" ? "CLAUDE.md" : "AGENTS.md", instructions(false))}>{provider === "claude" ? "CLAUDE.md" : "AGENTS.md"} 다운로드</button>
        </div>
        {blockedHandoff.length>0 && <p role="alert">이 직원의 연결 및 권한을 확인해 주세요. {blockedHandoff.join(" · ")}</p>}
        {checkingPlugins && <p role="status">{connectionError || "에이전트 연결 권한을 확인하는 중이에요."}</p>}
        {!desktopUrl && !blockedHandoff.length && !checkingPlugins && <p className="pxw-note">내용이 길어요. 업무 지시문을 복사하거나 .md 파일을 앱에 첨부하세요.</p>}
        <p className="pxw-note">Claude Code 또는 Codex 프로젝트에 지침 파일을 추가하면 새 세션에서도 읽습니다. 기존 지침 파일이 있으면 내용을 합쳐 주세요.</p>
        {desktopNotice && <p className="pxw-note" role="status">{desktopNotice}</p>}
      </fieldset>
      <div className="pxw-row end">
        {saved && !dirty && <span className="pxw-note">저장했어요</span>}
        <button type="button" className="px-btn ghost" onClick={onRoom}>
          부서 설정
        </button>
        {onTalk && (
          <button type="button" className="px-btn" onClick={() => onTalk(a.id)}>
            1:1 대화
          </button>
        )}
        <button type="button" className="px-btn gold" disabled={!dirty || profileVersion === null || savingProfile} onClick={save}>
          직원 프로필 저장
        </button>
      </div>
    </div>
  );
}
