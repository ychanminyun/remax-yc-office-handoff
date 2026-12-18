"use client";

import Link from "next/link";
import { useAuthMe } from "../../login/auth-client";
import { approvalInboxes } from "../../../workspace/approval-requests";
import { useSearchParams } from "next/navigation";
import { ApprovalRequestList } from "../../../workspace/approval-request-ui";
import { ApprovalBox } from "../../../workspace/approvals";
import { Crumbs } from "../../../workspace/org-ui";
import { useTeam } from "../../../workspace/team";
import { useFloorRooms } from "../../../workspace/team-office";
import { PageHead } from "../../../workspace/ui";

export default function ApprovalsPage() {
  const { team, preview } = useTeam();
  const session = useAuthMe();
  const allowSubmit = (!preview && (session?.user?.teamId ?? session?.user?.role) === team) || session?.demo === team;
  const params = useSearchParams();
  const [rooms] = useFloorRooms(team);
  const inbox = params.get("inbox") === "human" ? "human" : "agent";
  const startPending = params.get("status") === "pending";
  const inboxHref = (key: keyof typeof approvalInboxes) => {
    const search = new URLSearchParams(params.toString());
    search.set("inbox", key);
    return "/team/approvals?" + search;
  };
  return (
    <div className="page">
      <Crumbs items={[{ label: approvalInboxes[inbox] }]} />
      <PageHead title="결재함">
        <nav className="row" aria-label="결재함 보기">
          {(["agent", "human"] as const).map(key => <Link key={key} href={inboxHref(key)}
            className={`btn-s ${inbox === key ? "primary" : ""}`} aria-current={inbox === key ? "page" : undefined}>{approvalInboxes[key]}</Link>)}
        </nav>
      </PageHead>
      <ApprovalRequestList key={`${team}:${inbox}:${startPending}`} team={team} inbox={inbox} allowSubmit={allowSubmit} startPending={startPending}/>
      {inbox === "agent" && <ApprovalBox key={`${team}:${params.get("room") ?? ""}`} team={team} rooms={rooms}
        startRoom={params.get("room") ?? "all"} showRequests={false}/>}
    </div>
  );
}
