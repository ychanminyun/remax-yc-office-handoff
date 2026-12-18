"use client";

import { OfficeCalendars } from "../../../workspace/office-calendars";
import { PublishingCalendar } from "../../../workspace/publishing-calendar";
import { OfficeProvider } from "../../../workspace/store";
import { TEAM_FLOOR, withScheduleRoom } from "../../../workspace/team-floor";
import { useTeam } from "../../../workspace/team";
import { TeamDetailView } from "../detail/view";

export default function TeamPage() {
  const {team}=useTeam();
  return <>
    <div className="page">
      {team === "yt" || team === "kr" ? <OfficeProvider runMockWorker={false}>
        <PublishingCalendar key={team} team={team} admin={false} rooms={withScheduleRoom(TEAM_FLOOR[team])} schedulePage/>
      </OfficeProvider> : <OfficeCalendars team={team}/>}
    </div>
    <TeamDetailView tab="schedule" />
  </>;
}
