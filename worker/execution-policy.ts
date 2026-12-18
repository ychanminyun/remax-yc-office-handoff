import { effectivePolicy, personalDefault, standardPolicy, validPolicy, type SavedPolicy } from "../workspace/execution-policy";
import type { Database } from "./team-registry";

export const executionSchema = [
  "CREATE TABLE IF NOT EXISTS office_execution_policy(team TEXT NOT NULL,owner TEXT NOT NULL,policy TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(team,owner))",
  "CREATE TABLE IF NOT EXISTS office_execution_owners(job_id TEXT PRIMARY KEY,owner TEXT NOT NULL,team TEXT NOT NULL)",
];

export async function readExecutionPolicy(db: Database, team: string, owner = ""): Promise<SavedPolicy> {
  const row = await db.prepare("SELECT policy,version FROM office_execution_policy WHERE team=? AND owner=?")
    .bind(team,owner).first<{ policy: string; version: number }>();
  return row ? { policy: JSON.parse(row.policy), version: row.version }
    : { policy: owner ? personalDefault : standardPolicy, version: 0 };
}

export async function readEffectivePolicy(db: Database, team: string, owner: string) {
  const [office, personal] = await Promise.all([
    readExecutionPolicy(db, team),
    readExecutionPolicy(db, team, owner),
  ]);
  return effectivePolicy(office.policy, personal.policy);
}

export async function executionPolicyApi(req: Request, db: Database, team: string,
  actor: { admin: boolean; team: string; key: string }, params: URLSearchParams) {
  const reply = (data: unknown, status = 200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
  if (params.get("scope") === "effective" && req.method === "GET" && team !== "all") {
    const office = await readExecutionPolicy(db, team);
    const personal = await readExecutionPolicy(db, actor.team, actor.key);
    return reply({ effective:effectivePolicy(office.policy,personal.policy) });
  }
  const teamSettings = params.get("scope") === "team";
  if (team === "all" || (teamSettings ? !actor.admin : team !== actor.team))
    return reply({ error: "이 설정을 변경할 권한이 없어요." },403);
  const owner = teamSettings ? "" : actor.key;
  if (req.method === "GET") return reply({
    ...await readExecutionPolicy(db, team, owner),
    effective: await readEffectivePolicy(db, team, actor.key),
  });
  if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."},405);
  const input = await req.json().catch(() => null) as Partial<SavedPolicy> | null;
  if (!input || !validPolicy(input.policy) || !Number.isSafeInteger(input.version) || input.version! < 0)
    return reply({ error: "권한 설정을 확인해 주세요." },400);
  const encoded = JSON.stringify(input.policy);
  const saved = await (input.version === 0 ?
    db.prepare("INSERT INTO office_execution_policy VALUES(?,?,?,1) ON CONFLICT DO NOTHING RETURNING version")
      .bind(team,owner,encoded) :
    db.prepare("UPDATE office_execution_policy SET policy=?,version=version+1 WHERE team=? AND owner=? AND version=? RETURNING version")
      .bind(encoded,team,owner,input.version!)).first<{version:number}>();
  if (!saved) return reply({ error: "다른 화면에서 권한이 변경됐어요. 최신 권한을 불러오세요." },409);
  return reply({ ...saved, policy:input.policy, effective:await readEffectivePolicy(db,team,actor.key) });
}

export async function collaborationAllowed(db: Database, actor: {admin:boolean;team:string;key:string}, kind: "dialogue"|"requests") {
  const [yt, kr, personal] = await Promise.all([
    readExecutionPolicy(db,"yt"), readExecutionPolicy(db,"kr"), readExecutionPolicy(db,actor.team,actor.key),
  ]);
  return yt.policy[kind] && kr.policy[kind] && personal.policy[kind];
}
