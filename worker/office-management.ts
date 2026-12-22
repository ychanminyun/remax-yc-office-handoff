import { officeAppAccess } from "./service-permissions";
import {bridgeJobs} from "./bridge-jobs";
import { isFloorId } from "../app/street/district";
import { easternDateTime, easternTimestamp } from "../workspace/attendance";
import { accessLevels, cleanField, connectionStatuses, officeTimestamp, validTarget, type JobStatus } from "../workspace/office-management";
import { canceledOfficeWorkId } from "../workspace/office-trash";
import { approvalRequestSchema, officeApprovalRequests } from "./approval-requests";
import { insertTrash, trashRecordAt, trashSchema } from "./office-trash";
import { cardApprovalSchema, officeCardApprovals } from "./card-approvals";
import { officeAgentSchema, type OfficeModelEnv } from "./office-agent-runs";
import { readOfficeStaff } from "./office-staff";
import type { Database } from "./team-registry";
import { canvasSchema, officeCanvas } from "./office-canvas";
import { loungeSchema, officeLounge } from "./office-lounge";
import { boardLinkSchema, officeBoardLinks } from "./office-board-links";
import { officeDeadlines, officeJobCounts, workCalendarSchema } from "./work-calendar";
import { dateRange } from "../workspace/work-calendar";

import {executionSchema, executionPolicyApi} from "./execution-policy";
import {validGrants} from "../workspace/agent-access";
export const managementSchema = [
  "CREATE TABLE IF NOT EXISTS office_access(team TEXT NOT NULL,agent TEXT NOT NULL,grants TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(team,agent))",
  ...approvalRequestSchema,
  ...executionSchema,
  ...loungeSchema,
  ...canvasSchema,
  ...boardLinkSchema,
  ...trashSchema,
  ...officeAgentSchema,
  ...cardApprovalSchema,
  ...workCalendarSchema,
  "CREATE TABLE IF NOT EXISTS office_job_log(id TEXT PRIMARY KEY,team TEXT NOT NULL,agent TEXT NOT NULL,agent_name TEXT NOT NULL,actor TEXT NOT NULL,prompt TEXT NOT NULL,assignment TEXT NOT NULL,status TEXT NOT NULL,assigned_at INTEGER NOT NULL,closed_at INTEGER,version INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_job_log_scope ON office_job_log(team,assigned_at DESC,id)",
  "CREATE INDEX IF NOT EXISTS office_job_log_date ON office_job_log(assigned_at DESC,id)",
  "CREATE TABLE IF NOT EXISTS office_job_starts(job_id TEXT PRIMARY KEY,started_at INTEGER NOT NULL)",
  // Only execution entry points record starts. Manual status edits do not start the agent.
  "DROP TRIGGER IF EXISTS office_job_started",
  // Correct the 2026-12-15 Bridge QA run rejected before execution.
  "DELETE FROM office_job_starts WHERE job_id='efa4bb2c-fc33-44e1-bf5d-1cade5c5e140' AND started_at=1797378537012"
    + " AND EXISTS (SELECT 1 FROM office_job_log j JOIN office_bridge_jobs b ON b.job_id=j.id"
    + " WHERE j.id=office_job_starts.job_id AND j.team='yt' AND j.agent='yt-ed'"
    + " AND j.assigned_at=1797378522746 AND j.status='needs_input' AND j.version=3)",
  "CREATE TABLE IF NOT EXISTS office_tools(id TEXT PRIMARY KEY,team TEXT NOT NULL,owner TEXT NOT NULL,owner_name TEXT NOT NULL,agent TEXT NOT NULL,agent_name TEXT NOT NULL,service TEXT NOT NULL,provider TEXT NOT NULL,plugin TEXT NOT NULL,state TEXT NOT NULL,access TEXT NOT NULL,updated_at INTEGER NOT NULL,version INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_tools_team ON office_tools(team,service)",
  "CREATE TABLE IF NOT EXISTS office_staff_directory(team TEXT PRIMARY KEY,departments TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_agent_roster(team TEXT PRIMARY KEY,agents TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS office_events(id TEXT PRIMARY KEY,team TEXT NOT NULL,owner TEXT NOT NULL,creator TEXT NOT NULL,title TEXT NOT NULL,starts_at INTEGER NOT NULL,private INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_events_scope ON office_events(team,starts_at)",
];

type Actor = { admin:boolean; team:string; key:string; name:string };
export function rangeForPeriod(period: string) {
  if (!/^20\d\d-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.test(period)) return null;
  const [year, month, day] = period.split("-").map(Number);
  const from = easternTimestamp(period + (day ? "" : "-01") + "T00:00");
  const until = new Date(Date.UTC(year,month-(day ? 1 : 0),day ? day+1 : 1)).toISOString().slice(0,10);
  const end = easternTimestamp(until+"T00:00");
  return from !== null && end !== null ? [from,end] : null;
}
const reply = (data:unknown,status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const invalid = () => reply({error:"입력 내용을 확인해 주세요."},400);
const denied = () => reply({error:"이 사무실에 접근할 권한이 없어요."},403);
const conflict = () => reply({error:"다른 화면에서 이미 바뀌었어요. 최신 목록에서 다시 열어 주세요."},409);
const jobs = "id,team,agent,agent_name AS agentName,actor,prompt,assignment,status,assigned_at AS assignedAt,closed_at AS closedAt,version";
const jobRecord = "j.id,j.team,j.agent,j.agent_name AS agentName,j.actor,j.prompt,j.assignment,j.status,"
  + "j.assigned_at AS assignedAt,j.closed_at AS closedAt,j.version,a.result,a.lead,a.review,a.issue,a.revision,"
  + "EXISTS (SELECT 1 FROM office_bridge_jobs b WHERE b.job_id=j.id) AS bridge,CASE WHEN a.job_id IS NULL THEN 0 ELSE 1 END AS automated";
const tools = "id,team,owner_name AS ownerName,agent,agent_name AS agentName,service,provider,plugin,state,access,updated_at AS updatedAt,version";

export async function officeManagement(route:string, req:Request, db:Database, actor:Actor|null, env: OfficeModelEnv) {
  if (!actor) return reply({error:"로그인이 필요해요."},401);
  const params = new URL(req.url).searchParams;
  const team = params.get("team") ?? (actor.admin && route !== "office-tools" ? "all" : actor.team);
  if (team !== "all" && !isFloorId(team)) return invalid();
  if (!actor.admin && team !== actor.team) return denied();
  if (route === "office-app-access") return officeAppAccess(req,db,team);
  if (route === "execution-policy") return executionPolicyApi(req,db,team,actor,params);
  if (route === "office-deadlines") return officeDeadlines(req, db, team, actor.name);
  if (route === "office-job-counts") return officeJobCounts(req, db, team);
  if (route === "card-approvals") return officeCardApprovals(req, db, actor, team);
  if (route === "approval-requests") return officeApprovalRequests(req, db, actor, team, params);
  if (route === "office-canvas") return officeCanvas(req, db, actor, env);
  if (route === "office-lounge") return officeLounge(req, db, actor, team, params);
  if (route === "office-board-links") return officeBoardLinks(req, db, actor, team);
  const now=Date.now();

  if(route==="office-access"){
    const agent=params.get("agent");
    if(!agent||agent.length>200||team==="all")return invalid();
    if(req.method==="GET"){
      const row=await db.prepare("SELECT grants,version FROM office_access WHERE team=? AND agent=?").bind(team,agent).first<{grants:string;version:number}>();
      return reply(row?{version:row.version,grants:JSON.parse(row.grants)}:{version:0,grants:[]});
    }
    if(req.method!=="POST")return invalid();
    const input=await req.json().catch(()=>null) as {grants?:unknown;version?:number}|null;
    if(!input||!validGrants(input.grants)||typeof input.version!=="number"||!Number.isSafeInteger(input.version)||input.version<0)return invalid();
    const staff=await readOfficeStaff(db,team);
    if(!staff?.departments.some(r=>!r.hidden&&r.agents.some(a=>a.id===agent)))return invalid();
    const grants=JSON.stringify(input.grants);
    const updated=await (input.version===0
      ?db.prepare("INSERT INTO office_access(team,agent,grants,version) VALUES(?,?,?,1) ON CONFLICT(team,agent) DO NOTHING RETURNING version").bind(team,agent,grants)
      :db.prepare("UPDATE office_access SET grants=?,version=version+1 WHERE team=? AND agent=? AND version=? RETURNING version").bind(grants,team,agent,input.version)).first<{version:number}>();
    return updated?reply({version:updated.version,grants:input.grants}):conflict();
  }
  if (route === "office-staff") {
    if (!actor.admin) return denied();
    if (req.method !== "GET") return reply({ error: "지원하지 않는 요청이에요." }, 405);
    if (team === "all") return invalid();
    const staff = await readOfficeStaff(db, team);
    return staff ? reply(staff) : reply({ error: "사무실을 찾을 수 없어요." }, 404);
  }
  if (req.method === "GET") {
    const timeFilter = params.get("period") ?? easternDateTime(now).slice(0, route === "office-jobs" ? 10 : 7);
    const active = route === "office-jobs" && params.get("active") === "1";
    const resultsOnly = route === "office-jobs" && params.get("results") === "1";
    const queue = route === "office-jobs" && params.get("queue") === "1";
    const jobId = route === "office-jobs" ? params.get("id") : null;
    const range = route === "office-calendar" && params.has("from")
      ? dateRange(params.get("from") ?? "", params.get("until") ?? "") : rangeForPeriod(timeFilter);
    if (route === "office-roster") {
      if (team==="all") return invalid();
      const result=await db.prepare("SELECT agents FROM office_agent_roster WHERE team=?").bind(team).first<{agents:string}>();
      return reply(result?JSON.parse(result.agents):[]);
    }
    if (route === "office-tools") {
      if (team === "all") return invalid();
      const rows=await db.prepare("SELECT "+tools+",owner FROM office_tools WHERE team=? ORDER BY service,agent_name,owner_name,id")
        .bind(team).all<{owner:string}>();
      return reply(rows.results.map(({owner,...data})=>({...data,editable:actor.admin || Boolean((data as {agent?:string}).agent) || owner===actor.key})));
    }
    if (!active && !resultsOnly && !queue && !jobId && !range) return invalid();
    if (route === "office-jobs") {
      if (params.get("waiting") === "1") {
        if (team === "all") return invalid();
        const rows = await db.prepare(`SELECT idle.agent FROM office_queue_idle idle WHERE idle.team=?
          AND NOT EXISTS(SELECT 1 FROM office_job_log j WHERE j.team=idle.team AND j.agent=idle.agent
            AND (j.assigned_at>idle.at OR j.status IN ('queued','running','team_review','awaiting_approval','needs_input')))`)
          .bind(team).all<{ agent: string }>();
        return reply({ agents: rows.results.map(row => row.agent) });
      }
      const offset=Number(params.get("offset") ?? "0");
      if (!Number.isSafeInteger(offset) || offset<0) return invalid();
      const agent=params.get("agent");
      if(agent && !validTarget(agent)) return invalid();
      if (jobId && !validTarget(jobId)) return invalid();
      const condition = jobId ? "j.id=?" : resultsOnly ? "j.status IN ('completed','human_approved') AND a.result<>''"
        : queue ? "(j.status IN ('queued','running','team_review','awaiting_approval','needs_input') OR (d.id IS NOT NULL AND j.status<>'canceled'))"
        : active ? "j.status IN ('queued','running','team_review','awaiting_approval','needs_input')" : "j.assigned_at>=? AND j.assigned_at<?";
      const order = queue
        ? "d.due_at IS NULL,d.due_at " + (params.get("order") === "latest" ? "DESC," : "ASC,")
        : "";
      const board = params.get("board") === "1" || !actor.admin && (queue || Boolean(jobId));
      const tables = " FROM office_job_log j LEFT JOIN office_agent_runs a ON j.id=a.job_id LEFT JOIN office_job_deadlines d ON j.id=d.id"
        + " LEFT JOIN office_job_starts s ON j.id=s.job_id";
      const filter = " WHERE "+condition+(team==="all"?"":" AND j.team=?")+(agent?" AND j.agent=?":"")
        + (board ? " AND NOT EXISTS (SELECT 1 FROM office_bridge_jobs b WHERE b.job_id=j.id AND b.owner<>?)" : "");
      const args = [...(jobId ? [jobId] : active || resultsOnly || queue ? [] : range!), ...(team==="all"?[]:[team]), ...(agent?[agent]:[]),
        ...(board ? [actor.key] : [])];
      const rows=await db.prepare("SELECT "+jobRecord+",d.title,d.due_at AS dueAt,s.started_at AS startedAt"+tables+filter
        +" ORDER BY "+order+(resultsOnly?"j.closed_at":"j.assigned_at")+" DESC,j.id DESC LIMIT 101 OFFSET ?")
        .bind(...args,offset).all();
      const summary = params.get("summary") === "1" ? await db.prepare("SELECT j.status,COUNT(*) AS count"+tables+filter+" GROUP BY j.status")
        .bind(...args).all() : null;
      return reply({items:rows.results.slice(0,100),more:rows.results.length>100,modelReady:Boolean(env.OPENAI_API_KEY),summary:summary?.results});
    }
    const personal=params.get("private")==="1";
    if (personal && !actor.admin) return denied();
    const rows=await db.prepare("SELECT id,team,title,starts_at AS startsAt,private,creator,(owner=? OR (?=1 AND private=0)) AS editable FROM office_events WHERE starts_at>=? AND starts_at<?"
      +(personal?" AND private=1 AND owner=?": " AND private=0"+(team==="all"?"":" AND team=?"))
      +" ORDER BY starts_at,id").bind(actor.key,Number(actor.admin),...range!,...(personal?[actor.key]:team==="all"?[]:[team])).all();
    return reply(rows.results);
  }
  if (route==="office-roster" || req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."},405);
  const text=await req.text();
  if (text.length>350000) return reply({error:"입력 내용이 너무 길어요."},413);
  let input;
  try { input=JSON.parse(text); } catch { return invalid(); }
  if (!input || typeof input!=="object") return invalid();
  if (team==="all") return invalid();
  if (!await db.prepare("SELECT id FROM office_teams WHERE id=?").bind(team).first()) return invalid();

  if (route==="office-jobs") {
    if(input.action==="bridge")return bridgeJobs(db,team,actor,input);
    if (input.action==="trash") {
      if (!validTarget(input.id) || !Number.isSafeInteger(input.version)) return invalid();
      const previous = await db.prepare("SELECT j.prompt,j.assignment,j.status,j.agent,s.title FROM office_job_log j LEFT JOIN office_job_deadlines s ON s.id=j.id WHERE j.id=? AND j.team=? AND j.version=? AND j.status<>'canceled' AND (?=1 OR NOT EXISTS(SELECT 1 FROM office_bridge_jobs b WHERE b.job_id=j.id AND b.owner<>?))")
        .bind(input.id,team,input.version,Number(actor.admin),actor.key).first<{prompt:string;assignment:string;status:JobStatus;agent:string;title:string|null}>();
      if (!previous) return conflict();
      const record = trashRecordAt({kind:"task",team,title:previous.title ?? previous.prompt,detail:previous.assignment || previous.prompt},now);
      record.id = canceledOfficeWorkId(input.id,input.version+1,previous.status);
      const [updated] = await db.batch([
        db.prepare("UPDATE office_job_log SET status='canceled',closed_at=?,version=version+1 WHERE id=? AND team=? AND version=? AND status<>'canceled' RETURNING id")
          .bind(now,input.id,team,input.version),
        insertTrash(db,[record],"changes()=1"),
        db.prepare(`INSERT INTO office_queue_idle(team,agent,job_id,at) SELECT ?,?,?,? WHERE changes()=1
          ON CONFLICT(team,agent) DO UPDATE SET job_id=excluded.job_id,at=excluded.at`).bind(team,previous.agent,input.id,now),
        db.prepare(`UPDATE office_approval_requests SET status='rejected',decided_at=?,reviewed_by=?,reason='업무를 휴지통으로 이동'
          WHERE status='pending' AND id IN (SELECT request_id FROM office_approval_routing WHERE job_id=?)
          AND EXISTS (SELECT 1 FROM office_trash WHERE id=? AND deleted_at=?)`).bind(now,actor.name,input.id,record.id,now),
        db.prepare(`UPDATE office_agent_runs SET lease='',lease_until=0 WHERE job_id=?
          AND EXISTS (SELECT 1 FROM office_trash WHERE id=? AND deleted_at=?)`).bind(input.id,record.id,now)
      ]) as {results?:unknown[]}[];
      return updated.results?.length ? reply({ok:true}) : conflict();
    }
    if (input.action==="status") {
      const editable = ["queued","running","completed","canceled"];
      if (typeof input.id!=="string" || !Number.isInteger(input.version) || !editable.includes(input.status)) return invalid();
      const terminal=input.status==="completed" || input.status==="canceled";
      const condition = input.status === "canceled"
        ? "status IN ('queued','running','team_review','needs_input')"
        : "status IN ('queued','running') AND NOT EXISTS (SELECT 1 FROM office_agent_runs WHERE job_id=office_job_log.id)";
      const change = db.prepare("UPDATE office_job_log SET status=?,closed_at="+(terminal?"?":"NULL")+",version=version+1 WHERE team=? AND id=? AND version=? AND "+condition+" RETURNING "+jobs)
        .bind(input.status,...(terminal?[now]:[]),team,input.id,input.version);
      if (input.status !== "canceled") {
        const result = await change.first();
        return result ? reply(result) : conflict();
      }
      const previous = await db.prepare(`SELECT j.prompt,j.assignment,j.agent_name AS agentName,j.status,d.title,d.due_at AS dueAt
        FROM office_job_log j LEFT JOIN office_job_deadlines d ON j.id=d.id
        WHERE j.team=? AND j.id=? AND j.version=?`)
        .bind(team,input.id,input.version)
        .first<{prompt:string;assignment:string;agentName:string;status:JobStatus;title:string | null;dueAt:number | null}>();
      if (!previous) return conflict();
      const schedule = previous.dueAt === null ? "" : `${previous.agentName} · 기존 마감 ${officeTimestamp.format(previous.dueAt)} (토론토)`;
      const archived = trashRecordAt({kind:"task",team,title:previous.title ?? previous.prompt,
        detail:[schedule,"업무 취소",previous.assignment].filter(Boolean).join("\n")},now);
      archived.id = canceledOfficeWorkId(input.id,input.version+1,previous.status);
      const [updated] = await db.batch([change, insertTrash(db, [archived], "changes()=1")]) as {results?:unknown[]}[];
      return updated.results?.length ? reply(updated.results[0]) : conflict();
    }
    const prompt=typeof input.prompt==="string" && input.prompt.trim() && input.prompt.length<=24000?input.prompt:"";
    if (!prompt || !Array.isArray(input.targets) || !input.targets.length || input.targets.length>30) return invalid();
    const staff = await readOfficeStaff(db, team);
    const roster = staff?.departments.filter(room => !room.hidden).flatMap(room => room.agents) ?? [];
    const inserts=[];
    for (const target of input.targets) {
      const agent=roster.find(member => member.id === target?.id);
      if (!agent) return invalid();
      const assignment=typeof target.assignment==="string" && target.assignment.length<=24000?target.assignment:"";
      const id = crypto.randomUUID();
      inserts.push(
        db.prepare("INSERT INTO office_job_log VALUES(?,?,?,?,?,?,?,?,?,NULL,1)")
          .bind(id,team,agent.id,agent.name,actor.name,prompt,assignment,"queued",now),
        db.prepare("INSERT INTO office_agent_runs(job_id) VALUES(?)").bind(id),
        db.prepare("INSERT INTO office_execution_owners(job_id,owner,team) VALUES(?,?,?)").bind(id,actor.key,actor.team),
      );
    }
    await db.batch(inserts);
    return reply({ok:true},201);
  }

  if (route==="office-tools") {
    const hasId=typeof input.id==="string";
    if (hasId && !Number.isInteger(input.version)) return invalid();
    const previous=hasId?await db.prepare("SELECT owner,agent FROM office_tools WHERE team=? AND id=?").bind(team,input.id).first<{owner:string;agent:string}>():null;
    if(hasId && !previous) return conflict();
    if (previous && !actor.admin && !previous.agent && previous.owner!==actor.key) return denied();
    if (input.action==="delete") {
      if (!hasId) return invalid();
      const row = await db.prepare("SELECT id,owner,owner_name,agent,agent_name,service,provider,plugin,state,access,version FROM office_tools WHERE team=? AND id=? AND version=?")
        .bind(team,input.id,input.version).first<Omit<Extract<import("../workspace/office-trash").ServerRestore,{type:"tool"}>,"type">>();
      if (!row) return conflict();
      const statements = await db.batch([
        db.prepare("DELETE FROM office_tools WHERE team=? AND id=? AND version=? RETURNING id").bind(team,input.id,input.version),
        insertTrash(db, [trashRecordAt({kind:"settings",team,title:row.service,detail:[row.provider,row.plugin].filter(Boolean).join(" · "),recovery:{type:"tool",...row}},now)], "changes()=1"),
      ]) as {results?:unknown[]}[];
      return statements[0].results?.length ? reply({ok:true}) : conflict();
    }
    const agent=input.agent===""?"":validTarget(input.agent)?input.agent:null;
    const agentName=agent?cleanField(input.agentName,120):"";
    const service=cleanField(input.service,100), plugin=cleanField(input.plugin,160);
    const provider=["claude","codex","web"].includes(input.provider)?input.provider:null;
    if (agent===null || (agent && !agentName) || !service || !provider || !Object.hasOwn(connectionStatuses,input.state)
       || !Object.hasOwn(accessLevels,input.access) || (previous && previous.agent!==agent)) return invalid();
    const fields=[service,provider,plugin,input.state,input.access,now] as [string,string,string,string,string,number];
    if (!hasId) {
      await db.prepare("INSERT INTO office_tools VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)")
        .bind(crypto.randomUUID(),team,actor.key,actor.name,agent,agentName,...fields).run();
      return reply({ok:true},201);
    }
    const updated=await db.prepare("UPDATE office_tools SET service=?,provider=?,plugin=?,state=?,access=?,updated_at=?,version=version+1 WHERE team=? AND id=? AND version=? RETURNING id")
      .bind(...fields,team,input.id,input.version).first();
    return updated?reply({ok:true}):conflict();
  }

  if (input.action==="delete") {
    if (typeof input.id!=="string") return invalid();
    const where = "team=? AND id=? AND ((private=1 AND owner=?) OR (private=0 AND (?=1 OR owner=?)))";
    const scope = [team,input.id,actor.key,Number(actor.admin),actor.key];
    const row = await db.prepare("SELECT id,owner,creator,title,starts_at AS startsAt,private FROM office_events WHERE " + where)
      .bind(...scope).first<{id:string;owner:string;creator:string;title:string;startsAt:number;private:number}>();
    if (!row) return denied();
    const [removed] = await db.batch([
      db.prepare("DELETE FROM office_events WHERE " + where + " RETURNING id").bind(...scope),
      insertTrash(db, [trashRecordAt({kind:"calendar",team,title:row.title,
        detail:easternDateTime(row.startsAt).replace("T"," ") + (row.private ? " · 개인 일정" : " · 공용 일정"),recovery:{type:"event",...row}},now)], "changes()=1"),
    ]) as {results?:unknown[]}[];
    return removed.results?.length ? reply({ok:true}) : denied();
  }
  const personal=input.private===true;
  if (personal && (!actor.admin || team!=="hq")) return denied();
  const title=cleanField(input.title,160);
  const startsAt=easternTimestamp(typeof input.local==="string"?input.local:"");
  if (!title || startsAt===null) return invalid();
  await db.prepare("INSERT INTO office_events VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),team,actor.key,actor.name,title,startsAt,Number(personal)).run();
  return reply({ok:true},201);
}
