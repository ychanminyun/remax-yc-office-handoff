import { validPolicy, standardPolicy } from "../workspace/execution-policy";
import { readOfficeFloor } from "./office-floor-snapshot";
import { withScheduleRoom, type Room } from "../workspace/team-floor";
import { officeLayout, validRoomContext } from "../workspace/office-floor-snapshot";
import { manualOf, skillsOf } from "../workspace/agent-capabilities";
import { parseAgentContext } from "../workspace/agent-context";
import { validGrants } from "../workspace/agent-access";
import { staffDepartments } from "../workspace/office-staff";

type Rows = Record<string, Record<string,unknown>[]>;
const identity = (team:unknown,agent:unknown) => JSON.stringify([team,agent]);
async function completeSettings(db: Database, rows: Rows) {
  const generated: string[] = [];
  const profiles = new Set(rows.office_agent_profiles.map(r=>identity(r.team,r.agent)));
  const grants = new Set(rows.office_access.map(r=>identity(r.team,r.agent)));
  for (const {id} of rows.office_teams) {
    const team = String(id);
    if(!rows.office_execution_policy.some(r=>r.team===team)) rows.office_execution_policy.push({team,owner:"",policy:JSON.stringify(standardPolicy),version:1});
    const floor = await readOfficeFloor(db,team);
    if (!floor) throw Error("Missing office");
    const rooms = withScheduleRoom(floor.rooms);
    const layout = officeLayout(rooms);
    const existing = rows.office_floor_snapshot.find(row=>row.team===team);
    if ((existing?.revision ?? "") !== floor.revision) throw Error("Office changed during export");
    for (const [i,room] of rooms.entries()) {
      for (const [j,a] of room.agents.entries()) {
        const key = identity(team,a.id);
        layout[i].agents[j].ai = a.ai ?? "auto";
        if (!profiles.has(key)) {
          const profile = {memory:a.memory ?? "",manual:manualOf(a,room),skills:skillsOf(a),plugins:a.plugins ?? []};
          rows.office_agent_profiles.push({team,agent:a.id,version:1,profile:JSON.stringify(profile)});
          generated.push(key);
          profiles.add(key);
        }
        if (!grants.has(key)) {
          rows.office_access.push({team,agent:a.id,version:1,grants:"[]"});
          grants.add(key);
        }
      }
    }
    const serialized = JSON.stringify(layout);
    if (existing) existing.rooms = serialized;
    else rows.office_floor_snapshot.push({team,rooms:serialized,revision:crypto.randomUUID()});
    syncDirectory(rows,team,rooms);
  }
  for (const [table,records] of Object.entries(rows)) {
    const keys = Object.keys(tables[table].columns).slice(0,tables[table].key);
    records.sort((a,b)=>{for(const k of keys)if(a[k]!==b[k])return String(a[k])<String(b[k])?-1:1;return 0;});
  }
  return generated;
}

// These three directory views derive from the same floor revision as the layout save.
function syncDirectory(rows:Rows, team:string, rooms:Room[]) {
  const departments = staffDepartments(rooms);
  const set = (table:string,column:string,value:unknown) => {
    const record = rows[table].find(r=>r.team===team);
    if (record) record[column]=JSON.stringify(value);
    else rows[table].push({team,[column]:JSON.stringify(value)});
  };
  set("office_staff_directory","departments",departments);
  set("office_agent_roster","agents",departments.flatMap(d=>d.agents.map(({id,name})=>({id,name}))));
  set("office_prompt_department_layout","departments",departments.map(({id,name})=>({id,name})));
}

function complete(rows:Rows) {
  try {
    if (!rows.office_execution_policy.every(r=>r.owner==="" && validPolicy(JSON.parse(String(r.policy))))) return false;
    const profiles = new Set(rows.office_agent_profiles.map(r=>{
      if (!parseAgentContext(JSON.parse(String(r.profile)))) throw Error();
      return identity(r.team,r.agent);
    }));
    const grants = new Set(rows.office_access.map(r=>{
      if (!validGrants(JSON.parse(String(r.grants)))) throw Error();
      return identity(r.team,r.agent);
    }));
    const teams = new Set(rows.office_teams.map(t=>t.id));
    if (!teams.size || rows.office_floor_snapshot.length !== teams.size) return false;
    for (const {team,rooms} of rows.office_floor_snapshot) {
      if (!teams.delete(team)) return false;
      const floor:Room[] = JSON.parse(String(rooms));
      const ids = new Set<string>();
      for (const room of floor) {
        if (!validRoomContext(room)) return false;
        for (const a of room.agents) {
          const key = identity(team,a.id);
          if (!a.id || ids.has(a.id) || !profiles.has(key) || !grants.has(key) ||
              !["auto","claude","chatgpt"].includes(a.ai ?? "")) return false;
          ids.add(a.id);
        }
      }
    }
    return !teams.size;
  } catch { return false; }
}
import type { Database } from "./team-registry";

type ColumnType = "text" | "integer";
type Table = { key: number; columns: Record<string, ColumnType> };

// The allowlist contains settings only. Local connector registrations are tied to the
// original account and device and must be created again on the destination.
const tables: Record<string, Table> = {
  office_profile_recovery: {key:2,columns:{team:"text",fingerprint:"text",settings:"text",created:"integer"}},
  office_buildings: { key: 1, columns: { id: "text", name: "text", color: "text" } },
  office_teams: { key: 1, columns: { id: "text", name: "text", template: "text", config: "text", permissions: "text" } },
  office_occupancy: { key: 1, columns: { team: "text", building: "text" } },
  office_floor_snapshot: { key: 1, columns: { team: "text", rooms: "text", revision: "text" } },
  office_geometry: { key: 1, columns: { team: "text", rooms: "text" } },
  office_floor_display_names: { key: 1, columns: { team: "text", name: "text" } },
  office_execution_policy: { key:2, columns:{team:"text",owner:"text",policy:"text",version:"integer"} },
  office_attendance: { key:4, columns:{team:"text",scope:"text",target:"text",slot:"text",value:"text"} },
  office_tools: { key: 1, columns: { id:"text",team:"text",agent:"text",agent_name:"text",service:"text",provider:"text",plugin:"text",access:"text",updated_at:"integer",version:"integer" } },
  office_prompt_departments: { key: 2, columns: {team:"text",id:"text",name:"text"} },
  office_prompt_department_layout: { key: 1, columns: { team: "text", departments: "text" } },
  office_staff_directory: { key: 1, columns: { team: "text", departments: "text" } },
  office_agent_roster: { key: 1, columns: { team: "text", agents: "text" } },
  office_agent_profiles: { key: 2, columns: { team: "text", agent: "text", profile: "text", version: "integer" } },
  office_access: { key: 2, columns: { team: "text", agent: "text", grants: "text", version: "integer" } },
};
const format = "yc-office-settings/v2";
const maxBytes = 12_000_000;
const headers = { "Cache-Control": "private, no-store" };

export async function officeHandoff(req: Request, db: Database, allowImport: boolean) {
  if (req.method === "GET") {
    const entries = Object.entries(tables);
    const snapshot = await db.batch(entries.map(([table, spec]) =>
      db.prepare(`SELECT ${Object.keys(spec.columns).join(",")} FROM ${table} ${table==="office_execution_policy" ? "WHERE owner=''" : table==="office_attendance" ? "WHERE slot<>'manual'" : table==="office_tools" ? "WHERE agent<>''" : ""} ORDER BY ${Object.keys(spec.columns).slice(0, spec.key).join(",")}`),
    )) as { results: Record<string, unknown>[] }[];
    const rows = Object.fromEntries(entries.map(([table], index) => [table, snapshot[index].results]));
    const generated = await completeSettings(db,rows);
    if (!complete(rows)) return Response.json({error:"직원 정보가 일치하지 않습니다."},{status:409,headers});
    const payload = JSON.stringify({format,tables:rows,generated});
    if (new TextEncoder().encode(payload).length > maxBytes) return new Response(null,{status:413,headers});
    return new Response(payload, { headers: { "Content-Type":"application/json", ...headers, "Content-Disposition": 'attachment; filename="yc-office-settings.private.json"' } });
  }
  if (req.method !== "POST" || !allowImport) return new Response(null, { status: 405, headers });
  const contentLength = Number(req.headers.get("Content-Length") ?? 0);
  const invalid = () => Response.json({ error: "설정 백업 파일을 확인해 주세요." }, { status: 400, headers });
  if (contentLength > maxBytes || !req.body) return invalid();
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let data = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return invalid(); }
    data += decoder.decode(value, { stream: true });
  }
  data += decoder.decode();
  let imported: { format?: unknown; tables?: Record<string, unknown> } | null;
  try { imported = JSON.parse(data); }
  catch { return invalid(); }
  if(imported?.tables && typeof imported.tables==="object") imported.tables.office_profile_recovery ??= [];
  const legacy = imported?.format === "yc-office-settings/v1";
  if (legacy && imported?.tables && typeof imported.tables==="object") {
    for (const key of ["office_execution_policy","office_attendance","office_tools","office_prompt_departments","office_prompt_department_layout"]) imported.tables[key] ??= [];
  }
  if ((!legacy && imported?.format !== format) || !imported || !imported.tables ||
      Object.keys(imported.tables).length !== Object.keys(tables).length) return invalid();

  if (!legacy) {
    const data=imported.tables as Rows;
    if (!complete(data)) return invalid();
    try {
      for(const row of data.office_floor_snapshot) syncDirectory(data,String(row.team),JSON.parse(String(row.rooms)));
    } catch { return invalid(); }
  }
  const writes = [];
  const counts: Record<string, number> = {};
  for (const [table, spec] of Object.entries(tables)) {
    const rows = imported.tables[table];
    if (!Array.isArray(rows) || rows.length > 1000) return invalid();
    const columns = Object.keys(spec.columns);
    const key = columns.slice(0, spec.key);
    const seen = new Set<string>();
    counts[table] = rows.length;
    const assignments = columns.slice(spec.key).map(column => `${column}=excluded.${column}`);
    if (table==="office_tools") assignments.push("state='expired'","owner='migration'","owner_name='관리자'");
    const query = `INSERT INTO ${table}(${columns.join(",")}${table==="office_tools"?",state,owner,owner_name":""}) VALUES(${columns.map(() => "?").join(",")}${table==="office_tools"?",'expired','migration','관리자'":""})
      ON CONFLICT(${key.join(",")}) DO UPDATE SET ${assignments.join(",")}`;
    for (const row of rows) {
      if (!row || typeof row !== "object" || Object.keys(row).length !== columns.length ||
          !columns.every(column => Object.hasOwn(row, column) && (spec.columns[column] === "text"
            ? typeof row[column] === "string" && !row[column].includes("\u0000")
            : Number.isSafeInteger(row[column]) && row[column] > 0))) return invalid();
      if (table==="office_execution_policy" && row.owner!=="") return invalid();
      if (table==="office_tools" && (!row.agent || !["claude","codex","web"].includes(row.provider) || !["none","read","write"].includes(row.access))) return invalid();
      const identity = JSON.stringify(key.map(column => row[column]));
      if (seen.has(identity)) return invalid();
      seen.add(identity);
      writes.push(db.prepare(query).bind(...columns.map(column => row[column])));
    }
  }

  if (!writes.length) return invalid();
  try { await db.batch(writes); }
  catch { return Response.json({ error: "설정 백업을 적용하지 못했어요." }, { status: 409, headers }); }
  return Response.json({ imported: counts }, { headers });
}
