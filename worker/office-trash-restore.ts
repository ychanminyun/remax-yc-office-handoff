import { publicRooms } from "../app/street/district";
import { officeLayout } from "../workspace/office-floor-snapshot";
import { staffDepartments } from "../workspace/office-staff";
import type { ServerRestore, TrashItem } from "../workspace/office-trash";
import { readOfficeFloor } from "./office-floor-snapshot";
import type { Database, Statement } from "./team-registry";

export const liveTrash = "EXISTS(SELECT 1 FROM office_trash WHERE id=? AND purge_at>?)";

export async function restoreSnapshot(db: Database, item: TrashItem, snapshot: ServerRestore, now: number): Promise<Statement[]> {
  const { id, team, title } = item;
  if (snapshot.type === "room" || snapshot.type === "agent") {
    const floor = await readOfficeFloor(db, team);
    if (!floor?.revision) return [];
    let rooms = floor.rooms;
    if (snapshot.type === "room") {
      if (rooms.some(room => room.id === snapshot.room.id)) return [];
      const room = snapshot.room;
      const overlaps = rooms.some(other => room.x < other.x + other.w && other.x < room.x + room.w
        && room.y < other.y + other.h && other.y < room.y + room.h);
      rooms = [...rooms, overlaps ? { ...room, y: Math.max(...rooms.map(other => other.y + other.h)) + 1 } : room];
    } else {
      if (!rooms.some(room => room.id === snapshot.roomId)
        || rooms.some(room => room.agents.some(agent => agent.id === snapshot.agent.id))) return [];
      rooms = rooms.map(room => room.id === snapshot.roomId ? { ...room, agents: [...room.agents, snapshot.agent] } : room);
    }
    const staff = staffDepartments(rooms);
    const revision = crypto.randomUUID();
    const projection = (table: string, column: string, value: unknown) => db.prepare(
      `INSERT INTO ${table} SELECT ?,? WHERE EXISTS(SELECT 1 FROM office_floor_snapshot WHERE team=? AND revision=?)
       ON CONFLICT(team) DO UPDATE SET ${column}=excluded.${column}`,
    ).bind(team, JSON.stringify(value), team, revision);
    return [
      db.prepare(`UPDATE office_floor_snapshot SET rooms=?,revision=? WHERE team=? AND revision=? AND ${liveTrash} RETURNING revision`)
        .bind(JSON.stringify(officeLayout(rooms)), revision, team, floor.revision, id, now),
      db.prepare("DELETE FROM office_trash WHERE id=? AND changes()=1").bind(id),
      projection("office_geometry", "rooms", publicRooms(rooms)),
      projection("office_staff_directory", "departments", staff),
      projection("office_prompt_department_layout", "departments", staff.map(({ id, name }) => ({ id, name }))),
      projection("office_agent_roster", "agents", staff.flatMap(room => room.agents.map(({ id, name }) => ({ id, name })))),
    ];
  }
  const insert = (table: string, fields: string, values: (string | number)[]) => db.prepare(
    `INSERT INTO ${table}(${fields}) SELECT ${values.map(() => "?").join(",")} WHERE ${liveTrash} ON CONFLICT DO NOTHING RETURNING 1`,
  ).bind(...values, id, now);
  let restored: Statement;
  switch (snapshot.type) {
    case "canvas":
      restored = insert("canvas_work", "id,revision,body", [snapshot.id, snapshot.revision + 1,
        JSON.stringify({ ...snapshot.body, revision: snapshot.revision + 1 })]);
      break;
    case "event":
      restored = insert("office_events", "id,team,owner,creator,title,starts_at,private",
        [snapshot.id, team, snapshot.owner, snapshot.creator, title, snapshot.startsAt, snapshot.private]);
      break;
    case "attendance":
      restored = insert("office_attendance", "team,scope,target,slot,value",
        [team, snapshot.scope, snapshot.target, snapshot.slot, snapshot.value]);
      break;
    case "tool":
      restored = insert("office_tools", "id,team,owner,owner_name,agent,agent_name,service,provider,plugin,state,access,updated_at,version",
        [snapshot.id, team, snapshot.owner, snapshot.owner_name, snapshot.agent, snapshot.agent_name, snapshot.service,
          snapshot.provider, snapshot.plugin, snapshot.state, snapshot.access, now, snapshot.version + 1]);
      break;
  }
  const changes: Statement[] = [restored];
  if (snapshot.type === "canvas") {
    const eventId = crypto.randomUUID();
    changes.push(db.prepare("INSERT INTO canvas_events(id,body) SELECT ?,? WHERE changes()=1")
      .bind(eventId, JSON.stringify({ id: eventId, at: now, text: title + " · 복구" })));
  }
  changes.push(db.prepare("DELETE FROM office_trash WHERE id=? AND changes()=1").bind(id));
  return changes;
}
