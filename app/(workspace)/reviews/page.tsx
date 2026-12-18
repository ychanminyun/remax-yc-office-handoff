"use client";

import { useSearchParams } from "next/navigation";
import type { MouseEvent } from "react";
import { isFloorId } from "../../street/district";
import { ApprovalPendingCount } from "../../../workspace/approval-pending-count";
import { approvalInboxes } from "../../../workspace/approval-requests";
import { ApprovalRequestList } from "../../../workspace/approval-request-ui";
import { ApprovalBox } from "../../../workspace/approvals";
import { useFloorRooms } from "../../../workspace/team-office";
import { useOffice } from "../../../workspace/store";
import { PageHead, Restricted } from "../../../workspace/ui";

function switchReviewTab(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const target = event.currentTarget.href;
  if (target !== window.location.href) window.history.pushState(window.history.state, "", target);
}

export default function ReviewsPage() {
  const { me } = useOffice();
  const params = useSearchParams();
  const scopedTeam = params.get("team");
  const team = isFloorId(scopedTeam) ? scopedTeam : undefined;
  const [rooms] = useFloorRooms(team ?? "hq");
  const inbox = params.get("inbox") === "human" ? "human" : "agent";
  const inboxHref = (key: keyof typeof approvalInboxes) => {
    const search = new URLSearchParams({ inbox:key });
    if (team) search.set("team", team);
    return "/reviews?" + search;
  };
  if (me.role !== "manager") return <Restricted what="승인함" />;
  return <div className="page">
    <PageHead title="승인함">
      <nav className="row" aria-label="승인함 보기">
        {(["agent", "human"] as const).map(key => <a key={key} href={inboxHref(key)} onClick={switchReviewTab}
          className={`btn-s ${inbox === key ? "primary" : ""}`} aria-current={inbox === key ? "page" : undefined}>
          {approvalInboxes[key]}{key === "human" && <ApprovalPendingCount/>}
        </a>)}
      </nav>
    </PageHead>
    {(inbox !== "agent" || team) && <ApprovalRequestList key={`${team ?? "all"}:${inbox}`} inbox={inbox} team={team} admin/>}
    {inbox === "agent" && <ApprovalBox key={team ?? "hq"} team={team ?? "hq"} rooms={rooms} showRequests={!team}/>}
  </div>;
}
