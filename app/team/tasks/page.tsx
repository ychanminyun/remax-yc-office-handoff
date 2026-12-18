"use client";
import {directOrder} from "../../../workspace/direct-office";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useAuthMe } from "../../login/auth-client";
import { isContentTeam, TEAM_NEW_TASK } from "../../street/district";
import { useTeam } from "../../../workspace/team";
import { useFloorRooms } from "../../../workspace/team-office";
import { JobHistory } from "../../../workspace/job-history";
import { timeAgo, useOrg } from "../../../workspace/org";
import { officeInfo } from "../../../workspace/team-directory";
import { TeamCurrentWork } from "../../../workspace/team-current-work";
import { PageHead, Panel } from "../../../workspace/ui";
import { TeamDetailTabs, TeamDetailView } from "../detail/view";

export default function TeamPage() {
  const params = useSearchParams();
  const { team, q } = useTeam();
  const me = useAuthMe();
  const allowed = (me?.user?.teamId ?? me?.user?.role) === team || me?.demo === team;
  const open = params.get("new") === "1";
  const requestLink = <Link className="btn-s primary" href={TEAM_NEW_TASK + (q ? "&" + q.slice(1) : "")}>+ 새 업무 요청</Link>;
  if (isContentTeam(team)) return <div className="page" key={team}>
    <PageHead title="업무">
      <a className="btn-s" href="#activity">활동 기록 보기</a>
      {allowed && !open && requestLink}
    </PageHead>
    <TeamDetailTabs tab="tasks"/>
    {allowed && open && <NewTeamTask key={team}/>}
    <TeamCurrentWork team={team} canRequestApproval={allowed}/>
    <JobHistory team={team} teamWork><TeamActivity/></JobHistory>
  </div>;
  return <>
    {allowed && (open
      ? <div className="page"><NewTeamTask key={team}/></div>
      : <div className="page">{requestLink}</div>)}
    <TeamDetailView tab="tasks" />
  </>;
}

function TeamActivity() {
  const { team } = useTeam();
  const [rooms] = useFloorRooms(team);
  const { state, agent } = useOrg();
  const names = new Set(rooms.filter(room => !room.hidden).flatMap(room => room.agents.map(member => member.name)));
  names.add(officeInfo(team).label);
  const legacy = agent(officeInfo(team).agentId);
  if (legacy) names.add(legacy.name);
  const logs = state.log.filter(item => names.has(item.who)).sort((a,b)=>b.at-a.at);
  if (!logs.length) return null;
  return <section aria-label="팀 활동">
    <h3>팀 활동</h3>
    <ul className="log-list">{logs.map(item=>
      <li key={item.id}><span>{timeAgo(item.at)}</span><span>{item.who}</span><span>{item.text}</span></li>
    )}</ul>
  </section>;
}

function NewTeamTask() {
  const { team, q } = useTeam();
  const [rooms,,, floor] = useFloorRooms(team);
  const agents = rooms.filter(room => room.kind === "desks" && !room.hidden)
    .flatMap(room => room.agents.map(agent => ({ ...agent, department: room.name })));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  return <Panel title="새 업무 요청">
    <form className="stack" onSubmit={async event => {
      event.preventDefault();
      if (busy || !floor.ready) return;
      const form = event.currentTarget;
      const fields = new FormData(form);
      const text = String(fields.get("request") ?? "").trim();
      const agent = agents.find(agent => agent.id === fields.get("agent"));
      if (!agent || !text) {
        setError("담당 에이전트와 업무 내용을 입력하세요.");
        return;
      }
      setBusy(true);
      setFeedback("");
      setError("");
      try {
        const [job]=await directOrder(team,text,[agent],rooms);
        form.reset();
        setFeedback(agent.name+" · "+job.result+" / "+job.lead+" · "+job.review);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "업무 요청을 저장하지 못했어요.");
      } finally {
        setBusy(false);
      }
    }}>
      <label className="field">담당 에이전트
        <select name="agent" required defaultValue="" disabled={!floor.ready || busy}>
          <option value="" disabled>선택</option>
          {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name} · {agent.department}</option>)}
        </select>
      </label>
      <label className="field">업무 내용
        <textarea name="request" required maxLength={12000} rows={4} disabled={!floor.ready || busy}/>
      </label>
      {!floor.ready && <p className="muted" role="status">{floor.error || "에이전트 목록을 불러오는 중이에요."}</p>}
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback} <Link href={isContentTeam(team) ? "/team/tasks" + q + "#activity" : "/team/log" + q}>업무 기록 보기</Link></p>}
      <button className="btn-s primary" type="submit" disabled={!floor.ready || !agents.length || busy}>{busy ? "실행 중…" : "업무 요청"}</button>
    </form>
  </Panel>;
}
