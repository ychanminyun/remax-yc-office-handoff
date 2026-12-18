import { DESK_LABEL, type DeskStatus, type Room } from "./team-floor";

type StaffAgent = {
  id: string;
  name: string;
  role: string;
  status: DeskStatus | null;
  lead: boolean;
  currentWork: string;
};

type StaffDepartment = {
  id: string;
  name: string;
  stage: number | null;
  final: boolean;
  hidden: boolean;
  agents: StaffAgent[];
};

export type OfficeStaff = { departments: StaffDepartment[]; unassigned: StaffAgent[] };

export function staffDepartments(rooms: Room[]): StaffDepartment[] {
  return rooms.filter(room => room.kind === "desks").map((room, index) => ({
    id: room.id,
    name: room.name.trim().slice(0, 120) || room.id,
    stage: room.stage && room.stage > 0 ? room.stage : index + 1,
    final: Boolean(room.final),
    hidden: Boolean(room.hidden),
    agents: room.agents.map(agent => ({
      id: agent.id,
      name: agent.name.trim().slice(0, 120) || agent.id,
      role: (agent.role ?? "").slice(0, 500),
      status: agent.status,
      lead: Boolean(agent.lead),
      currentWork: (agent.log ?? "").slice(0, 2000),
    })),
  }));
}

export function parseStaffDepartments(value: unknown): StaffDepartment[] | null {
  if (!Array.isArray(value) || value.length > 300) return null;
  const id = (item: unknown) => typeof item === "string" && /^[\w-]{1,120}$/.test(item);
  const text = (item: unknown, max: number) => typeof item === "string" && item.length <= max;
  const rooms: StaffDepartment[] = [];
  const roomIds = new Set<string>();
  const agentIds = new Set<string>();
  for (const room of value) {
    if (!room || !id(room.id) || roomIds.has(room.id) || !text(room.name, 120) || !room.name.trim()
      || !Number.isSafeInteger(room.stage) || room.stage < 1 || typeof room.final !== "boolean"
      || typeof room.hidden !== "boolean" || !Array.isArray(room.agents)) return null;
    roomIds.add(room.id);
    const agents: StaffAgent[] = [];
    for (const agent of room.agents) {
      if (!agent || !id(agent.id) || agentIds.has(agent.id) || !text(agent.name, 120) || !agent.name.trim()
        || !text(agent.role, 500) || !text(agent.currentWork, 2000)
        || typeof agent.status !== "string" || !Object.hasOwn(DESK_LABEL, agent.status) || typeof agent.lead !== "boolean") return null;
      agentIds.add(agent.id);
      agents.push({ id: agent.id, name: agent.name, role: agent.role, status: agent.status, lead: agent.lead, currentWork: agent.currentWork });
    }
    rooms.push({ id: room.id, name: room.name, stage: room.stage, final: room.final, hidden: room.hidden, agents });
  }
  return rooms;
}
