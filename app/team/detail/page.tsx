"use client";

import { useSearchParams } from "next/navigation";
import { isContentTeam } from "../../street/district";
import { useTeam } from "../../../workspace/team";
import { TEAM_TABS, TeamDetailView, TeamWorkRedirect, type TeamTab } from "./view";

// 예전 주소(/team/detail?tab=tasks)도 그대로 열리게 남겨둬요.
export default function TeamDetailPage() {
  const params = useSearchParams();
  const { team } = useTeam();
  const tab = (TEAM_TABS.find((t) => t.k === params.get("tab"))?.k ?? "overview") as TeamTab;
  if (isContentTeam(team)) return <TeamWorkRedirect tab={tab}/>;
  return <TeamDetailView tab={tab} />;
}
