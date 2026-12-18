import { isFloorId } from "../app/street/district";
import { isPromptColor, parsePromptDraft, promptExpiry, type PromptDocument } from "../workspace/prompt-documents";
import type { Database } from "./team-registry";

export const promptSchema = [
  "CREATE TABLE IF NOT EXISTS office_prompts(id TEXT PRIMARY KEY,title TEXT NOT NULL,format TEXT NOT NULL,body TEXT NOT NULL,version INTEGER NOT NULL,updated_at INTEGER NOT NULL,editor TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_prompt_library(id TEXT PRIMARY KEY,title TEXT NOT NULL,format TEXT NOT NULL,body TEXT NOT NULL,version INTEGER NOT NULL,updated_at INTEGER NOT NULL,editor TEXT NOT NULL,team TEXT NOT NULL DEFAULT '',department TEXT NOT NULL DEFAULT '',trashed_at INTEGER)",
  "CREATE TABLE IF NOT EXISTS office_prompt_departments(team TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(team,id))",
  "CREATE TABLE IF NOT EXISTS office_prompt_department_layout(team TEXT PRIMARY KEY,departments TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_prompt_library_location ON office_prompt_library(team,department,trashed_at,updated_at)",
  "INSERT OR IGNORE INTO office_prompt_library(id,title,format,body,version,updated_at,editor) SELECT id,title,format,body,version,updated_at,editor FROM office_prompts",
];

export async function ensurePromptRetention(db:Database) {
  const read=async()=>new Set((await db.prepare("PRAGMA table_info(office_prompt_library)").all<{name:string}>()).results.map(row=>row.name));
  const columns=await read();
  for(const [column,definition] of [["color","TEXT NOT NULL DEFAULT 'none'"],["purge_at","INTEGER"]]) {
    if(columns.has(column)) continue;
    try { await db.exec("ALTER TABLE office_prompt_library ADD COLUMN "+column+" "+definition); }
    catch(error) { if (!(await read()).has(column)) throw error; }
  }
  await db.exec("CREATE INDEX IF NOT EXISTS office_prompt_expiry ON office_prompt_library(purge_at) WHERE purge_at IS NOT NULL");
}

const cleanup=new WeakMap<Database,{at:number;work:Promise<void>}>();
export function purgeExpiredPrompts(db:Database,now=Date.now()) {
  const recent=cleanup.get(db);
  if(recent && now-recent.at<30_000) return recent.work;
  const work=(async()=>{
    const trash=await db.prepare("SELECT id,trashed_at AS stamped FROM office_prompt_library WHERE trashed_at IS NOT NULL AND purge_at IS NULL").all<{id:string;stamped:number}>();
    for(let i=0;i<trash.results.length;i+=50) await db.batch(trash.results.slice(i,i+50).map(row=>
      db.prepare("UPDATE office_prompt_library SET purge_at=? WHERE id=? AND trashed_at=? AND purge_at IS NULL")
        .bind(promptExpiry(row.stamped),row.id,row.stamped)));
    await db.batch([
      db.prepare("DELETE FROM office_prompts WHERE id IN (SELECT id FROM office_prompt_library WHERE purge_at<=?)").bind(now),
      db.prepare("DELETE FROM office_prompt_library WHERE purge_at<=?").bind(now),
    ]);
  })().catch(error=>{cleanup.delete(db);throw error;});
  cleanup.set(db,{at:now,work});
  return work;
}

type DepartmentName = { id: string; name: string };

export function parsePromptDepartments(value: unknown): DepartmentName[] | null {
  if (!Array.isArray(value) || value.length > 300) return null;
  const departments: DepartmentName[] = [];
  for (const item of value) {
    if (!item || typeof item.id !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(item.id)
        || typeof item.name !== "string" || !item.name.trim()) return null;
    departments.push({ id: item.id, name: item.name.trim().slice(0,120) });
  }
  return departments;
}

export const privateContentPromptOffices = "team NOT IN ('yt','kr')";

export async function officePrompts(req: Request, db: Database, admin: boolean, own: string | undefined) {
  const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  const params = new URL(req.url).searchParams;
  const team = params.get("team") ?? "";
  const department = params.get("department") ?? "";
  const trash = params.get("trash") === "1";
  if (!admin && !own) return reply({ error: "로그인이 필요해요." }, 401);
  if ((team && !isFloorId(team)) || (department && (!team || !/^[a-zA-Z0-9_-]{1,120}$/.test(department)))) {
    return reply({ error: "모음함 위치를 확인해 주세요." }, 400);
  }
  const reading=req.method==="GET";
  const all=reading && params.get("all")==="1";
  const companyAccess=own==="yt" || own==="kr";
  const accessible=!all && (team ? own===team : companyAccess);
  if (admin ? team==="yt" || team==="kr" : trash || !accessible) {
    return reply({ error: "이 모음함에 접근할 권한이 없어요." }, 403);
  }

  const now = Date.now();
  await purgeExpiredPrompts(db,now);
  const summary = "id,title,format,version,updated_at AS updatedAt,editor,color,trashed_at AS trashedAt,purge_at AS purgeAt";
  const details = summary + ",body";
  const table = "office_prompt_library";
  const location = "team=? AND department=?";
  if (reading) {
    if (all) {
      const filter=privateContentPromptOffices;
      const active=trash?"trashed_at IS NOT NULL AND purge_at>?":"trashed_at IS NULL";
      const list=await db.prepare("SELECT "+summary+",team,department,(SELECT d.name FROM office_prompt_departments d WHERE d.team=office_prompt_library.team AND d.id=office_prompt_library.department) AS departmentName FROM "+table+" WHERE "+filter+" AND "+active+" ORDER BY updated_at DESC,id")
        .bind(...(trash?[now]:[])).all();
      return reply(list.results);
    }
    if (params.get("offices")==="1") {
      if (!admin) return reply([]);
      const offices=await db.prepare("SELECT id,name FROM office_teams WHERE id NOT IN ('hq','yt','kr') ORDER BY rowid").all();
      return reply(offices.results);
    }
    if (params.get("departments") === "1" && team) {
      const { results } = await db.prepare("SELECT id,name FROM office_prompt_departments WHERE team=? ORDER BY name,id").bind(team).all<DepartmentName>();
      const layout = await db.prepare("SELECT departments FROM office_prompt_department_layout WHERE team=?").bind(team).first<{departments:string}>();
      const names = new Map(results.map(item => [item.id,item]));
      const used=await db.prepare("SELECT DISTINCT department AS id FROM office_prompt_library WHERE team=? AND department<>'' AND trashed_at IS NULL").bind(team).all<{id:string}>();
      for(const item of used.results)if(!names.has(item.id))names.set(item.id,{id:item.id,name:item.id});
      for (const item of (layout ? JSON.parse(layout.departments) as DepartmentName[] : [])) names.set(item.id,{id:item.id,name:item.name});
      return reply([...names.values()]);
    }
    const view = " WHERE " + location + (trash ? " AND trashed_at IS NOT NULL AND purge_at>?" : " AND trashed_at IS NULL");
    const scope = [team,department,...(trash?[now]:[])];
    const id = params.get("document");
    if (id) {
      const document = await db.prepare("SELECT " + details + " FROM " + table + view + " AND id=?").bind(...scope,id).first<PromptDocument>();
      return document ? reply(document) : reply({ error: "문서를 찾을 수 없어요." }, 404);
    }
    if (!admin && companyAccess && own===team && params.get("includeCompany")==="1") {
      const list=await db.prepare("SELECT "+summary+",team,department FROM "+table+
        " WHERE trashed_at IS NULL AND ((team=? AND department=?) OR (team='' AND department='')) ORDER BY updated_at DESC,id")
        .bind(team,department).all();
      return reply(list.results);
    }
    const list = await db.prepare("SELECT " + summary + " FROM " + table + view + " ORDER BY updated_at DESC,id").bind(...scope).all();
    return reply(list.results);
  }
  if (req.method !== "POST") return reply({ error: "지원하지 않는 요청이에요." }, 405);
  if (team && !await db.prepare("SELECT id FROM office_teams WHERE id=?").bind(team).first()) {
    return reply({ error: "사무실을 찾을 수 없어요." }, 404);
  }
  const text = await req.text();
  if (text.length > 1600000) return reply({ error: "문서가 너무 커요." }, 413);
  let input;
  try { input = JSON.parse(text); } catch { return reply({ error: "문서 내용을 확인해 주세요." }, 400); }
  const editor = admin ? "관리자" : own === "kr" ? "KR" : own === "yt" ? "YT" : "팀원";
  const conflict = () => reply({ error: "문서가 바뀌었어요. 목록을 새로고침한 뒤 다시 시도해 주세요." }, 409);
  if (input?.action === "trash" || input?.action === "restore" || input?.action === "purge") {
    if (!admin) return reply({ error: "관리자만 문서를 휴지통으로 이동하거나 복원할 수 있어요." }, 403);
    if (typeof input.id !== "string" || !Number.isInteger(input.version) || input.version < 1) {
      return reply({ error: "문서 버전을 확인해 주세요." }, 400);
    }
    if (input.action==="purge") {
      const constraint=" WHERE "+location+" AND id=? AND version=? AND trashed_at IS NOT NULL";
      await db.batch([
        db.prepare("DELETE FROM office_prompts WHERE id IN (SELECT id FROM "+table+constraint+")").bind(team,department,input.id,input.version),
        db.prepare("DELETE FROM "+table+constraint+" RETURNING id").bind(team,department,input.id,input.version),
      ]);
      const present=await db.prepare("SELECT id FROM "+table+" WHERE "+location+" AND id=?").bind(team,department,input.id).first();
      return present?conflict():reply({ok:true});
    }
    const trashing = input.action === "trash";
    const document = await db.prepare("UPDATE " + table + " SET trashed_at=" + (trashing ? "?" : "NULL")
      + ",purge_at=" + (trashing ? "?" : "NULL") + ",updated_at=?,version=version+1 WHERE " + location + " AND id=? AND version=? AND trashed_at IS "
      + (trashing ? "NULL" : "NOT NULL AND purge_at>?") + " RETURNING " + details)
      .bind(...(trashing ? [now,promptExpiry(now)] : []),now,team,department,input.id,input.version,...(trashing?[]:[now])).first<PromptDocument>();
    return document ? reply(document) : conflict();
  }
  if (trash || input?.action !== undefined) return reply({ error: "지원하지 않는 요청이에요." }, 400);
  const draft = parsePromptDraft(input);
  if (!draft) return reply({ error: "제목과 파일 형식, 문서 크기를 확인해 주세요." }, 400);
  const targetTeam=input.targetTeam ?? team;
  const targetDepartment=input.targetDepartment ?? department;
  if (typeof targetTeam!=="string" || typeof targetDepartment!=="string" ||
      (targetTeam && !isFloorId(targetTeam)) || (targetDepartment && (!targetTeam || !/^[a-zA-Z0-9_-]{1,120}$/.test(targetDepartment)))) {
    return reply({error:"저장할 카테고리를 확인해 주세요."},400);
  }
  if (admin ? targetTeam==="yt" || targetTeam==="kr" : targetTeam ? own!==targetTeam : !companyAccess) return reply({error:"이 카테고리에 저장할 권한이 없어요."},403);
  if (targetTeam && !await db.prepare("SELECT id FROM office_teams WHERE id=?").bind(targetTeam).first()) return reply({error:"사무실을 찾을 수 없어요."},404);
  if (targetDepartment && typeof input.departmentName === "string" && input.departmentName.trim()) {
    await db.prepare("INSERT INTO office_prompt_departments VALUES(?,?,?) ON CONFLICT(team,id) DO UPDATE SET name=excluded.name")
      .bind(targetTeam,targetDepartment,input.departmentName.trim().slice(0,120)).run();
  }
  const color=isPromptColor(input.color)?input.color:"none";
  if (typeof input.id !== "string") {
    const document = await db.prepare("INSERT INTO " + table + "(id,title,format,body,version,updated_at,editor,team,department,color) VALUES(?,?,?,?,1,?,?,?,?,?) RETURNING " + details)
      .bind(crypto.randomUUID(),draft.title,draft.format,draft.body,now,editor,targetTeam,targetDepartment,color).first<PromptDocument>();
    return reply(document, 201);
  }
  if (!Number.isInteger(input.version) || input.version < 1) return reply({ error: "문서 버전을 확인해 주세요." }, 400);
  const document = await db.prepare("UPDATE " + table + " SET title=?,format=?,body=?,version=version+1,updated_at=?,editor=?,team=?,department=?,color=COALESCE(NULLIF(?,''),color) WHERE "
    + location + " AND id=? AND version=? AND trashed_at IS NULL RETURNING " + details)
    .bind(draft.title,draft.format,draft.body,now,editor,targetTeam,targetDepartment,isPromptColor(input.color)?color:"",team,department,input.id,input.version).first<PromptDocument>();
  return document ? reply(document) : conflict();
}
