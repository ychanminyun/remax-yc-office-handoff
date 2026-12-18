import { isLoungeId, parseLoungeChange, plannedLoungeMessages, type LoungeIdea, type LoungeMessage, type LoungeThread } from "../workspace/office-lounge";
import { readOfficeStaff } from "./office-staff";
import type { Database } from "./team-registry";

export const loungeSchema = [
  "CREATE TABLE IF NOT EXISTS office_lounge_threads(id TEXT PRIMARY KEY,team TEXT NOT NULL,topic TEXT NOT NULL,creator TEXT NOT NULL,created_by TEXT NOT NULL,created_at INTEGER NOT NULL,ends_at INTEGER NOT NULL,stopped_at INTEGER,agent_count INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_lounge_thread_order ON office_lounge_threads(team,created_at DESC,id DESC)",
  "CREATE TABLE IF NOT EXISTS office_lounge_messages(id TEXT PRIMARY KEY,thread TEXT NOT NULL,author_key TEXT NOT NULL,author TEXT NOT NULL,kind TEXT NOT NULL,room TEXT NOT NULL,text TEXT NOT NULL,at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS office_lounge_message_order ON office_lounge_messages(thread,at,id)",
  "CREATE TABLE IF NOT EXISTS office_lounge_ideas(id TEXT PRIMARY KEY,thread TEXT NOT NULL,message_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL DEFAULT 'pending',version INTEGER NOT NULL DEFAULT 1,reviewer TEXT NOT NULL DEFAULT '',reviewed_at INTEGER)",
  "CREATE INDEX IF NOT EXISTS office_lounge_idea_thread ON office_lounge_ideas(thread)",
];

type Actor = { admin: boolean; name: string; key: string };
type ThreadRecord = LoungeThread & { creator: string };
const threadFields = "id,topic,created_by AS createdBy,created_at AS createdAt,ends_at AS endsAt,stopped_at AS stoppedAt,agent_count AS agentCount";
const visibleAt = "at<=? AND (kind<>'agent' OR at<=?)";
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const invalid = () => reply({ error: "대화 입력을 확인해 주세요." }, 400);
const missing = () => reply({ error: "이 사무실에서 대화를 찾을 수 없어요." }, 404);
const denied = () => reply({ error: "이 대화를 변경할 권한이 없어요." }, 403);
const conflict = () => reply({ error: "이미 변경된 항목이에요. 최신 내용을 확인해 주세요." }, 409);

export async function officeLounge(request: Request, db: Database, actor: Actor, team: string, params: URLSearchParams): Promise<Response> {
  if (team === "all") return invalid();
  const now = Date.now();
  const readThread = (id: string) => db.prepare("SELECT " + threadFields + ",creator FROM office_lounge_threads WHERE team=? AND id=?")
    .bind(team,id).first<ThreadRecord>();

  if (request.method === "GET") {
    const id = params.get("thread");
    if (id === null) {
      const rows = await db.prepare("SELECT " + threadFields + " FROM office_lounge_threads WHERE team=? ORDER BY created_at DESC,id DESC LIMIT 50")
        .bind(team).all<LoungeThread>();
      return reply({ threads: rows.results, canReview: actor.admin });
    }
    if (!isLoungeId(id)) return invalid();
    const record = await readThread(id);
    if (!record) return missing();
    const { creator, ...thread } = record;
    const [messages, ideas] = await db.batch([
      db.prepare("SELECT id,author,kind,room,text,at FROM office_lounge_messages WHERE thread=? AND " + visibleAt
        + " ORDER BY at DESC,id DESC LIMIT 300").bind(id, now, thread.stoppedAt ?? now),
      db.prepare("SELECT i.id,i.message_id AS messageId,m.text,m.author,i.status,i.version,i.reviewer,i.reviewed_at AS reviewedAt"
        + " FROM office_lounge_ideas i JOIN office_lounge_messages m ON m.id=i.message_id WHERE i.thread=? ORDER BY m.at DESC,i.id")
        .bind(id),
    ]) as [{ results: LoungeMessage[] }, { results: LoungeIdea[] }];
    return reply({ thread, messages: messages.results.reverse(), ideas: ideas.results, canStop: actor.admin || creator === actor.key });
  }

  if (request.method !== "POST") return reply({ error: "지원하지 않는 요청이에요." }, 405);
  const raw = await request.text();
  if (raw.length > 16000) return invalid();
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return invalid(); }
  const input = parseLoungeChange(payload);
  if (!input) return invalid();
  if (input.action === "start") {
    const existing = await readThread(input.id);
    if (existing) return existing.creator === actor.key && existing.topic === input.topic ? reply({ id: input.id }) : conflict();
    const office = await readOfficeStaff(db, team);
    if (!office) return missing();
    const roster = office.departments.filter(room => !room.hidden).flatMap(room =>
      room.agents.map(agent => ({ id: agent.id, name: agent.name, room: room.name })));
    const members = input.members.flatMap(id => roster.filter(agent => agent.id === id).slice(0,1));
    if (members.length !== input.members.length) return invalid();
    const planned = plannedLoungeMessages(input.id, input.topic, members, input.turns, now);
    try {
      await db.batch([
        db.prepare("INSERT INTO office_lounge_threads VALUES(?,?,?,?,?,?,?,NULL,?)")
          .bind(input.id, team, input.topic, actor.key, actor.name, now, planned.at(-1)?.at ?? now, members.length),
        ...planned.map(message => db.prepare("INSERT INTO office_lounge_messages VALUES(?,?,?,?,?,?,?,?)")
          .bind(message.id, input.id, "", message.author, message.kind, message.room, message.text, message.at)),
      ]);
    } catch (error) {
      const duplicate = await readThread(input.id);
      if (!duplicate) throw error;
      return duplicate.creator === actor.key && duplicate.topic === input.topic ? reply({ id: input.id }) : conflict();
    }
    return reply({ id: input.id }, 201);
  }

  const thread = await readThread(input.thread);
  if (!thread) return missing();

  if (input.action === "stop") {
    if (!actor.admin && thread.creator !== actor.key) return denied();
    await db.prepare("UPDATE office_lounge_threads SET stopped_at=? WHERE id=? AND stopped_at IS NULL AND ends_at>?")
      .bind(now, thread.id, now).run();
    return reply({ ok: true });
  }

  if (input.action === "post") {
    const saved = await db.prepare("INSERT INTO office_lounge_messages VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id")
      .bind(input.id, thread.id, actor.key, actor.name, actor.admin ? "admin" : "human", "", input.text, now).first<{ id: string }>();
    if (saved) return reply({ ok: true }, 201);
    const previous = await db.prepare("SELECT id FROM office_lounge_messages WHERE id=? AND thread=? AND author_key=? AND text=?")
      .bind(input.id, thread.id, actor.key, input.text).first<{ id: string }>();
    return previous ? reply({ ok: true }) : conflict();
  }

  if (input.action === "idea") {
    const idea = await db.prepare("INSERT INTO office_lounge_ideas(id,thread,message_id)"
      + " SELECT ?,thread,id FROM office_lounge_messages WHERE thread=? AND id=? AND " + visibleAt
      + " ON CONFLICT DO NOTHING RETURNING id")
      .bind(input.id, thread.id, input.messageId, now, thread.stoppedAt ?? now).first<{ id: string }>();
    if (idea) return reply({ ok: true }, 201);
    const previous = await db.prepare("SELECT id FROM office_lounge_ideas WHERE thread=? AND message_id=?")
      .bind(thread.id, input.messageId).first<{ id: string }>();
    return previous ? reply({ ok: true }) : missing();
  }

  if (!actor.admin) return denied();
  const updated = await db.prepare("UPDATE office_lounge_ideas SET status=?,version=version+1,reviewer=?,reviewed_at=?"
    + " WHERE thread=? AND id=? AND version=? RETURNING id")
    .bind(input.status, actor.name, now, thread.id, input.id, input.version).first<{ id: string }>();
  return updated ? reply({ ok: true }) : conflict();
}
