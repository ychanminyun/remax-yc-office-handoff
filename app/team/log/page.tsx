"use client";

import { JobHistory } from "../../../workspace/job-history";
import { useTeam } from "../../../workspace/team";
import { isContentTeam } from "../../street/district";
import { TeamDetailView, TeamWorkRedirect } from "../detail/view";

export default function TeamPage() {
  const {team}=useTeam();
  if (isContentTeam(team)) return <TeamWorkRedirect tab="log"/>;
  return <><div className="page"><JobHistory key={team} team={team}/></div><TeamDetailView tab="log" /></>;
}
