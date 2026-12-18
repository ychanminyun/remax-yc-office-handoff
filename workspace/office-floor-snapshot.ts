import type { FloorAgent, Room } from "./team-floor";

export type OfficeFloorSnapshot = { rooms: Room[]; revision: string; legacy: boolean };

export function sharedFloor(rooms: Room[]): Room[] {
  return rooms.map(({ id, name, kind, icon, floor, x, y, w, h, hidden, sub, desc, stage, final, approvals, tag, agents }) => ({
    id, name, kind, icon, floor, x, y, w, h, hidden, sub, desc, stage, final, approvals, tag,
    agents: agents.map(({ id, name, color, deskColor, look, lead, role, log, status, last, next, ai }) => ({
      id, name, color, deskColor, look, lead, role, log, status, last, next, ai,
    })),
  }));
}

export function withLocalFloorContext(rooms: Room[], previous: Room[]): Room[] {
  const oldRooms = new Map(previous.map(room => [room.id, room]));
  const oldAgents = new Map(previous.flatMap(room => room.agents.map(agent => [agent.id, agent] as const)));
  return rooms.map(room => {
    const old = oldRooms.get(room.id);
    return {
      ...room, memory: room.memory ?? old?.memory, rules: room.rules ?? old?.rules,
      agents: room.agents.map(agent => withAgentContext(agent, oldAgents.get(agent.id))),
    };
  });
}

function withAgentContext(agent: FloorAgent, old?: FloorAgent): FloorAgent {
  if (!old) return agent;
  const { line, memory, manual, skills, plugins, taskTools } = old;
  return { ...agent, line, memory, manual, skills, plugins, taskTools: old.log === agent.log ? taskTools : undefined };
}

/** For the authenticated office only. Street and public views use sharedFloor. */
export function officeLayout(rooms: Room[]) {
  return sharedFloor(rooms).map((room,i) => ({...room, rules:rooms[i].rules, memory:rooms[i].memory}));
}
export function validRoomContext(room: Room) {
  return (room.rules === undefined || (typeof room.rules === "string" && room.rules.length <= 24000)) &&
    (room.memory === undefined || (Array.isArray(room.memory) && room.memory.every(v => typeof v === "string") && JSON.stringify(room.memory).length <= 64000));
}
