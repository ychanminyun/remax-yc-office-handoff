import type {R2Bucket} from "@cloudflare/workers-types";
import {purgeSharedAssets,restoreSharedAsset} from "./shared-assets";
import { isFloorId } from "../app/street/district";
import { cleanField, validTarget } from "../workspace/office-management";
import { canceledOfficeWork, trashLabels, trashPageSize, type ServerRestore, type TrashInput, type TrashItem } from "../workspace/office-trash";
import { promptExpiry } from "../workspace/prompt-documents";
import { purgeExpiredPrompts } from "./office-prompts";
import { liveTrash, restoreSnapshot } from "./office-trash-restore";
import type { Database } from "./team-registry";

export const trashSchema = [
  "CREATE TABLE IF NOT EXISTS office_trash (id TEXT PRIMARY KEY, kind TEXT NOT NULL, team TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, deleted_at INTEGER NOT NULL, purge_at INTEGER NOT NULL, request_id TEXT)",
  "CREATE TABLE IF NOT EXISTS office_queue_idle(team TEXT NOT NULL,agent TEXT NOT NULL,job_id TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(team,agent))",
  "CREATE INDEX IF NOT EXISTS office_trash_expiry ON office_trash(purge_at)",
  "CREATE INDEX IF NOT EXISTS office_trash_recent ON office_trash(deleted_at DESC,id)",
];

export function trashRecordAt(input: TrashInput, now: number) {
  const { recovery, ...fields } = input;
  const detail = fields.detail.slice(0, 24000);
  return { ...fields, title: input.title.trim().slice(0, 160), detail: recovery ? JSON.stringify({ detail, recovery }) : detail,
    id: (recovery ? "restore:" : "") + crypto.randomUUID(), deletedAt: now, purgeAt: promptExpiry(now) };
}

export function insertTrash(db: Database, items: (TrashItem & { requestId?: string })[], condition = "1", values: (number | string)[] = []) {
  return db.prepare("INSERT INTO office_trash (id,kind,team,title,detail,deleted_at,purge_at,request_id)"
    + " SELECT json_extract(value,'$.id'),json_extract(value,'$.kind'),json_extract(value,'$.team'),"
    + " json_extract(value,'$.title'),json_extract(value,'$.detail'),json_extract(value,'$.deletedAt'),"
    + " json_extract(value,'$.purgeAt'),json_extract(value,'$.requestId') FROM json_each(?) WHERE "
    + condition + " ON CONFLICT(id) DO NOTHING").bind(JSON.stringify(items), ...values);
}

export async function purgeExpiredTrash(db: Database, now = Date.now()) {
  const expiredJobs = `SELECT j.id FROM office_job_log j JOIN office_trash t
    ON t.id GLOB ('office-job:'||j.id||':'||j.version||':*') AND t.team=j.team AND t.deleted_at=j.closed_at
    WHERE j.status='canceled' AND t.purge_at<=?`;
  await db.batch([
    db.prepare("DELETE FROM office_approval_requests WHERE status='rejected' AND id IN (SELECT request_id FROM office_approval_routing WHERE job_id IN (" + expiredJobs + "))").bind(now),
    db.prepare("DELETE FROM office_approval_routing WHERE job_id IN (" + expiredJobs + ")").bind(now),
    db.prepare("DELETE FROM office_agent_runs WHERE job_id IN (" + expiredJobs + ")").bind(now),
    db.prepare("DELETE FROM office_bridge_jobs WHERE job_id IN (" + expiredJobs + ")").bind(now),
    db.prepare("DELETE FROM office_job_starts WHERE job_id IN (" + expiredJobs + ")").bind(now),
    db.prepare("DELETE FROM office_job_deadlines WHERE id IN (" + expiredJobs + ")").bind(now),
    db.prepare("DELETE FROM office_job_log WHERE id IN (" + expiredJobs + ")").bind(now),
    db.prepare("DELETE FROM office_approval_routing WHERE request_id IN (SELECT request_id FROM office_trash WHERE purge_at<=?)").bind(now),
    db.prepare("DELETE FROM office_approval_requests WHERE status='rejected' AND id IN (SELECT request_id FROM office_trash WHERE purge_at<=?)").bind(now),
    db.prepare("DELETE FROM office_trash WHERE purge_at<=?").bind(now),
  ]);
}

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const denied = () => reply({ error: "이 휴지통을 관리할 권한이 없어요." }, 403);
type StoredTrash = TrashItem & { requestId: string | null };
const conflict = () => reply({ error: "항목이 변경됐거나 보관 기간이 지났어요. 부서가 필요한 직원은 부서를 먼저 복구해 주세요." }, 409);

export async function officeTrash(req: Request, db: Database, admin: boolean, own: string | undefined, bucket?:R2Bucket, actorKey = "") {
  if (!admin && !own) return denied();
  const params = new URL(req.url).searchParams;
  const now = Date.now();
  const scoped = admin ? "" : " AND team=?";
  const scope = admin ? [] : [own!];
  const privateSnapshot = `CASE WHEN id LIKE 'restore:%' THEN
    CASE WHEN json_extract(detail,'$.recovery.type')='event' AND json_extract(detail,'$.recovery.private')=1
      OR json_extract(detail,'$.recovery.type')='tool' AND json_extract(detail,'$.recovery.agent')=''
    THEN json_extract(detail,'$.recovery.owner')=? ELSE 1 END ELSE 1 END`;
  const unions = `SELECT id,kind,team,title,detail,deleted_at AS deletedAt,purge_at AS purgeAt,request_id AS requestId
    FROM office_trash WHERE purge_at>?${scoped} AND ${privateSnapshot}
    AND (?=1 OR NOT EXISTS(SELECT 1 FROM office_bridge_jobs b WHERE
      office_trash.id GLOB ('office-job:'||b.job_id||':*') AND b.owner<>?))
    UNION ALL SELECT 'prompt:'||id,'prompt',team,title,body,trashed_at,purge_at,NULL
    FROM office_prompt_library WHERE purge_at>?${scoped}
    UNION ALL SELECT 'asset:'||id,'asset',team,title,note,deleted_at,purge_at,NULL
    FROM office_shared_assets WHERE purge_at>?${scoped}${admin ? '' : " AND visibility='shared'"}`;
  const bindings = [now, ...scope, actorKey, Number(admin), actorKey, now, ...scope, now, ...scope];
  const find = (id: string) => db.prepare("SELECT * FROM (" + unions + ") WHERE id=?").bind(...bindings,id).first<StoredTrash>();
  if (req.method === "GET") {
    await Promise.all([purgeExpiredTrash(db, now), purgeExpiredPrompts(db, now)]);
    const id = params.get("id");
    if (id) {
      const item = await find(id);
      if (!item) return reply({ error: "휴지통에서 항목을 찾을 수 없어요." }, 404);
      const { requestId, ...entry } = item;
      return reply({ ...entry, detail: id.startsWith("restore:") ? JSON.parse(entry.detail).detail : entry.detail });
    }
    const kind = params.get("kind") ?? "all";
    const offset = Number(params.get("offset") ?? 0);
    if ((kind !== "all" && !Object.hasOwn(trashLabels, kind)) || !Number.isSafeInteger(offset) || offset < 0) {
      return reply({ error: "조회 조건을 확인해 주세요." }, 400);
    }
    const rows = await db.prepare("SELECT id,kind,team,title,deletedAt,purgeAt,requestId FROM (" + unions + ")"
      + (kind === "all" ? "" : " WHERE kind=?") + " ORDER BY deletedAt DESC,id DESC LIMIT ? OFFSET ?")
      .bind(...bindings, ...(kind === "all" ? [] : [kind]), trashPageSize + 1, offset).all<Omit<StoredTrash, "detail">>();
    return reply({
      items: rows.results.slice(0, trashPageSize).map(({ requestId, ...item }) => ({
        ...item, canRestore: item.kind === "asset" || item.id.startsWith("prompt:") || item.id.startsWith("restore:")
          || Boolean(requestId || canceledOfficeWork(item.id)),
      })),
      more: rows.results.length > trashPageSize,
    });
  }

  if (req.method !== "POST") return reply({ error: "지원하지 않는 요청이에요." }, 405);
  const text = await req.text();
  if (text.length > 58000) return reply({ error: "항목이 너무 커요." }, 413);
  let data;
  try { data = JSON.parse(text); } catch { return reply({ error: "삭제 정보를 확인해 주세요." }, 400); }
  if (data?.action === "archive") {
    const title = cleanField(data.title, 160);
    const allowed = ["task", "memo", "calendar", "settings"];
    if (!title || !allowed.includes(data.kind) || !isFloorId(data.team) || !validTarget(data.id)
      || typeof data.detail !== "string" || data.detail.length > 24000) return reply({ error: "삭제 정보를 확인해 주세요." }, 400);
    if (!admin && data.team !== own) return denied();
    const deletedAt = Number.isSafeInteger(data.deletedAt) && data.deletedAt > 0 ? Math.min(now, data.deletedAt) : now;
    const purgeAt = promptExpiry(deletedAt);
    if (purgeAt > now) await insertTrash(db, [{
      id: data.id, team: data.team, kind: data.kind, title, detail: data.detail, deletedAt, purgeAt,
    }]).run();
    return reply({ ok: true }, 201);
  }
  const { id, action } = data ?? {};
  if ((action !== "restore" && action !== "purge") || typeof id !== "string" || id.length > 170) {
    return reply({ error: "휴지통 항목을 확인해 주세요." }, 400);
  }
  const item = await find(id);
  if (!item) return reply({ error: "휴지통에서 항목을 찾을 수 없어요." }, 404);
  if (action === "restore") {
    if (id.startsWith("asset:")) return await restoreSharedAsset(db,id.slice(6),now) ? reply({ok:true}) : conflict();
    if (id.startsWith("prompt:")) {
      const restored = await db.prepare("UPDATE office_prompt_library SET trashed_at=NULL,purge_at=NULL,updated_at=?,version=version+1 WHERE id=? AND purge_at>? RETURNING id")
        .bind(now,id.slice(7),now).first();
      return restored ? reply({ok:true}) : conflict();
    }
    const job = canceledOfficeWork(id);
    const changes = id.startsWith("restore:") ? await restoreSnapshot(db, item, JSON.parse(item.detail).recovery as ServerRestore, now)
      : job ? [
          db.prepare(`UPDATE office_job_log SET status=?,closed_at=CASE WHEN ? IN ('completed','human_approved') THEN closed_at ELSE NULL END,version=version+1
            WHERE id=? AND version=? AND status='canceled' AND closed_at=? AND ${liveTrash} RETURNING id`)
            .bind(job.status,job.status,job.id,job.version,item.deletedAt,id,now),
          db.prepare(`UPDATE office_approval_requests SET status='pending',reviewed_by='',reason='',decided_at=NULL
            WHERE ?='awaiting_approval' AND status='rejected' AND decided_at=?
            AND id IN (SELECT request_id FROM office_approval_routing WHERE job_id=?)
            AND EXISTS(SELECT 1 FROM office_job_log WHERE id=? AND version=? AND status='awaiting_approval')
            AND ${liveTrash}`).bind(job.status,item.deletedAt,job.id,job.id,job.version+1,id,now),
          db.prepare(`DELETE FROM office_job_starts WHERE job_id=? AND ?='queued'
            AND EXISTS(SELECT 1 FROM office_job_log WHERE id=? AND version=? AND status='queued') AND ${liveTrash}`)
            .bind(job.id,job.status,job.id,job.version+1,id,now),
          db.prepare(`DELETE FROM office_trash WHERE id=? AND
            EXISTS(SELECT 1 FROM office_job_log WHERE id=? AND version=? AND status=?)`).bind(id,job.id,job.version+1,job.status),
        ] : item.requestId ? [
          db.prepare(`UPDATE office_approval_requests SET status='pending',reviewed_by='',reason='',decided_at=NULL
            WHERE id=? AND team=? AND status='rejected' AND decided_at=? AND ${liveTrash} RETURNING id`)
            .bind(item.requestId,item.team,item.deletedAt,id,now),
          db.prepare(`UPDATE office_job_log SET status='awaiting_approval',closed_at=NULL,version=version+1
            WHERE id=(SELECT job_id FROM office_approval_routing WHERE request_id=?)
            AND team=? AND status='canceled' AND closed_at=?
            AND EXISTS(SELECT 1 FROM office_approval_requests WHERE id=? AND status='pending')`)
            .bind(item.requestId,item.team,item.deletedAt,item.requestId),
          db.prepare("DELETE FROM office_trash WHERE id=? AND EXISTS(SELECT 1 FROM office_approval_requests WHERE id=? AND status='pending')")
            .bind(id,item.requestId),
        ] : [];
    if (!changes.length) return conflict();
    const [updated] = await db.batch(changes) as { results?: unknown[] }[];
    return updated.results?.length ? reply({ ok: true }) : conflict();
  }
  if (id.startsWith("asset:")) {
    await db.prepare("UPDATE office_shared_assets SET purge_at=? WHERE id=? AND purge_at>?").bind(now,id.slice(6),now).run();
    await purgeSharedAssets(db,bucket,now);
  } else if (id.startsWith("prompt:")) {
    await db.prepare("UPDATE office_prompt_library SET purge_at=? WHERE id=? AND purge_at>?").bind(now,id.slice(7),now).run();
    await purgeExpiredPrompts(db,now);
  } else {
    await db.prepare("UPDATE office_trash SET purge_at=? WHERE id=? AND purge_at>?").bind(now,id,now).run();
    await purgeExpiredTrash(db,now);
  }
  return reply({ ok: true });
}
