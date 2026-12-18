import type { Database } from "./team-registry";
import { isFloorId, parseFloorDisplayName } from "../app/street/district";

export const entrySchema = [
  "CREATE TABLE IF NOT EXISTS office_entry(team TEXT PRIMARY KEY,allowed INTEGER NOT NULL DEFAULT 1,revision TEXT NOT NULL, CHECK(team<>'hq' OR allowed=1))",
  "CREATE TABLE IF NOT EXISTS office_people(team TEXT PRIMARY KEY,names TEXT NOT NULL,revision TEXT NOT NULL)",
];

const reply = (data:unknown,status=200) => Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const stale = () => reply({error:"다른 화면에서 변경됐습니다. 최신 목록을 확인하고 다시 시도하세요."},409);

// A roster is independent of credentials. Removing a name must never remove a shared password.
export async function officeEntry(db:Database,req:Request) {
  if (req.method==="GET") {
    const rows=await db.prepare(`SELECT t.id, t.name, coalesce(json_extract(t.config,'$.officeDisplayName'),t.name) displayName,
      coalesce(e.allowed,1) allowed, coalesce(e.revision,'') revision, coalesce(p.revision,'') peopleRevision,
      coalesce(p.names,(SELECT json_group_array(label) FROM office_keys WHERE team=t.id AND label<>t.name
        AND label NOT LIKE '팀 로그인 · %' AND instr(label,'@')=0)) names,
      EXISTS(SELECT 1 FROM office_keys WHERE team=t.id) hasPassword
      FROM office_teams t LEFT JOIN office_entry e ON e.team=t.id LEFT JOIN office_people p ON p.team=t.id
      ORDER BY CASE t.id WHEN 'hq' THEN 0 WHEN 'yt' THEN 1 WHEN 'kr' THEN 2 ELSE 3 END,t.rowid`)
      .all<{names:string;allowed:number;hasPassword:number}>();
    return reply(rows.results.map(row=>({...row,names:JSON.parse(row.names),allowed:!!row.allowed,hasPassword:!!row.hasPassword})));
  }
  if(req.method!=="POST")return reply({error:"지원하지 않는 요청입니다."},405);
  const body=await req.json().catch(()=>null);
  if(typeof body?.id!=="string" || !isFloorId(body.id))return reply({error:"사무실을 확인하세요."},400);
  const {id,action,revision,allowed,names}=body;
  const current=await db.prepare("SELECT name,coalesce(json_extract(config,'$.officeDisplayName'),name) displayName FROM office_teams WHERE id=?").bind(id).first<{name:string;displayName:string}>();
  if(!current)return reply({error:"사무실을 찾을 수 없습니다."},404);
  if(action==="rename"){
    if(body.previous!==current.displayName)return stale();
    return renameOffice(db,id,body.name,current.displayName);
  }
  if(typeof revision!=="string")return stale();
  const next=crypto.randomUUID();
  if(action==="people"){
    if(!Array.isArray(names)||names.some(n=>typeof n!=="string"||!n.trim()||n.length>60||/[\u0000-\u001f\u007f]/.test(n)))
      return reply({error:"사용자 이름을 1~60자로 입력하세요."},400);
    const cleaned=names.map(n=>n.trim());
    if(new Set(cleaned).size!==cleaned.length)return reply({error:"같은 이름이 있습니다. 구분할 수 있는 이름을 입력하세요."},409);
    const saved=await db.prepare(`INSERT INTO office_people VALUES(?,?,?) ON CONFLICT(team) DO UPDATE SET names=excluded.names,
      revision=excluded.revision WHERE office_people.revision=? RETURNING team`).bind(id,JSON.stringify(cleaned),next,revision).first();
    return saved?reply({ok:true}):stale();
  }
  if(action!=="access"||typeof allowed!=="boolean")return reply({error:"접근 권한을 확인하세요."},400);
  if(id==="hq")return reply({error:"관리자 사무실은 항상 허용됩니다."},403);
  // Invalidate every login key's sessions in the same transaction as the switch.
  const writes=[db.prepare(`INSERT INTO office_entry VALUES(?,?,?) ON CONFLICT(team) DO UPDATE SET allowed=excluded.allowed,
    revision=excluded.revision WHERE office_entry.revision=?`).bind(id,Number(allowed),next,revision)];
  if(!allowed){
    const revoked="SELECT k.id FROM office_keys k JOIN office_entry e ON e.team=k.team WHERE k.team=? AND e.revision=? AND e.allowed=0";
    writes.push(db.prepare("DELETE FROM office_password_presence WHERE session IN (SELECT token FROM office_sessions WHERE key_id IN ("+revoked+"))").bind(id,next),
      db.prepare("DELETE FROM office_sessions WHERE key_id IN ("+revoked+")").bind(id,next));
  }
  await db.batch(writes);
  const saved=await db.prepare("SELECT 1 FROM office_entry WHERE team=? AND revision=?").bind(id,next).first();
  return saved?reply({ok:true}):stale();
}

export async function renameOffice(db:Database,id:string,value:unknown,previous?:string){
  const name=parseFloorDisplayName(value);
  if(!name)return reply({error:"사무실 이름은 1~40자로 입력하세요."},400);
  const update=db.prepare(`UPDATE office_teams SET name=?,config=json_set(config,'$.officeDisplayName',?)
    WHERE id=? AND (?='' OR coalesce(json_extract(config,'$.officeDisplayName'),name)=?)`).bind(name,name,id,previous??"",previous??"");
  try{
    await db.batch([update,db.prepare(`INSERT INTO office_floor_display_names(team,name)
      SELECT id,name FROM office_teams WHERE id=? AND name=? ON CONFLICT(team) DO UPDATE SET name=excluded.name`).bind(id,name)]);
  }catch(error){
    if(String(error).includes("UNIQUE"))return reply({error:"이미 사용 중인 사무실 이름입니다."},409);
    throw error;
  }
  return await db.prepare("SELECT 1 FROM office_teams WHERE id=? AND name=?").bind(id,name).first()?reply({id,name,displayName:name}):stale();
}
