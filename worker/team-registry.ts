import { SERVICES } from "../workspace/service-permissions";
import { syncLocalSettings } from "./local-settings";
import { officeHandoff } from "./office-handoff";
import { entrySchema, officeEntry, renameOffice } from "./office-entry";
import { officeLayout, validRoomContext, sharedFloor } from "../workspace/office-floor-snapshot";
import { readOfficeFloor } from "./office-floor-snapshot";
import { parseStaffDepartments, staffDepartments } from "../workspace/office-staff";
import { attendanceRule, easternDateTime, effectiveAttendance, parseAttendanceChange, type AttendanceRecord, type WorkTimer, type WorkTimerCommand } from "../workspace/attendance";
import { appearanceSessionHeader, isAppearancePref, type AppearancePref } from "../app/appearance-options";
import { parseAgentContext, type AgentContext } from "../workspace/agent-context";
import { removedFloorItems } from "../workspace/office-trash";
import type { R2Bucket } from "@cloudflare/workers-types";
import { sharedAssets } from "./shared-assets";
import { insertTrash, officeTrash, purgeExpiredTrash, trashRecordAt } from "./office-trash";
import { officeManagement, managementSchema } from "./office-management";
import { ensurePromptRetention, officePrompts, parsePromptDepartments, promptSchema, purgeExpiredPrompts } from "./office-prompts";
import { isConnectionService } from "../workspace/connection-requests";
import {buildingColors,buildings,isContentTeam,isFloorId,parseFloorDisplayName,publicRooms,type DistrictBuilding,type DistrictFloor,type PublicRoom} from "../app/street/district";
import { isAgentLook } from "../workspace/office-art";
import {isRoomIcon,newOfficeFloor,ROOM_KINDS,TEAM_FLOOR} from "../workspace/team-floor";
// Server-side team directory. Passwords and sessions are never returned by the API.
import type { AuthEnv } from "./auth";
import type { FloorAgent } from "../workspace/team-floor";
import { notionShorts, notionShortsSchema, type NotionShortsEnv } from "./notion-shorts";
import { notionUploadCallback, notionUploads, notionUploadSchema, type NotionUploadEnv } from "./notion-upload-calendar";

import { canReadUploadCalendar } from "../workspace/notion-upload-types";
import { notionOAuthSchema, oauthReturn } from "./notion-calendar-oauth";

export interface Statement {
  bind(...values: (string | number)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{results:T[]}>;
  run(): Promise<unknown>;
}
export interface Database { prepare(sql:string):Statement; exec(sql:string):Promise<unknown>; batch(sql:Statement[]):Promise<unknown> }
type Env = AuthEnv & NotionShortsEnv & NotionUploadEnv & {DB?:Database; BUCKET?:R2Bucket; OFFICE_SETTINGS_IMPORT?:string};
type TeamRow = {id:string; name:string; template:"yt"|"kr"; config:string; permissions:string};
type TeamSession = {id:string; keyId:string; name:string; template:"admin"|"yt"|"kr"};
const workspaceSchema = [
  "CREATE TABLE IF NOT EXISTS office_profile_recovery(team TEXT NOT NULL,fingerprint TEXT NOT NULL,settings TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(team,fingerprint))",
  ...entrySchema,
  "CREATE TABLE IF NOT EXISTS office_appearance(account TEXT PRIMARY KEY NOT NULL,preference TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_agent_profiles(team TEXT NOT NULL,agent TEXT NOT NULL,profile TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(team,agent))",
];
const schema = [
  "CREATE TABLE IF NOT EXISTS office_teams(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,template TEXT NOT NULL,config TEXT NOT NULL,permissions TEXT NOT NULL DEFAULT '{}')",
  "CREATE TABLE IF NOT EXISTS office_keys(id TEXT PRIMARY KEY,team TEXT NOT NULL,label TEXT NOT NULL,salt TEXT NOT NULL,digest TEXT NOT NULL,UNIQUE(team,label))",
  "CREATE TABLE IF NOT EXISTS office_chatgpt_links(subject TEXT NOT NULL,key_id TEXT NOT NULL,PRIMARY KEY(subject,key_id))",
  "CREATE INDEX IF NOT EXISTS office_chatgpt_key ON office_chatgpt_links(key_id)",
  "CREATE TABLE IF NOT EXISTS office_sessions(token TEXT PRIMARY KEY,key_id TEXT NOT NULL,expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_password_presence(session TEXT PRIMARY KEY,seen INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_web_presence(person TEXT PRIMARY KEY,name TEXT NOT NULL,team TEXT NOT NULL,seen INTEGER NOT NULL,expires INTEGER NOT NULL)",
  ...promptSchema,
  ...managementSchema,
  ...notionShortsSchema,
  ...notionUploadSchema,
  ...notionOAuthSchema,
  "CREATE TABLE IF NOT EXISTS office_password_salts(team TEXT PRIMARY KEY,salt TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_password_lookup(team TEXT NOT NULL,digest TEXT NOT NULL,key_id TEXT NOT NULL,PRIMARY KEY(team,digest,key_id))",
  "CREATE INDEX IF NOT EXISTS office_password_lookup_key ON office_password_lookup(key_id)",
  "CREATE TABLE IF NOT EXISTS office_attempts(team TEXT NOT NULL,slot INTEGER NOT NULL,n INTEGER NOT NULL,PRIMARY KEY(team,slot))",
  "CREATE TABLE IF NOT EXISTS office_buildings(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,color TEXT NOT NULL)",
  "INSERT OR IGNORE INTO office_buildings VALUES('exchange','YC 직원 오피스','#f7f5ee')",
  "CREATE TABLE IF NOT EXISTS office_occupancy(team TEXT PRIMARY KEY,building TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_connection_requests(team TEXT NOT NULL,service TEXT NOT NULL,status TEXT NOT NULL,requested_at INTEGER NOT NULL,PRIMARY KEY(team,service))",
  "CREATE TABLE IF NOT EXISTS office_attendance(team TEXT NOT NULL,scope TEXT NOT NULL,target TEXT NOT NULL,slot TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(team,scope,target,slot))",
  "CREATE TABLE IF NOT EXISTS office_work_timer(team TEXT PRIMARY KEY,day TEXT NOT NULL,elapsed_ms INTEGER NOT NULL,started_at INTEGER)",
  "CREATE TABLE IF NOT EXISTS office_floor_snapshot(team TEXT PRIMARY KEY,rooms TEXT NOT NULL,revision TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_geometry(team TEXT PRIMARY KEY,rooms TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_floor_display_names(team TEXT PRIMARY KEY,name TEXT NOT NULL)",
  "INSERT OR IGNORE INTO office_teams(id,name,template,config) VALUES('hq','관리자 사무실','admin','{}')",
  "INSERT OR IGNORE INTO office_teams(id,name,template,config) VALUES('yt','이지현 사무실','yt','{}'),('kr','이경은 사무실','kr','{}')",
  // Only replace built-in legacy names, keeping custom offices and credentials intact.
  "UPDATE OR IGNORE office_teams SET name='이지현 사무실' WHERE id='yt' AND json_extract(config,'$.officeDisplayName') IS NULL AND name IN ('YT 유튜브 팀','유투브 사무실','이지현 팀')",
  "UPDATE OR IGNORE office_teams SET name='이경은 사무실' WHERE id='kr' AND json_extract(config,'$.officeDisplayName') IS NULL AND name IN ('KR 디자인팀','KR 인스타그램 사무실','이경은 팀')",
];

function writeOfficeTimer(db: Database, team: string, command: WorkTimerCommand, now: number) {
  const day = easternDateTime(now).slice(0, 10);
  if (command === "start") {
    return db.prepare("INSERT INTO office_work_timer(team,day,elapsed_ms,started_at) VALUES(?,?,0,?)"
      + " ON CONFLICT(team) DO UPDATE SET day=excluded.day,"
      + " elapsed_ms=CASE WHEN office_work_timer.day=excluded.day THEN elapsed_ms ELSE 0 END,"
      + " started_at=CASE WHEN office_work_timer.day=excluded.day THEN COALESCE(started_at,excluded.started_at) ELSE excluded.started_at END"
      + " WHERE excluded.day>=office_work_timer.day").bind(team,day,now);
  }
  if (command === "pause") {
    return db.prepare("UPDATE office_work_timer SET elapsed_ms=elapsed_ms+MAX(0,?-started_at),started_at=NULL"
      + " WHERE team=? AND day=? AND started_at IS NOT NULL").bind(now,team,day);
  }
  return db.prepare("UPDATE office_work_timer SET started_at=? WHERE team=? AND day=? AND started_at IS NULL"
    + " AND EXISTS(SELECT 1 FROM office_attendance WHERE team=? AND scope='office' AND target='' AND slot='manual' AND json_extract(value,'$.on')=1)")
    .bind(now,team,day,team);
}
const initialized = new WeakMap<Database,Promise<unknown>>();
export async function ready(db:Database, env:AuthEnv) {
  if(!initialized.has(db)) initialized.set(db,db.exec((env.OFFICE_SITES_ADMIN_HASH ? schema : [...schema,...workspaceSchema]).join(";\n")).then(()=>ensurePromptRetention(db)).catch(error=>{initialized.delete(db);throw error;}));
  await initialized.get(db);
}
const encoder = new TextEncoder();
const hex = (bytes:ArrayBuffer) => Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,"0")).join("");
const sha = async (token:string) => hex(await crypto.subtle.digest("SHA-256",encoder.encode(token)));
async function derive(password:string,salt:string) {
  const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name:"PBKDF2",salt:encoder.encode(salt),iterations:100000,hash:"SHA-256"},key,256));
}
type LoginKey = {id:string;salt:string;digest:string};
async function lookupDigest(db: Database, team: string, password: string) {
  await db.prepare("INSERT OR IGNORE INTO office_password_salts VALUES(?,?)").bind(team,crypto.randomUUID()).run();
  const row = await db.prepare("SELECT salt FROM office_password_salts WHERE team=?").bind(team).first<{salt:string}>();
  return derive(password,row!.salt);
}
async function findPasswordKey(db: Database, team: string, password: string, label?: string) {
  if (label?.trim()) {
    const key = await db.prepare("SELECT id,salt,digest FROM office_keys WHERE team=? AND label=?").bind(team,label.trim()).first<LoginKey>();
    const digest = await derive(password,key?.salt ?? "unregistered-local-team");
    return key && key.digest === digest ? key.id : null;
  }
  const digest = await lookupDigest(db,team,password);
  const match = await db.prepare("SELECT k.id FROM office_password_lookup p JOIN office_keys k ON p.key_id=k.id AND p.team=k.team WHERE p.team=? AND p.digest=? ORDER BY k.rowid LIMIT 1").bind(team,digest).first<{id:string}>();
  if (match) return match.id;
  // Older login keys have an individual salted verifier. Index them after successful authentication.
  const legacy = await db.prepare("SELECT k.id,k.salt,k.digest FROM office_keys k WHERE k.team=? AND NOT EXISTS (SELECT 1 FROM office_password_lookup p WHERE p.key_id=k.id) ORDER BY k.rowid").bind(team).all<LoginKey>();
  for (const key of legacy.results) {
    if (await derive(password,key.salt) !== key.digest) continue;
    await db.prepare("INSERT OR IGNORE INTO office_password_lookup VALUES(?,?,?)").bind(team,digest,key.id).run();
    return key.id;
  }
  return null;
}
export function sessionToken(req:Request) {return /(?:^|;\s*)yc_team_session=([a-f0-9-]{36})/.exec(req.headers.get("cookie")||"")?.[1];}
function sessionCookie(req:Request,value:string,age:number) {
  return "yc_team_session="+value+"; HttpOnly; Path=/; SameSite=Lax; Max-Age="+age+(new URL(req.url).protocol==="https:"?"; Secure":"");
}
export async function passwordSession(req:Request,env:Env) {
  const token=sessionToken(req);
  if(!token || !env.DB) return null;
  await ready(env.DB,env);
  return env.DB.prepare("SELECT t.id,t.name,t.template,k.id AS keyId FROM office_sessions s JOIN office_keys k ON k.id=s.key_id JOIN office_teams t ON t.id=k.team WHERE s.token=? AND s.expires>? AND NOT EXISTS(SELECT 1 FROM office_entry e WHERE e.team=t.id AND e.allowed=0)").bind(await sha(token),Date.now()).first<TeamSession>();
}
export async function endPasswordSession(req:Request,env:Env) {
  const token=sessionToken(req);
  if(token && env.DB){await ready(env.DB,env);await env.DB.prepare("DELETE FROM office_sessions WHERE token=?").bind(await sha(token)).run();}
  return sessionCookie(req,"",0);
}
const reply=(data:unknown,status=200,headers:Record<string,string>={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...headers}});

export async function teamRegistry(req:Request,env:Env) {
  const url=new URL(req.url);
  if(!url.pathname.startsWith("/api/teams/"))return null;
  const route=url.pathname.slice("/api/teams/".length);
  if(!env.DB)return reply({error:"팀 저장소가 설정되지 않았어요."},503);
  const db=env.DB;
  await ready(db,env);
  if(req.method==="POST"){
    const contentType=req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
    const expected=route==="shared-assets"?"multipart/form-data":"application/json";
    if(req.headers.get("Origin")!==url.origin || contentType!==expected)
      return reply({error:"잘못된 요청이에요."},403);
  }
  const passwordRequest = async () => {
    const body=await req.text();
    if(body.length>300000) return null;
    try { return JSON.parse(body) as Record<string,unknown>; } catch { return null; }
  };
  const localOwner=!env.OFFICE_SITES_ADMIN_HASH && !env.GOOGLE_CLIENT_ID && ["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if(route==="owner" && req.method==="GET"){
    const key=await db.prepare("SELECT id FROM office_keys WHERE team='hq' LIMIT 1").first();
    return reply({setup:localOwner && !key,available:!!key});
  }
  if(route==="owner" && req.method==="POST" && localOwner){
    const {label,password}=await passwordRequest() ?? {};
    if(typeof label!=="string" || !label.trim() || label.length>60 || typeof password!=="string" || !password)return reply({error:"로그인 이름과 비밀번호를 입력하세요."},400);
    const salt=crypto.randomUUID();
    const created=await db.prepare("INSERT INTO office_keys(id,team,label,salt,digest) SELECT 'local-owner','hq',?,?,? WHERE NOT EXISTS (SELECT 1 FROM office_keys WHERE team='hq') ON CONFLICT DO NOTHING RETURNING id").bind(label.trim(),salt,await derive(password,salt)).first();
    return created?reply({ok:true},201):reply({error:"이미 관리자가 등록되어 있어요."},409);
  }
  if(route==="district" && req.method==="GET"){
    const rows=await db.prepare("SELECT id,name,color FROM office_buildings ORDER BY rowid").all<Omit<DistrictBuilding,"floors">>();
    const district:DistrictBuilding[]=rows.results.map(b=>({...b,floors:[]}));
    const occupants=await db.prepare(`SELECT t.id,t.name,t.template,COALESCE(o.building,'exchange') building,
      g.rooms, n.name AS displayName, json_extract(t.config,'$.floor') AS configuredFloor
      FROM office_teams t LEFT JOIN office_occupancy o ON t.id=o.team
      LEFT JOIN office_geometry g ON g.team=t.id LEFT JOIN office_floor_display_names n ON n.team=t.id
      ORDER BY CASE t.id WHEN 'hq' THEN 0 WHEN 'yt' THEN 1 WHEN 'kr' THEN 2 ELSE 3 END,t.rowid`)
      .all<{id:DistrictFloor["id"];name:string;template:"yt"|"kr";building:string;rooms:string|null;displayName:string|null;configuredFloor:string|null}>();
    for(const row of occupants.results){
      const original=buildings[0].floors.find(f=>f.id===row.id);
      const f:DistrictFloor={id:row.id,name:row.name,displayName:row.displayName??undefined};
      if(row.rooms)f.rooms=JSON.parse(row.rooms);
      else if(!original) {
        f.rooms=publicRooms(row.configuredFloor?JSON.parse(row.configuredFloor):TEAM_FLOOR[row.template]);
      }
      district.find(b=>b.id===row.building)?.floors.push(f);
    }
    return reply(district);
  }
  if(route==="choices" && req.method==="GET")return reply((await db.prepare("SELECT DISTINCT t.id,t.name FROM office_teams t JOIN office_keys k ON k.team=t.id ORDER BY t.name").all()).results);
  if(route==="login" && req.method==="POST"){
    const {id,label,password}=await passwordRequest() ?? {};
    if(typeof password!=="string" || !password || (label!==undefined && (typeof label!=="string" || label.length>60)) || typeof id!=="string" || !isFloorId(id))return reply({error:"로그인 정보를 확인하세요."},400);
    const team=await db.prepare("SELECT coalesce(e.allowed,1) allowed,coalesce(e.revision,'') revision FROM office_teams t LEFT JOIN office_entry e ON e.team=t.id WHERE t.id=?").bind(id).first<{allowed:number;revision:string}>();
    if(team && !team.allowed)return reply({error:"관리자가 이 사무실의 접근을 차단했습니다."},403);
    if(!team)return reply({error:"로그인 정보를 확인하세요."},401);
    const slot=Math.floor(Date.now()/300000);
    await db.prepare("DELETE FROM office_attempts WHERE slot<?").bind(slot).run();
    const attempts=await db.prepare("INSERT INTO office_attempts VALUES(?,?,1) ON CONFLICT(team,slot) DO UPDATE SET n=n+1 RETURNING n").bind(id,slot).first<{n:number}>();
    if((attempts?.n??99)>30)return reply({error:"잠시 후 다시 시도하세요."},429);
    const keyId=await findPasswordKey(db,id,password,label);
    if(!keyId)return reply({error:"로그인 정보를 확인하세요."},401);
    const token=crypto.randomUUID();
    await db.prepare("DELETE FROM office_sessions WHERE expires<?").bind(Date.now()).run();
    const session = await sha(token);
    const now = Date.now();
    await db.batch([
      db.prepare(`INSERT INTO office_sessions SELECT ?,k.id,? FROM office_keys k LEFT JOIN office_entry e ON e.team=k.team
        WHERE k.id=? AND k.team=? AND coalesce(e.allowed,1)=1 AND coalesce(e.revision,'')=?`).bind(session,now+43200000,keyId,id,team.revision),
      db.prepare("INSERT INTO office_password_presence VALUES(?,?)").bind(session,now),
      db.prepare("DELETE FROM office_password_presence WHERE NOT EXISTS (SELECT 1 FROM office_sessions s WHERE s.token=office_password_presence.session)"),
    ]);
    if(!await db.prepare("SELECT 1 FROM office_sessions WHERE token=?").bind(session).first())return reply({error:"접근 권한이 변경됐습니다. 다시 로그인하세요."},403);
    return reply({home:"/team"},200,{"Set-Cookie":sessionCookie(req,token,43200)});
  }
  const member=await passwordSession(req,env);
  if (route==="notion-calendar-callback") {
    if (req.method!=="GET" || member?.id!=="hq") return oauthReturn("invalid");
    return notionUploadCallback(req,db,env,sessionToken(req)!);
  }
  if (!member) return reply({error:"로그인이 필요해요."},401);
  const admin=member.id==="hq";
  const own=member.id;
  if(route==="office-handoff") return admin
    ? officeHandoff(req,db,env.OFFICE_SETTINGS_IMPORT === "1")
    : reply({error:"관리자만 설정을 내보낼 수 있어요."},403);
  if(route==="office-entry")return admin?officeEntry(db,req):reply({error:"관리자만 변경할 수 있습니다."},403);
  if(route==="office-status" && req.method==="GET"){
    const rows=await db.prepare("SELECT id,name FROM office_teams ORDER BY rowid").all();
    return reply({office:own,offices:rows.results});
  }
  if (route==="prompt-maintenance" && req.method==="GET") {
    await Promise.all([purgeExpiredPrompts(db), purgeExpiredTrash(db)]);
    return new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});
  }
  if (route === "office-display-name") {
    if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."},405);
    if (!admin && !own) return reply({error:"로그인이 필요해요."},401);
    const input = await passwordRequest();
    const id = input?.id;
    const name = parseFloorDisplayName(input?.name);
    if (typeof id !== "string" || !isFloorId(id) || !isContentTeam(id) || !name) {
      return reply({error:"사무실 이름은 1~40자로 입력해 주세요."},400);
    }
    if (!admin && own !== id) return reply({error:"이 사무실 이름을 수정할 권한이 없어요."},403);
    return renameOffice(db,id,name);
  }
  if (route === "shared-assets") return sharedAssets(req,db,env.BUCKET,own);
  if (route === "trash") return officeTrash(req, db, admin, own, env.BUCKET, "key:" + member.keyId);
  if (route === "notion-shorts") return admin ? notionShorts(req,db,env) : reply({error:"관리자만 Notion 사전 작업을 설정할 수 있어요."},403);
  if (route === "notion-upload-calendar") {
    if (!admin && (req.method !== "GET" || !canReadUploadCalendar(own))) {
      return reply({error:"이 Notion 일정 작업을 수행할 권한이 없어요."},403);
    }
    return notionUploads(req,db,env,sessionToken(req)!,admin);
  }
  if (route === "attendance") {
    const team = url.searchParams.get("team");
    if (!isFloorId(team)) return reply({error:"사무실을 확인해 주세요."}, 400);
    if (!admin && own !== team) return reply({error:"이 사무실의 출퇴근을 관리할 권한이 없어요."}, own ? 403 : 401);
    const now = Date.now();
    if (req.method === "POST") {
      if (team.startsWith("team-") && !await db.prepare("SELECT id FROM office_teams WHERE id=?").bind(team).first()) {
        return reply({error:"사무실을 찾을 수 없어요."}, 404);
      }
      const text = await req.text();
      if (text.length > 4096) return reply({error:"예약 정보가 너무 길어요."}, 413);
      let input;
      try { input = JSON.parse(text); } catch { return reply({error:"예약 정보를 확인해 주세요."}, 400); }
      const change = parseAttendanceChange(input, now);
      if (!change) return reply({error:"미래의 동부 시간 또는 반복 요일과 시간을 확인해 주세요. 서머타임 전환으로 사라지는 시각은 예약할 수 없어요."}, 400);
      const writes = [];
      const command = change.action === "timer" ? change.command
        : change.action === "manual" && change.scope === "office" && !change.on ? "pause" : null;
      if (change.action !== "timer" || command === "start") {
        const slot = change.action === "schedule" ? change.slot : "manual";
        const value = change.action === "schedule" ? change.rule && attendanceRule(change.rule, now)
          : change.action === "inherit" ? null : { on: change.action === "timer" || change.on, at: now };
        if (value === null) {
          const target = [team, change.scope, change.id, slot];
          const where = "team=? AND scope=? AND target=? AND slot=?";
          const previous = await db.prepare("SELECT value FROM office_attendance WHERE " + where).bind(...target).first<{value:string}>();
          if (previous) writes.push(
            insertTrash(db, [trashRecordAt({ kind: "settings", team, title: "출퇴근 예약 삭제",
              detail: change.scope + " · " + change.id + " · " + slot + "\n" + previous.value,recovery:{type:"attendance",scope:change.scope,target:change.id,slot,value:previous.value} }, now)],
            "EXISTS(SELECT 1 FROM office_attendance WHERE " + where + " AND value=?)", [...target, previous.value]),
            db.prepare("DELETE FROM office_attendance WHERE " + where + " AND value=?").bind(...target, previous.value),
          );
        } else {
          writes.push(db.prepare("INSERT INTO office_attendance(team,scope,target,slot,value) VALUES(?,?,?,?,?) ON CONFLICT(team,scope,target,slot) DO UPDATE SET value=excluded.value")
            .bind(team,change.scope,change.id,slot,JSON.stringify(value)));
        }
      }
      if (command) writes.push(writeOfficeTimer(db,team,command,now));
      if (writes.length) await db.batch(writes);
    } else if (req.method !== "GET") {
      return reply({error:"지원하지 않는 요청이에요."}, 405);
    }
    const readAt = Date.now();
    type RecordRow = {scope:AttendanceRecord["scope"];target:string;slot:"manual"|"in"|"out";value:string};
    const [rows,timers] = await db.batch([
      db.prepare("SELECT scope,target,slot,value FROM office_attendance WHERE team=? ORDER BY scope,target,slot").bind(team),
      db.prepare("SELECT day,elapsed_ms AS elapsedMs,started_at AS startedAt FROM office_work_timer WHERE team=? AND day=?")
        .bind(team,easternDateTime(readAt).slice(0,10)),
    ]) as [{results:RecordRow[]},{results:WorkTimer[]}];
    const grouped = new Map<string, AttendanceRecord>();
    for (const row of rows.results) {
      const key = row.scope + ":" + row.target;
      const record = grouped.get(key) ?? { scope:row.scope, id:row.target };
      record[row.slot] = JSON.parse(row.value);
      grouped.set(key,record);
    }
    const records = [...grouped.values()];
    return reply({ records, state: effectiveAttendance(records, readAt), timer: timers.results[0] ?? null });
  }
  if (route === "appearance") {
    const account = await sha("appearance:login:" + member.keyId);
    const sessionTag = await sha("appearance:session:" + account + ":" + sessionToken(req));
    const headers = {[appearanceSessionHeader]:sessionTag};
    if (req.method === "GET") {
      const row = await db.prepare("SELECT preference FROM office_appearance WHERE account=?").bind(account).first<{preference:AppearancePref}>();
      return reply({preference:row?.preference ?? "system"},200,headers);
    }
    if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."}, 405);
    if (req.headers.get(appearanceSessionHeader) !== sessionTag) {
      return reply({error:"로그인 상태가 바뀌었어요. 화면을 다시 열어 주세요."}, 409);
    }
    const input = await req.json().catch(() => null);
    if (!isAppearancePref(input?.preference)) return reply({error:"화면 모드를 확인해 주세요."}, 400);
    await db.prepare("INSERT INTO office_appearance(account,preference) VALUES(?,?) ON CONFLICT(account) DO UPDATE SET preference=excluded.preference")
      .bind(account,input.preference).run();
    return reply({preference:input.preference},200,headers);
  }
  if (route==="local-settings" && req.method==="POST") {
    const team=url.searchParams.get("team");
    if(!isFloorId(team) || (!admin && team!==own))return reply({error:"본인 사무실만 동기화할 수 있어요."},403);
    return syncLocalSettings(db,team,await passwordRequest());
  }
  if (route === "agent-profile") {
    const team = url.searchParams.get("team");
    const agent = url.searchParams.get("agent");
    if (!isFloorId(team) || !agent || agent.length > 120) return reply({error:"직원을 확인해 주세요."}, 400);
    if (!admin && own !== team) return reply({error:"이 직원 프로필에 접근할 권한이 없어요."}, own ? 403 : 401);
    if (req.method === "GET") {
      const row = await db.prepare("SELECT profile,version FROM office_agent_profiles WHERE team=? AND agent=?").bind(team,agent).first<{profile:string;version:number}>();
      return reply(row ? { context: JSON.parse(row.profile) as AgentContext, version: row.version } : null);
    }
    if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."}, 405);
    const input = await req.json().catch(() => null);
    const context = parseAgentContext(input?.context);
    if (!context || !Number.isInteger(input?.version) || input.version < 0) return reply({error:"기억, 매뉴얼, 스킬과 플러그인의 길이를 확인해 주세요."}, 400);
    const row = input.version === 0
      ? await db.prepare("INSERT INTO office_agent_profiles VALUES(?,?,?,1) ON CONFLICT(team,agent) DO NOTHING RETURNING version").bind(team,agent,JSON.stringify(context)).first<{version:number}>()
      : await db.prepare("UPDATE office_agent_profiles SET profile=?,version=version+1 WHERE team=? AND agent=? AND version=? RETURNING version").bind(JSON.stringify(context),team,agent,input.version).first<{version:number}>();
    return row ? reply({ context, version: row.version }) : reply({error:"다른 기기에서 먼저 저장했어요. 작성한 내용을 복사한 뒤 프로필을 다시 열어 주세요."}, 409);
  }
  if (["execution-policy","office-app-access","office-access","office-jobs","office-tools","office-calendar","office-roster","office-staff","office-deadlines","office-job-counts","approval-requests","card-approvals","office-lounge","office-canvas","office-board-links"].includes(route)) {
    const identity = await db.prepare("SELECT label FROM office_keys WHERE id=?").bind(member.keyId).first<{label:string}>();
    const display = identity?.label ?? "";
    const actor = identity ? { admin, team:own, key:"key:" + member.keyId,
      name: display.includes("@") ? (admin ? "관리자" : "팀 사용자") : display.slice(0,120) } : null;
    return officeManagement(route,req,db,actor,env);
  }
  if (route === "prompts") return officePrompts(req, db, admin, own);
  if (route === "presence") {
    if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."},405);
    await db.prepare("INSERT INTO office_password_presence VALUES(?,?) ON CONFLICT(session) DO UPDATE SET seen=excluded.seen")
      .bind(await sha(sessionToken(req)!),Date.now()).run();
    return reply({ok:true});
  }
  if (route === "human-users") {
    if (req.method !== "GET") return reply({error:"지원하지 않는 요청이에요."},405);
    if (!admin) return reply({error:"관리자만 사용자 목록을 볼 수 있어요."},own ? 403 : 401);
    const now = Date.now();
    const people = await db.prepare(`
      SELECT k.label AS name, t.id AS team, t.name AS teamName,
        EXISTS(SELECT 1 FROM office_sessions s JOIN office_password_presence p ON p.session=s.token
          WHERE s.key_id=k.id AND s.expires>? AND p.seen>?) AS active
      FROM office_keys k JOIN office_teams t ON t.id=k.team
      UNION ALL
      SELECT u.name,t.id,t.name,(u.expires>? AND u.seen>?)
      FROM office_web_presence u JOIN office_teams t ON t.id=u.team
      ORDER BY active DESC, team, name
    `).bind(now,now-120000,now,now-120000).all<{name:string;team:string;teamName:string;active:number}>();
    return reply(people.results.map(person => ({...person,name:person.name.includes("@") ? person.teamName + " 사용자" : person.name,active:Boolean(person.active)})));
  }
  if (route === "connection-requests") {
    if (!admin && !own) return reply({error:"로그인이 필요해요."}, 401);
    if (req.method === "GET") {
      const list = "SELECT r.team,t.name AS teamName,r.service,r.status,r.requested_at AS requestedAt FROM office_connection_requests r JOIN office_teams t ON t.id=r.team";
      const query = admin
        ? db.prepare(list + " ORDER BY r.requested_at DESC")
        : db.prepare(list + " WHERE r.team=? ORDER BY r.requested_at DESC").bind(own!);
      return reply((await query.all()).results);
    }
    if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."}, 405);
    const input = await req.json().catch(() => null);
    if (!input || !isConnectionService(input.service) || !isFloorId(input.team) || input.team === "hq") return reply({error:"요청할 팀과 서비스를 확인하세요."}, 400);
    if (input.action === "request") {
      if (!admin && own !== input.team) return reply({error:"소속 팀의 연결만 요청할 수 있어요."}, 403);
      const team = await db.prepare("SELECT id FROM office_teams WHERE id=?").bind(input.team).first();
      if (!team) return reply({error:"팀을 찾을 수 없어요."}, 404);
      await db.prepare("INSERT INTO office_connection_requests VALUES(?,?,'pending',?) ON CONFLICT(team,service) DO UPDATE SET status='pending',requested_at=excluded.requested_at WHERE office_connection_requests.status='rejected'")
        .bind(input.team,input.service,Date.now()).run();
      return reply({ok:true});
    }
    if (input.action === "review" && ["approved","rejected"].includes(input.status)) {
      if (!admin) return reply({error:"관리자만 처리할 수 있어요."}, 403);
      const reviewed = await db.prepare("UPDATE office_connection_requests SET status=? WHERE team=? AND service=? AND status='pending' RETURNING team")
        .bind(input.status,input.team,input.service).first();
      return reviewed ? reply({ok:true}) : reply({error:"이미 처리됐거나 요청을 찾을 수 없어요."}, 409);
    }
    return reply({error:"처리할 요청을 확인하세요."}, 400);
  }
  if(route==="directory" && req.method==="GET" && (admin || own)){
    const query=admin?db.prepare("SELECT * FROM office_teams WHERE id<>'hq' ORDER BY rowid"):db.prepare("SELECT * FROM office_teams WHERE id=?").bind(own!);
    return reply((await query.all<TeamRow>()).results.map(t=>({...t,config:JSON.parse(t.config),permissions:JSON.parse(t.permissions)})));
  }
  if(route==="layout" && req.method==="GET"){
    const team=url.searchParams.get("team");
    if(!isFloorId(team) || (!admin && own!==team)) return reply({error:"이 층을 볼 권한이 없어요."},403);
    const floor=await readOfficeFloor(db,team);
    return floor ? reply({...floor,rooms:officeLayout(floor.rooms)}) : reply({error:"사무실을 찾을 수 없어요."},404);
  }
  if(route==="layout" && req.method==="POST"){
    const body=await req.text();
    if(body.length>300000)return reply({error:"배치가 너무 큽니다."},413);
    let input;
    try { input=JSON.parse(body); } catch { return reply({error:"배치를 확인하세요."},400); }
    const {id,rooms}=input ?? {};
    if(!isFloorId(id) || (!admin && own!==id))return reply({error:"이 층을 수정할 권한이 없어요."},403);
    if(!Array.isArray(rooms) || !rooms.every(r=>r && [r.x,r.y,r.w,r.h].every(Number.isFinite) && r.w>0 && r.h>0 && ROOM_KINDS.includes(r.kind) && /^#[0-9a-f]{6}$/i.test(r.floor) && Array.isArray(r.agents) && r.agents.every((a:PublicRoom["agents"][number])=>a && /^#[0-9a-f]{6}$/i.test(a.color) && ["run","idle","approval","setup"].includes(a.status))))return reply({error:"배치를 확인하세요."},400);
    const hasSnapshot = typeof input.revision === "string";
    const existing = await db.prepare("SELECT revision FROM office_floor_snapshot WHERE team=?").bind(id).first<{revision:string}>();
    if ((!hasSnapshot && existing) || (hasSnapshot && input.revision !== (existing?.revision ?? ""))) {
      return reply({error:"다른 화면에서 사무실이 바뀌었어요. 최신 사무실에서 다시 시도해 주세요."},409);
    }
    const writes = [];
    let revision = "";
    if (hasSnapshot) {
      if (!await db.prepare("SELECT id FROM office_teams WHERE id=?").bind(id).first()) return reply({error:"사무실을 찾을 수 없어요."},404);
      const string = (value: unknown, limit: number) => typeof value === "string" && value.length <= limit;
      if (rooms.length > 300 || !rooms.every(r => typeof r.id === "string" && /^[\w-]{1,120}$/.test(r.id) && string(r.name,120) && string(r.sub,500) && string(r.desc,2000)
        && (r.icon === undefined || isRoomIcon(r.icon))
        && r.agents.every((a:FloorAgent)=>typeof a.id === "string" && /^[\w-]{1,120}$/.test(a.id) && string(a.name,120) && string(a.role,500)
          && (a.look === undefined || isAgentLook(a.look))
          && (a.deskColor === undefined || (typeof a.deskColor === "string" && /^#[0-9a-f]{6}$/i.test(a.deskColor)))
          && string(a.log,24000) && string(a.last,1000) && string(a.next,1000)))) {
        return reply({error:"사무실 및 직원 정보를 확인해 주세요."},400);
      }
      const staff = parseStaffDepartments(staffDepartments(rooms));
      if (!staff) return reply({error:"직원 및 부서 정보를 확인해 주세요."},400);
      input.staff = staff;
      input.departments = staff.map(({id,name})=>({id,name}));
      input.agents = staff.flatMap(dept=>dept.agents.map(({id,name})=>({id,name})));
      revision = crypto.randomUUID();
      if (!rooms.every(validRoomContext)) return reply({error:"부서 기억 및 규칙을 확인하세요."},400);
      const serialized = JSON.stringify(officeLayout(rooms));
      writes.push(existing
        ? db.prepare("UPDATE office_floor_snapshot SET rooms=?,revision=? WHERE team=? AND revision=? RETURNING revision").bind(serialized,revision,id,input.revision)
        : db.prepare("INSERT INTO office_floor_snapshot VALUES(?,?,?) ON CONFLICT(team) DO NOTHING RETURNING revision").bind(id,serialized,revision));
      const before = await readOfficeFloor(db, id);
      const deleted = removedFloorItems(id, before?.rooms ?? [], rooms);
      if (deleted.length) {
        const now = Date.now();
        for (let i = 0; i < deleted.length; i += 20) {
          writes.push(insertTrash(db, deleted.slice(i, i + 20).map(item => trashRecordAt(item, now)),
            "EXISTS(SELECT 1 FROM office_floor_snapshot WHERE team=? AND revision=?)", [id, revision]));
        }
      }
    }
    // All directory projections follow the same revision or none of them change.
    const condition = hasSnapshot ? "EXISTS(SELECT 1 FROM office_floor_snapshot WHERE team=? AND revision=?)"
      : "NOT EXISTS(SELECT 1 FROM office_floor_snapshot WHERE team=?)";
    const ownership = hasSnapshot ? [id, revision] : [id];
    const record = (table:string,column:string,value:unknown) => db.prepare(
      "INSERT INTO "+table+" SELECT ?,? WHERE "+condition+" ON CONFLICT(team) DO UPDATE SET "+column+"=excluded."+column,
    ).bind(id,JSON.stringify(value),...ownership);
    writes.push(record("office_geometry","rooms",publicRooms(rooms)));
    if (input.departments !== undefined) {
      const departments = parsePromptDepartments(input.departments);
      if (!departments) return reply({error:"부서 이름을 확인해 주세요."},400);
      writes.push(record("office_prompt_department_layout","departments",departments));
    }
    if (input.agents !== undefined) {
      const agents = parsePromptDepartments(input.agents);
      if (!agents) return reply({error:"직원 목록을 확인해 주세요."},400);
      writes.push(record("office_agent_roster","agents",agents));
    }
    if (input.staff !== undefined) {
      const staff = parseStaffDepartments(input.staff);
      if (!staff) return reply({error:"직원 및 부서 정보를 확인해 주세요."},400);
      writes.push(record("office_staff_directory","departments",staff));
    }
    const results = await db.batch(writes) as {results?:{revision:string}[]}[];
    if(hasSnapshot && results[0]?.results?.[0]?.revision !== revision) return reply({error:"다른 화면에서 사무실이 바뀌었어요. 최신 사무실에서 다시 시도해 주세요."},409);
    return reply({ok:true,revision});
  }
  if (route === "permissions" && req.method === "GET") {
    const team = url.searchParams.get("team");
    if (!isFloorId(team) || (!admin && team !== own)) return reply({error:"이 사무실에 접근할 권한이 없어요."},403);
    const row = await db.prepare("SELECT permissions FROM office_teams WHERE id=?").bind(team).first<{permissions:string}>();
    return row ? reply(JSON.parse(row.permissions)) : reply({error:"팀을 찾을 수 없어요."},404);
  }
  if(!admin)return reply({error:"관리자 로그인이 필요해요."},403);
  if(req.method==="GET" && route==="keys")return reply((await db.prepare("SELECT id,team,label FROM office_keys ORDER BY rowid").all()).results);
  if(req.method!=="POST")return reply({error:"지원하지 않는 요청이에요."},405);
  const data=await req.text();
  if(data.length>300000)return reply({error:"복사할 설정이 너무 커요."},413);
  let v;try{v=JSON.parse(data);}catch{return reply({error:"입력값을 확인하세요."},400);}
  if(route==="building" || route==="color"){
    const color=String(v.color);
    if(!Object.hasOwn(buildingColors,color))return reply({error:"건물 색을 선택하세요."},400);
    if(route==="color"){
      const row=await db.prepare("UPDATE office_buildings SET color=? WHERE id=? RETURNING id").bind(color,String(v.id)).first();
      return row?reply(row):reply({error:"건물을 찾을 수 없어요."},404);
    }
    const name=String(v.name??"").trim(), id="building-"+crypto.randomUUID();
    if(!name || name.length>40)return reply({error:"건물 이름은 1~40자로 입력하세요."},400);
    const row=await db.prepare("INSERT INTO office_buildings VALUES(?,?,?) ON CONFLICT(name) DO NOTHING RETURNING id").bind(id,name,color).first();
    return row?reply(row,201):reply({error:"이미 사용 중인 건물 이름이에요."},409);
  }
  const team=await db.prepare("SELECT * FROM office_teams WHERE id=?").bind(String(v.id||"")).first<TeamRow>();
  if(route==="create"){
    const name=String(v.name||"").trim(), building=String(v.building??"exchange");
    if(!name || name.length>40)return reply({error:"팀 이름은 1~40자로 입력하세요."},400);
    if(!await db.prepare("SELECT id FROM office_buildings WHERE id=?").bind(building).first())return reply({error:"건물을 찾을 수 없어요."},404);
    if(v.id && (!team || team.id==="hq"))return reply({error:"복사할 팀을 찾을 수 없어요."},404);
    const id="team-"+crypto.randomUUID();
    const config=team?JSON.parse(team.config):{floor:newOfficeFloor(),ceo:{ai:"company",autoDaily:false,level:2,goals:[],todos:[],note:""}};
    delete config.officeDisplayName;
    if(team)for(const k of ["floor","ceo","board"])if(v.config?.[k]!=null)config[k]=v.config[k];
    try{await db.batch([
      db.prepare("INSERT INTO office_teams(id,name,template,config) VALUES(?,?,?,?)").bind(id,name,team?.template??"yt",JSON.stringify(config)),
      db.prepare("INSERT INTO office_occupancy VALUES(?,?)").bind(id,building),
      db.prepare("INSERT INTO office_geometry VALUES(?,?)").bind(id,JSON.stringify(publicRooms(config.floor??TEAM_FLOOR[team?.template??"yt"])))
    ]);}
    catch(error){if(String(error).includes("UNIQUE"))return reply({error:"이미 사용 중인 팀 이름이에요."},409);throw error;}
    return reply({id},201);
  }
  if(!team)return reply({error:"팀을 찾을 수 없어요."},404);
  if(route==="floor-display-name")return renameOffice(db,team.id,v.name);
  if(route==="key" || route==="reset-key"){
    const requestedLabel=typeof v.label==="string" ? v.label.trim() : "";
    if(requestedLabel.length>60)return reply({error:"관리용 이름은 60자까지 입력할 수 있어요."},400);
    if(typeof v.password!=="string" || !v.password)return reply({error:"비밀번호를 입력하세요."},400);
    const salt=crypto.randomUUID();
    const existing=route==="reset-key"
      ? await db.prepare("SELECT id,label FROM office_keys WHERE id=? AND team=?").bind(String(v.key),team.id).first<{id:string;label:string}>()
      : null;
    if(route==="reset-key" && !existing)return reply({error:"이 팀의 로그인을 찾을 수 없어요."},404);
    const keyId=existing?.id ?? crypto.randomUUID();
    const label=requestedLabel || existing?.label || "팀 로그인 · "+keyId.slice(0,8);
    const digest=await derive(v.password,salt);
    const lookup=await lookupDigest(db,team.id,v.password);
    const credentials=db.prepare("INSERT INTO office_password_lookup VALUES(?,?,?)").bind(team.id,lookup,keyId);
    const token=sessionToken(req);
    const keepSession=token && member?.keyId===keyId ? await sha(token) : "";
    try{
      if(existing) await db.batch([
        db.prepare("UPDATE office_keys SET label=?,salt=?,digest=? WHERE id=? AND team=?").bind(label,salt,digest,keyId,team.id),
        db.prepare("DELETE FROM office_chatgpt_links WHERE key_id=?").bind(keyId),
        db.prepare("DELETE FROM office_password_lookup WHERE key_id=?").bind(keyId),
        db.prepare("INSERT INTO office_password_lookup(team,digest,key_id) SELECT team,?,id FROM office_keys WHERE id=? AND team=?")
          .bind(lookup,keyId,team.id),
        db.prepare("DELETE FROM office_sessions WHERE key_id=? AND token<>?").bind(keyId,keepSession),
      ]);
      else await db.batch([db.prepare("INSERT INTO office_keys VALUES(?,?,?,?,?)").bind(keyId,team.id,label,salt,digest),credentials]);
    }
    catch(error){if(String(error).includes("UNIQUE"))return reply({error:"이 팀에서 이미 사용하는 로그인 이름이에요."},409);throw error;}
    return reply({ok:true,id:keyId,label},existing?200:201);
  }
  if(route==="revoke"){await db.batch([
    db.prepare("DELETE FROM office_password_lookup WHERE team=? AND key_id=?").bind(team.id,String(v.key)),
    db.prepare("DELETE FROM office_chatgpt_links WHERE key_id IN (SELECT id FROM office_keys WHERE team=? AND id=?)").bind(team.id,String(v.key)),
    db.prepare("DELETE FROM office_keys WHERE team=? AND id=?").bind(team.id,String(v.key)),
  ]);return reply({ok:true});}
  if(route==="permissions"){
    const incoming = v.permissions;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming) ||
        Object.entries(incoming).some(([key,value]) => !Object.hasOwn(SERVICES,key) || (value!=="none" && value!=="read" && value!=="write"))) {
      return reply({error:"앱 권한 값을 확인하세요."},400);
    }
    const row = await db.prepare("UPDATE office_teams SET permissions=json_patch(permissions,?) WHERE id=? RETURNING permissions")
      .bind(JSON.stringify(incoming),team.id).first<{permissions:string}>();
    return row ? reply({ok:true,permissions:JSON.parse(row.permissions)}) : reply({error:"팀을 찾을 수 없어요."},404);
  }
  return reply({error:"찾을 수 없는 요청이에요."},404);
}
