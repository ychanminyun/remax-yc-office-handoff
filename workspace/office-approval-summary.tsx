"use client";

import Link from "next/link";
import { approvalRefreshMs, approvalInboxes, type ApprovalInbox, type ApprovalList } from "./approval-requests";
import { useApprovalItems } from "./approvals";
import type { OfficeId } from "./team-directory";
import { useManagementData } from "./use-office-management";
import { Panel } from "./ui";

export function useOfficeApprovalSummary(team: OfficeId, admin: boolean) {
  const scope = team === "hq" && admin ? "all" : team;
  const requests = useManagementData<ApprovalList>("approval-requests", { team: scope, status: "pending", inbox: "agent", offset:"0" }, true, approvalRefreshMs);
  const agentRequests = requests.data;
  const { data: humanRequests } = useManagementData<ApprovalList>("approval-requests", { team: scope, status: "pending", inbox: "human" });
  const approvals = useApprovalItems(team);
  const pending = approvals.filter(item => item.status === "pending");
  const approved = approvals.filter(item => item.status === "approved" || item.status === "toPublish" || item.status === "archived");
  const agentWaiting = agentRequests?.items ?? [];
  const agentTitle = agentWaiting[0]?.title ?? pending[0]?.title;
  const humanTitle = humanRequests?.items[0]?.title;
  const agentCount = (agentRequests?.total ?? 0) + pending.length;
  const humanCount = humanRequests?.total ?? 0;
  function inboxHref(inbox: ApprovalInbox) {
    const params = new URLSearchParams({ inbox });
    if (admin && team !== "hq") params.set("team", team);
    if (!admin) params.set("as", team);
    return (admin ? "/reviews?" : "/team/approvals?") + params;
  }
  return { requests, pending, approved, agentWaiting, agentTitle, humanTitle, agentCount, humanCount, inboxHref };
}

export type OfficeApprovalSummary = ReturnType<typeof useOfficeApprovalSummary>;

export function OfficeApprovalPanels({ summary }: { summary: OfficeApprovalSummary }) {
  const { agentCount, humanCount, agentTitle, humanTitle, agentWaiting, inboxHref } = summary;
  return <>
    <ApprovalPanel inbox="agent" count={agentCount} title={agentTitle}
      titles={[...agentWaiting, ...summary.pending].map(item => item.title)}
      detail={agentWaiting[0]?.humanDecision} href={inboxHref("agent")}/>
    <ApprovalPanel inbox="human" count={humanCount} title={humanTitle} href={inboxHref("human")}/>
  </>;
}

function ApprovalPanel({ inbox, count, title, titles, detail, href }: {
  inbox: ApprovalInbox; count: number; title?: string; titles?: string[]; detail?: string; href: string;
}) {
  return <Panel title={approvalInboxes[inbox]} className="od-approval-panel">
    <span className={`badge ${count ? "tone-warn" : ""}`}>결재 대기 {count}건</span>
    {titles && titles.length > 1
      ? <ol className="approval-preview">{titles.map((label,index) => <li key={index}>{label}</li>)}</ol>
      : <h3>{title ?? "대기 중인 안건이 없어요."}</h3>}
    {detail && <p>{detail}</p>}
    <Link className="btn-s primary" href={href}>결재함 열기</Link>
  </Panel>;
}
