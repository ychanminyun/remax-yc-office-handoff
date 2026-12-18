import type { PublicRoom } from "../app/street/district";
import type { OfficeFloorSnapshot } from "../workspace/office-floor-snapshot";
import { readOfficeStaff } from "./office-staff";
import { newOfficeFloor, TEAM_FLOOR, type Room } from "../workspace/team-floor";
import type { Database } from "./team-registry";

export async function readOfficeFloor(db: Database, team: string): Promise<OfficeFloorSnapshot | null> {
  const row = await db.prepare(`SELECT t.template,t.config,g.rooms AS geometry,f.rooms,f.revision
    FROM office_teams t LEFT JOIN office_geometry g ON g.team=t.id
    LEFT JOIN office_floor_snapshot f ON f.team=t.id WHERE t.id=?`).bind(team).first<{
    template: "yt" | "kr"; config: string; geometry: string | null; rooms: string | null; revision: string | null;
  }>();
  if (!row) return null;
  if (row.rooms && row.revision) return { rooms: JSON.parse(row.rooms) as Room[], revision: row.revision, legacy: false };

  const floor = (JSON.parse(row.config) as { floor?: Room[] }).floor
    ?? (team === "hq" || team === "yt" || team === "kr" ? TEAM_FLOOR[team] : newOfficeFloor());
  if (!row.geometry) return { rooms: floor, revision: "", legacy: true };

  const staff = await readOfficeStaff(db, team);
  if (!staff) return { rooms: floor, revision: "", legacy: true };
  const geometry = JSON.parse(row.geometry) as PublicRoom[];
  const defaults = new Map(floor.map(room => [room.id, room]));
  const people = new Map(floor.flatMap(room => room.agents.map(agent => [agent.id, agent] as const)));
  const desks = geometry.filter(room => room.kind === "desks");
  const common = geometry.filter(room => room.kind !== "desks");
  const commonLabels = { meeting: "대표실", conference: "회의실", lounge: "라운지", shared: "공용 공간" } as const;
  const commonIds = { meeting: "boss", conference: "meeting", lounge: "lounge", shared: "shared" } as const;
  const matched = new Set<string>();
  const rooms = common.map((geo, index) => {
    const original = floor.find(room => room.kind === geo.kind && !matched.has(room.id));
    if (original) matched.add(original.id);
    const kind = geo.kind as keyof typeof commonLabels;
    return {
      id: original?.id ?? `${commonIds[kind]}-${index}`,
      name: commonLabels[kind], sub: "", desc: "", ...original, ...geo, agents: original?.agents ?? [],
    };
  });
  staff.departments.forEach((department, index) => {
    const original = defaults.get(department.id);
    const geo = desks.at(index);
    const agents = department.agents.map((agent, position) => ({
      last: "—", next: "", ...people.get(agent.id), ...agent,
      color: geo?.agents[position]?.color ?? people.get(agent.id)?.color ?? "#64748b",
      status: agent.status ?? "idle" as const, log: agent.currentWork,
    }));
    const position = geo ?? original ?? { x: index % 4 * 3, y: 7 + Math.floor(index / 4) * 6, w: 3, h: 6, floor: "#f7f5ee" };
    rooms.push({
      sub: "", desc: "", ...original, ...position, kind: "desks", id: department.id, name: department.name,
      hidden: department.hidden, stage: department.stage ?? undefined, final: department.final, agents,
    });
  });
  if (staff.unassigned.length) {
    rooms.push({
      id: "legacy-unassigned", name: "미분류 에이전트", kind: "desks", floor: "#f7f5ee", sub: "", desc: "",
      x: 0, y: Math.max(0, ...rooms.map(room => room.y + room.h)), w: 3, h: 6,
      agents: staff.unassigned.map(agent => ({
        last: "—", next: "", color: "#64748b", ...people.get(agent.id), ...agent,
        status: agent.status ?? "idle" as const, log: agent.currentWork,
      })),
    });
  }
  return { rooms, revision: "", legacy: true };
}
