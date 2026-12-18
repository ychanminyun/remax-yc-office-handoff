"use client";

import { officeInfo } from "../../workspace/team-directory";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { isContentTeam, TEAM_NEW_TASK, TEAM_PENDING_APPROVALS } from "../street/district";
import { agentStatus,  useOrg } from "../../workspace/org";
import { Crumbs, StatusChip } from "../../workspace/org-ui";
import { useTeam } from "../../workspace/team";
import { TeamOfficeBoard } from "../../workspace/team-board";
import { OfficeProvider } from "../../workspace/store";
import { PageHead } from "../../workspace/ui";

export default function TeamBoardPage() {
  const { team, q } = useTeam();
  const params = useSearchParams();
  const { state: org, agent } = useOrg();
  const a = agent(officeInfo(team).agentId);
  if (!a) return null;
  const contentTeam = isContentTeam(team);
  return (
    <OfficeProvider runMockWorker={false}>
      <div className="page">
        <TeamOfficeBoard
          team={team}
          heroActions={contentTeam && <>
            <Link href={q ? "/queue?new=1&agent="+encodeURIComponent(officeInfo(team).agentId) : TEAM_NEW_TASK} className="btn-s primary">+ 새 업무 요청</Link>
            <Link href={TEAM_PENDING_APPROVALS + (q ? "&" + q.slice(1) : "")} className="btn-s">승인 대기</Link>
          </>}
          head={
            <>
              {params.get("blocked") && (
                <p className="banner warn" role="alert">
                  그 화면은 관리자만 볼 수 있어요. 팀 화면으로 돌아왔어요.
                </p>
              )}
              {!contentTeam && <>
                <Crumbs items={[{ label: a.name }]} />
                <PageHead title={<span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>
                  {a.name} <StatusChip status={agentStatus(org, a.id)} />
                </span>}>
                  <Link href={`/team/detail${q}`} className="btn-s primary">상세 보기</Link>
                </PageHead>
              </>}
              <p className="muted">
                {a.role} · 팀 {a.members.length}명
              </p>
            </>
          }
        />
      </div>
    </OfficeProvider>
  );
}
