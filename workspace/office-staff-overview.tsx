"use client";

import { JobHistory } from "./job-history";
import { DESK_LABEL, type DeskStatus } from "./team-floor";
import type { OfficeId } from "./team-directory";
import type { OfficeStaff } from "./office-staff";
import { useManagementData } from "./use-office-management";

export function StaffStatus({ status }: { status: DeskStatus | "leave" | null }) {
  if (!status) return <span className="muted">—</span>;
  const tone = status === "run" ? "ok" : status === "approval" ? "warn" : status === "leave" ? "bad" : "neutral";
  return <span className={"badge tone-" + tone}>{status === "leave" ? "나가는 중" : DESK_LABEL[status]}</span>;
}

export function OfficeStaffOverview({ team, view }: { team: OfficeId; view: "staff" | "depts" }) {
  const { data, error, refresh } = useManagementData<OfficeStaff>("office-staff", { team });
  const rows = data ? [
    ...data.departments.flatMap(department => department.agents.map(agent => ({ agent, department: department.name }))),
    ...data.unassigned.map(agent => ({ agent, department: "" })),
  ] : [];
  const departments = data?.departments.slice().sort((a, b) => Number(a.final) - Number(b.final) || (a.stage ?? Infinity) - (b.stage ?? Infinity)) ?? [];
  return <div className="stack">
    <section className="panel" aria-label={view === "staff" ? "에이전트 목록" : "부서별 에이전트"}>
      <header className="panel-head"><h2>{view === "staff" ? "에이전트 목록" : "부서별 에이전트"}</h2></header>
      {error ? <div className="panel-body row"><p role="alert">{error}</p><button type="button" className="btn-s" onClick={() => void refresh()}>다시 불러오기</button></div>
      : !data ? <p className="panel-body muted" role="status">사무실 정보를 불러오는 중…</p>
      : view === "staff" ? (
        rows.length ? <div className="staff-table-scroll"><table className="staff-table">
          <thead><tr><th scope="col">에이전트</th><th scope="col">부서</th><th scope="col">담당 업무</th><th scope="col">상태</th><th scope="col">지금 하는 일</th></tr></thead>
          <tbody>{rows.map(({agent, department}) => <tr key={agent.id}>
            <th scope="row">{agent.name}{agent.lead && <small className="muted staff-lead">팀장</small>}</th>
            <td>{department || "—"}</td><td>{agent.role || "—"}</td><td><StaffStatus status={agent.status}/></td>
            <td><span className="staff-work">{agent.currentWork || "—"}</span></td>
          </tr>)}</tbody>
        </table></div> : <p className="panel-body muted">등록된 에이전트가 없어요.</p>
      ) : (
        <div className="panel-body stack">
          {!departments.length && <p className="muted">등록된 부서가 없어요.</p>}
          {departments.map(department => <details className="staff-department" key={department.id}>
            <summary>
              <strong>{department.name}</strong>
              <small className="muted">{department.agents.length}명{department.hidden && " · 숨김"}{department.final ? " · 최종 검수" : department.stage ? " · " + department.stage + "단계" : ""}</small>
            </summary>
            {department.agents.length ? <ul className="staff-members">
              {department.agents.map(agent => <li key={agent.id}>
                <strong>{agent.name}</strong><StaffStatus status={agent.status}/>
                <span>{agent.currentWork || agent.role || "—"}</span>
              </li>)}
            </ul> : <p className="muted">이 부서에 등록된 에이전트가 없어요.</p>}
          </details>)}
          {data.unassigned.length > 0 && <div className="staff-department">
            <h3>부서 정보가 없는 에이전트</h3>
            <ul className="staff-members">{data.unassigned.map(agent => <li key={agent.id}>
              <strong>{agent.name}</strong><StaffStatus status={agent.status}/><span>{agent.currentWork || agent.role || "—"}</span>
            </li>)}</ul>
          </div>}
        </div>
      )}
    </section>
    <JobHistory team={team} overview/>
  </div>;
}
