import type { PublicRoom } from "../app/street/district";
import { newOfficeFloor, TEAM_FLOOR, withScheduleRoom, type Room } from "../workspace/team-floor";
import { staffDepartments, type OfficeStaff } from "../workspace/office-staff";
import type { Database } from "./team-registry";

type NameRecord = { id: string; name: string };

export async function readOfficeStaff(db: Database, team: string): Promise<OfficeStaff | null> {
  const row = await db.prepare(`SELECT t.template,t.config,s.departments,d.departments AS legacyDepartments,
    a.agents,g.rooms FROM office_teams t
    LEFT JOIN office_staff_directory s ON s.team=t.id
    LEFT JOIN office_prompt_department_layout d ON d.team=t.id
    LEFT JOIN office_agent_roster a ON a.team=t.id
    LEFT JOIN office_geometry g ON g.team=t.id WHERE t.id=?`).bind(team).first<{
    template: "yt" | "kr"; config: string; departments: string | null; legacyDepartments: string | null;
    agents: string | null; rooms: string | null;
  }>();
  if (!row) return null;
  const schedule = staffDepartments(withScheduleRoom([]))[0];
  const addSchedule = (list:OfficeStaff["departments"])=>list.some(room=>room.id===schedule.id)?list:[...list,schedule];
  if (row.departments !== null) return { departments: addSchedule(JSON.parse(row.departments)), unassigned: [] };

  const config = JSON.parse(row.config) as { floor?: Room[] };
  const floor = config.floor ?? (team === "hq" || team === "yt" || team === "kr" ? TEAM_FLOOR[team] : newOfficeFloor());
  const template = staffDepartments(floor);
  if (row.legacyDepartments === null && row.agents === null) {
    return { departments: addSchedule(template), unassigned: [] };
  }

  const names: NameRecord[] = row.legacyDepartments ? JSON.parse(row.legacyDepartments) : template;
  const namesById = new Map(template.flatMap(room => room.agents.map(agent => [agent.id, agent] as const)));
  const legacyAgents: NameRecord[] = row.agents ? JSON.parse(row.agents) : [];
  const agents = legacyAgents.map(agent => ({
    role: "", lead: false, currentWork: "", status: null,
    ...namesById.get(agent.id), id: agent.id, name: agent.name,
  }));
  const geometry = ((row.rooms ? JSON.parse(row.rooms) : []) as PublicRoom[]).filter(room => room.kind === "desks");
  // The previous writer stored the department list, geometry and agents in layout order in one batch.
  const aligned = row.agents !== null && row.legacyDepartments !== null && geometry.length === names.length
    && geometry.reduce((count, room) => count + room.agents.length, 0) === agents.length;
  let offset = 0;
  const departments = names.map((room, index) => {
    const authored = template.find(item => item.id === room.id);
    const saved = aligned ? geometry[index] : null;
    const members = saved
      ? agents.slice(offset, offset + saved.agents.length).map((agent, position) => ({ ...agent, status: saved.agents[position].status }))
      : row.agents === null ? authored?.agents ?? [] : [];
    offset += members.length;
    return { id: room.id, name: room.name, stage: authored?.stage ?? null, final: authored?.final ?? false, hidden: saved?.hidden ?? false, agents: members };
  });
  return { departments:addSchedule(departments), unassigned: aligned ? [] : agents };
}
