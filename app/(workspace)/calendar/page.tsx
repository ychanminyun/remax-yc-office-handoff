import { PublishingCalendar } from "../../../workspace/publishing-calendar";
import { TEAM_FLOOR } from "../../../workspace/team-floor";

export default function CalendarPage() {
  return <main className="page"><PublishingCalendar team="hq" admin rooms={TEAM_FLOOR.hq} schedulePage/></main>;
}
