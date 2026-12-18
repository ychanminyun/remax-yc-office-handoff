"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ExecutionPolicyPanel } from "../../../workspace/execution-policy-panel";
import { ConnectionManager, TeamServicePolicy } from "../../../workspace/connection-manager";
import { officeId, officeInfo, useDirectory, type OfficeId } from "../../../workspace/team-directory";
import { Crumbs } from "../../../workspace/org-ui";
import { connectionServices, requestStatusLabel } from "../../../workspace/connection-requests";
import { useConnectionRequests } from "../../../workspace/use-connection-requests";
import { sharePreview } from "../../../share-preview";
import { PageHead, Panel } from "../../../workspace/ui";

function Connections() {
  const params = useSearchParams();
  const directory = useDirectory();
  const offices = [...new Set<OfficeId>(["hq", "yt", "kr", ...directory.map(office => office.id)])];
  const requested = params.get("tab");
  const tab = requested === "requests" || requested === "perms" ? requested : "management";
  const team = officeId(params.get("team"));
  const { requests, pending: reviewing, error: requestError, change } = useConnectionRequests();

  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: "연결 및 권한", href: "/connections" }, { label: tab === "requests" ? "연결 요청함" : tab === "perms" ? "업무 권한 표" : "사무실별 연결" }]} />
      <PageHead title="연결 및 권한" />
      <nav className="tabs" aria-label="연결 및 권한">
        <Link href="/connections" className={tab === "management" ? "on" : ""}>사무실별 연결 및 권한</Link>
        <Link href="/connections?tab=requests" className={tab === "requests" ? "on" : ""}>연결 요청함{requests.some(r => r.status === "pending") && ` (${requests.filter(r=>r.status==="pending").length})`}</Link>
        <Link href="/connections?tab=perms" className={tab === "perms" ? "on" : ""}>업무 권한 표</Link>
      </nav>
      {tab === "perms" && <div className="stack">
        <nav className="tabs yc-offices" aria-label="업무 권한을 설정할 사무실">
          {offices.map(id => <Link key={id} href={"/connections?tab=perms&team=" + encodeURIComponent(id)}
            className={team === id ? "on" : ""} aria-current={team === id ? "page" : undefined}>
            {officeInfo(id).label}
          </Link>)}
        </nav>
        <ExecutionPolicyPanel key={team} team={team} scope="team"/>
        {team !== "hq" && <TeamServicePolicy key={"services:"+team} team={team} admin/>}
      </div>}

      {tab === "requests" && <Panel title="연결 요청함">
        <div className="stack">
          <p className="muted">{sharePreview ? "공유 데모의 요청과 처리 결과는 이 브라우저에 저장됩니다." : "팀에서 보낸 요청을 검토하고 처리 결과를 팀 연결 센터에 돌려보냅니다."}</p>
          {requestError && <p role="alert">{requestError}</p>}
          {requests.length === 0 && !requestError && <p>접수된 연결 요청이 없어요.</p>}
          <ul className="stack">
            {requests.map(request => <li key={request.team + ":" + request.service} className="between" style={{flexWrap:"wrap", gap:12}}>
              <span><b>{connectionServices[request.service]}</b> · {request.teamName}<br />
                <small>{requestStatusLabel[request.status]}</small></span>
              <span className="pxw-row">
                {request.status === "pending" ? <>
                  <button type="button" className="btn-s" disabled={reviewing}
                    onClick={() => void change({action:"review",team:request.team,service:request.service,status:"rejected"})}>반려</button>
                  <button type="button" className="btn-s primary" disabled={reviewing}
                    onClick={() => void change({action:"review",team:request.team,service:request.service,status:"approved"})}>승인</button>
                </> : request.status === "approved" && <>
                  <Link className="btn-s" href={"/connections?team="+encodeURIComponent(request.team)}>계정 연결 설정</Link>
                  <Link className="btn-s" href={"/teams?team=" + encodeURIComponent(request.team)+"#team-widget-permissions"}>팀 권한 설정</Link>
                </>}
              </span>
            </li>)}
          </ul>
        </div>
      </Panel>}

      {tab === "management" && <ConnectionManager admin key={team} team={team}/>}
    </div>
  );
}

export default function ConnectionsPage() {
  return (
    <Suspense fallback={null}>
      <Connections />
    </Suspense>
  );
}
