import type {R2Bucket} from "@cloudflare/workers-types";
import {purgeSharedAssets,restoreSharedAsset} from "./shared-assets";
import { isFloorId } from "../app/street/district";
import { cleanField, validTarget } from "../workspace/office-management";
import { canceledOfficeWork, trashLabels, trashPageSize, type TrashInput, type TrashItem } from "../workspace/office-trash";
import { promptExpiry } from "../workspace/prompt-documents";
import { purgeExpiredPrompts, privateContentPromptOffices } from "./office-prompts";
import type { Database } from "./team-registry";

export const trashSchema = [
  "CREATE TABLE IF NOT EXISTS office_trash (id TEXT PRIMARY KEY, kind TEXT NOT NULL, team TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, deleted_at INTEGER NOT NULL, purge_at INTEGER NOT NULL, request_id TEXT)",
  "CREATE INDEX IF NOT EXISTS office_trash_expiry ON office_trash(purge_at)",
  "CREATE INDEX IF NOT EXISTS office_trash_recent ON office_trash(deleted_at DESC,id)",
];

export function trashRecordAt(input: TrashInput, now: number) {
  return { ...input, title: input.title.trim().slice(0, 160), detail: input.detail.slice(0, 24000), id: crypto.randomUUID(), deletedAt: now, purgeAt: promptExpiry(now) };
}

export function insertTrash(db: Database, items: (TrashItem & { requestId?: string })[], condition = "1", values: (number | string)[] = []) {
  return db.prepare("INSERT INTO office_trash (id,kind,team,title,detail,deleted_at,purge_at,request_id)"
    + " SELECT json_extract(value,'$.id'),json_extract(value,'$.kind'),json_extract(value,'$.team'),"
    + " json_extract(value,'$.title'),json_extract(value,'$.detail'),json_extract(value,'$.deletedAt'),"
    + " json_extract(value,'$.purgeAt'),json_extract(value,'$.requestId') FROM json_each(?) WHERE "
    + condition + " ON CONFLICT(id) DO NOTHING").bind(JSON.stringify(items), ...values);
}

export async function purgeExpiredTrash(db: Database, now = Date.now()) {
  await db.batch([
    db.prepare("DELETE FROM office_approval_routing WHERE request_id IN (SELECT request_id FROM office_trash WHERE purge_at<=?)").bind(now),
    db.prepare("DELETE FROM office_approval_requests WHERE status='rejected' AND id IN (SELECT request_id FROM office_trash WHERE purge_at<=?)").bind(now),
    db.prepare("DELETE FROM office_trash WHERE purge_at<=?").bind(now),
  ]);
}

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const denied = () => reply({ error: "관리자만 휴지통을 관리할 수 있어요." }, 403);

export async function officeTrash(req: Request, db: Database, admin: boolean, own: string | undefined, bucket?:R2Bucket) {
  if (!admin && !own) return denied();
  const params = new URL(req.url).searchParams;
  const now = Date.now();

  if (req.method === "GET") {
    if (!admin) return denied();
    await Promise.all([purgeExpiredTrash(db, now), purgeExpiredPrompts(db, now)]);
    const id = params.get("id");
    if (id) {
      const item = id.startsWith("asset:")
        ? await db.prepare("SELECT 'asset:'||id AS id,'asset' AS kind,team,title,note AS detail,deleted_at AS deletedAt,purge_at AS purgeAt FROM office_shared_assets WHERE id=? AND purge_at>?").bind(id.slice(6),now).first<TrashItem>()
        : id.startsWith("prompt:")
        ? await db.prepare("SELECT 'prompt:'||id AS id,'prompt' AS kind,team,title,body AS detail,trashed_at AS deletedAt,purge_at AS purgeAt"
          + " FROM office_prompt_library WHERE id=? AND purge_at>? AND " + privateContentPromptOffices).bind(id.slice(7), now).first<TrashItem>()
        : await db.prepare("SELECT id,kind,team,title,detail,deleted_at AS deletedAt,purge_at AS purgeAt FROM office_trash WHERE id=? AND purge_at>?")
          .bind(id, now).first<TrashItem>();
      return item ? reply(item) : reply({ error: "휴지통에서 항목을 찾을 수 없어요." }, 404);
    }
    const kind = params.get("kind") ?? "all";
    const offset = Number(params.get("offset") ?? 0);
    if ((kind !== "all" && !Object.hasOwn(trashLabels, kind)) || !Number.isSafeInteger(offset) || offset < 0) {
      return reply({ error: "조회 조건을 확인해 주세요." }, 400);
    }
    const unions = "SELECT id,kind,team,title,deleted_at AS deletedAt,purge_at AS purgeAt FROM office_trash WHERE purge_at>?"
      + " UNION ALL SELECT 'prompt:'||id,'prompt',team,title,trashed_at,purge_at FROM office_prompt_library WHERE purge_at>? AND " + privateContentPromptOffices
      + " UNION ALL SELECT 'asset:'||id,'asset',team,title,deleted_at,purge_at FROM office_shared_assets WHERE purge_at>?";
    const rows = await db.prepare("SELECT * FROM (" + unions + ")" + (kind === "all" ? "" : " WHERE kind=?")
      + " ORDER BY deletedAt DESC,id DESC LIMIT ? OFFSET ?")
      .bind(now, now, now, ...(kind === "all" ? [] : [kind]), trashPageSize + 1, offset).all<Omit<TrashItem, "detail">>();
    return reply({
      items: rows.results.slice(0, trashPageSize).map(item => ({ ...item, canRestore: item.kind==="asset" || Boolean(canceledOfficeWork(item.id)) })),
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
  if (!admin) return denied();
  if (data?.action === "restore" && typeof data.id === "string") {
    if(data.id.startsWith("asset:")) return await restoreSharedAsset(db,data.id.slice(6),now)
      ? reply({ok:true}) : reply({error:"자료가 이미 복구되었거나 보관 기간이 끝났어요."},409);
    const job = canceledOfficeWork(data.id);
    if (!job) return reply({ error: "되돌릴 업무를 확인해 주세요." }, 400);
    const [updated] = await db.batch([
      db.prepare(`UPDATE office_job_log SET status=?,closed_at=NULL,version=version+1
        WHERE id=? AND version=? AND status='canceled'
        AND EXISTS (SELECT 1 FROM office_job_deadlines WHERE id=office_job_log.id AND withdrawn=0)
        AND EXISTS (SELECT 1 FROM office_trash
          WHERE id=? AND kind='task' AND team=office_job_log.team AND deleted_at=office_job_log.closed_at AND purge_at>?)
        RETURNING id`).bind(job.status,job.id,job.version,data.id,now),
      db.prepare("DELETE FROM office_trash WHERE id=? AND changes()=1").bind(data.id),
    ]) as { results?: unknown[] }[];
    return updated.results?.length ? reply({ ok: true }) : reply({ error: "업무가 이미 변경됐거나 복구 기간이 지났어요." }, 409);
  }
  if (data?.action !== "purge" || typeof data.id !== "string" || data.id.length > 170) {
    return reply({ error: "삭제할 항목을 확인해 주세요." }, 400);
  }
  const id = data.id;
  if (id.startsWith("asset:")) {
    await db.prepare("UPDATE office_shared_assets SET purge_at=? WHERE id=? AND deleted_at IS NOT NULL").bind(now,id.slice(6)).run();
    await purgeSharedAssets(db,bucket,now);
  } else if (id.startsWith("prompt:")) {
    await db.batch([
      db.prepare("DELETE FROM office_prompts WHERE id IN (SELECT id FROM office_prompt_library WHERE id=? AND trashed_at IS NOT NULL AND " + privateContentPromptOffices + ")").bind(id.slice(7)),
      db.prepare("DELETE FROM office_prompt_library WHERE id=? AND trashed_at IS NOT NULL AND " + privateContentPromptOffices).bind(id.slice(7)),
    ]);
  } else {
    await db.batch([
      db.prepare("DELETE FROM office_approval_routing WHERE request_id IN (SELECT request_id FROM office_trash WHERE id=?)").bind(id),
      db.prepare("DELETE FROM office_approval_requests WHERE status='rejected' AND id IN (SELECT request_id FROM office_trash WHERE id=?)").bind(id),
      db.prepare("DELETE FROM office_trash WHERE id=?").bind(id),
    ]);
  }
  return reply({ ok: true });
}
