import { easternTimestamp } from "../workspace/attendance";
import { cleanField, validTarget } from "../workspace/office-management";
import { dateRange, type OfficeDeadline } from "../workspace/work-calendar";
import { readOfficeFloor } from "./office-floor-snapshot";
import type { Database } from "./team-registry";

export const workCalendarSchema = [
  `CREATE TABLE IF NOT EXISTS office_job_deadlines (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, due_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1,
    source TEXT, source_url TEXT, publish_at INTEGER, all_day INTEGER NOT NULL DEFAULT 0, manual INTEGER NOT NULL DEFAULT 0, withdrawn INTEGER NOT NULL DEFAULT 0,
    lease_until INTEGER, retry_at INTEGER
  )`.replace(/\s*\n\s*/g," "),
  "CREATE INDEX IF NOT EXISTS office_job_deadlines_due ON office_job_deadlines(due_at)",
  "CREATE INDEX IF NOT EXISTS office_job_deadlines_publish ON office_job_deadlines(publish_at)",
];

export const calendarReply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function calendarAgent(db: Database, team: string, id: string) {
  const floor = await readOfficeFloor(db, team);
  return floor?.rooms.filter(room => !room.hidden).flatMap(room => room.agents).find(agent => agent.id === id);
}

export async function officeDeadlines(req: Request, db: Database, team: string, actorName: string) {
  const params = new URL(req.url).searchParams;
  if (req.method === "GET") {
    const range = dateRange(params.get("from") ?? "", params.get("until") ?? "");
    if (!range) return calendarReply({error:"조회할 날짜를 확인해 주세요."}, 400);
    const rows = await db.prepare(`SELECT d.id,d.title,d.due_at AS dueAt,d.version,d.source_url AS sourceUrl,d.all_day AS allDay,
      CASE WHEN d.withdrawn=0 THEN d.publish_at ELSE NULL END AS publishAt,
      j.team,j.agent,j.agent_name AS agentName,j.status,j.version AS jobVersion,j.assignment AS instructions,
      (j.status='queued' AND d.source IS NULL) AS editable,COALESCE(NULLIF(a.result,''), CASE WHEN j.status='completed' THEN j.assignment END) AS report
      FROM office_job_deadlines d JOIN office_job_log j ON j.id=d.id LEFT JOIN office_agent_runs a ON a.job_id=j.id
      WHERE (?=1 OR j.status<>'canceled') AND (d.due_at>=? AND d.due_at<? OR d.withdrawn=0 AND d.publish_at>=? AND d.publish_at<?)
      ${team === "all" ? "" : "AND j.team=?"} ORDER BY d.due_at,d.id`)
      .bind(Number(params.get("canceled") === "1"),...range,...range,...(team === "all" ? [] : [team])).all<OfficeDeadline>();
    return calendarReply(rows.results);
  }
  if (req.method !== "POST") return calendarReply({error:"지원하지 않는 요청이에요."}, 405);
  if (team === "all") return calendarReply({error:"업무의 사무실을 선택해 주세요."}, 400);
  const input = await req.json().catch(() => null) as Record<string, unknown> | null;
  const due = easternTimestamp(typeof input?.local === "string" ? input.local : "");
  if (!input || due === null) return calendarReply({error:"토론토 날짜와 시각을 확인해 주세요."}, 400);
  if (input.action === "move") {
    if (!validTarget(input.id) || !Number.isSafeInteger(input.version)) return calendarReply({error:"업무를 다시 선택해 주세요."}, 400);
    const result = await db.prepare(`UPDATE office_job_deadlines SET due_at=?,manual=1,version=version+1 WHERE id=? AND version=?
      AND (publish_at IS NULL OR publish_at>? AND lease_until IS NULL)
      AND EXISTS (SELECT 1 FROM office_job_log WHERE id=? AND team=? AND (status='queued' OR status='running' AND source IS NULL))
      RETURNING id`).bind(due,input.id,Number(input.version),due,input.id,team).first();
    return result ? calendarReply({ok:true}) : calendarReply({error:"게시일 이전의 날짜를 선택해 주세요. 다른 화면에서 변경됐다면 새로고침해 주세요."}, 409);
  }
  if (input.action === "edit") {
    const title = cleanField(input.title, 160);
    const instructions = typeof input.instructions === "string" && input.instructions.length <= 4000 ? input.instructions.trim() : null;
    if (!title || instructions === null || !validTarget(input.id) || !Number.isSafeInteger(input.version) || !Number.isSafeInteger(input.jobVersion)) {
      return calendarReply({error:"업무 제목과 내용을 확인해 주세요."}, 400);
    }
    const [updated] = await db.batch([
      db.prepare(`UPDATE office_job_deadlines SET title=?,due_at=?,manual=1,version=version+1
        WHERE id=? AND version=? AND source IS NULL AND EXISTS (
          SELECT 1 FROM office_job_log j WHERE j.id=office_job_deadlines.id AND j.team=? AND j.version=? AND j.status='queued'
        ) RETURNING id`).bind(title,due,input.id,Number(input.version),team,Number(input.jobVersion)),
      db.prepare(`UPDATE office_job_log SET prompt=?,assignment=?,version=version+1
        WHERE id=? AND team=? AND version=? AND status='queued' AND changes()=1`)
        .bind(title,instructions,input.id,team,Number(input.jobVersion)),
    ]) as { results?: unknown[] }[];
    return updated.results?.length ? calendarReply({ok:true}) : calendarReply({error:"업무가 시작됐거나 다른 화면에서 변경됐어요. 최신 일정을 다시 열어 주세요."}, 409);
  }
  if (input.action === "create") {
    const title = cleanField(input.title, 160);
    const agent = title && validTarget(input.agent) ? await calendarAgent(db,team,input.agent) : null;
    const instructions = typeof input.instructions === "string" && input.instructions.length <= 4000 ? input.instructions.trim() : "";
    if (!agent) return calendarReply({error:"업무 제목과 담당 에이전트를 확인해 주세요."}, 400);
    const id = crypto.randomUUID();
    await db.batch([
      db.prepare("INSERT INTO office_job_log VALUES(?,?,?,?,?,?,?,?,?,NULL,1)").bind(id,team,agent.id,agent.name,actorName,title,instructions,"queued",Date.now()),
      db.prepare("INSERT INTO office_job_deadlines(id,title,due_at) VALUES(?,?,?)").bind(id,title,due),
      db.prepare("INSERT INTO office_agent_runs(job_id) VALUES(?)").bind(id),
    ]);
    return calendarReply({id}, 201);
  }
  return calendarReply({error:"지원하지 않는 일정 변경이에요."}, 400);
}

export async function officeJobCounts(req: Request, db: Database, team: string) {
  if (req.method !== "GET") return calendarReply({error:"지원하지 않는 요청이에요."},405);
  const rows = await db.prepare(`SELECT agent,status,COUNT(*) AS count FROM office_job_log
    WHERE status IN ('queued','running','team_review','awaiting_approval','needs_input') ${team === "all" ? "" : "AND team=?"} GROUP BY agent,status`)
    .bind(...(team === "all" ? [] : [team])).all();
  return calendarReply(rows.results);
}
