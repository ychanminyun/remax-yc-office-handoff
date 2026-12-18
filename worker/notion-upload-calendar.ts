import { easternTimestamp } from "../workspace/attendance";
import { calendarDay, dayTime, shiftDay } from "../workspace/work-calendar";
import type { NotionUpload, NotionUploadCalendar } from "../workspace/notion-upload-types";
import { entityId, notionRequest, notionUrl } from "./notion-shorts";
import type { Database } from "./team-registry";
import { beginNotionOAuth, calendarGrant, configureNotionOAuth, notionOAuthAvailable, oauthResponse,
  oauthRow, receiveNotionGrant, refreshCalendarGrant, type NotionOAuthEnv } from "./notion-calendar-oauth";

export type NotionUploadEnv = NotionOAuthEnv & { NOTION_UPLOAD_CALENDAR_TOKEN?: string; NOTION_UPLOAD_DATABASE?: string; NOTION_UPLOAD_SCHEDULE_URL?: string };

export const notionUploadSchema = [
  "CREATE TABLE IF NOT EXISTS office_notion_upload_calendar (id INTEGER PRIMARY KEY, entries TEXT NOT NULL DEFAULT '[]', synced_at INTEGER, issue TEXT NOT NULL DEFAULT '', lease_until INTEGER NOT NULL DEFAULT 0)",
];

type RichText = { plain_text?: string; href?: string | null; text?: { content?: string; link?: {url?: string} | null } };
type Tag = { name?: string };
type Property = {
  type?: string;
  date?: { start?: string; end?: string | null; time_zone?: string | null } | null;
  title?: RichText[];
  rich_text?: RichText[];
  status?: Tag | null;
  select?: Tag | null;
  multi_select?: Tag[];
  people?: Tag[];
  number?: number | null;
  url?: string | null;
  files?: {type:string; external?:{url:string}; file?:{url:string}}[];
};
type Page = { id?: string; url?: string; archived?: boolean; in_trash?: boolean; properties?: Record<string, Property> };
type List<T> = {results: T[]; has_more?: boolean; next_cursor?: string};

const text = (parts: RichText[] = []) => parts.map(part => part.plain_text ?? part.text?.content ?? "").join("");
function values(property?: Property): string[] {
  const tags = property?.multi_select ?? property?.people;
  if (tags) return tags.flatMap(tag => tag.name ? [tag.name] : []);
  const value = property?.select?.name ?? property?.status?.name ??
    (property?.number != null ? String(property.number) : text(property?.rich_text));
  return value ? [value] : [];
}
function link(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? [url.href] : [];
  } catch { return []; }
}
function timestamp(value?: string | null) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dayTime(value,"00:00");
  if (/Z$|[+-]\d{2}:\d{2}$/.test(value)) {
    const result = Date.parse(value);
    return Number.isFinite(result) ? result : null;
  }
  return easternTimestamp(value.slice(0,16));
}
export function normalizeNotionUpload(page: Page): NotionUpload | null {
  const id = entityId(page.id);
  const fields = page.properties;
  if (!fields || !id || page.archived || page.in_trash) return null;
  const date = fields["Schedule Date"]?.date;
  const startsAt = timestamp(date?.start);
  const endsAt = timestamp(date?.end);
  const title = text(fields.Name?.title).trim();
  if (!title || startsAt === null) return null;
  const attachment = fields.Link;
  const links = [...new Set([
    ...link(attachment?.url),
    ...(attachment?.rich_text ?? []).flatMap(item => link(item.href || item.text?.link?.url || item.plain_text)),
    ...(attachment?.files ?? []).flatMap(item => link(item.type==="external" ? item.external?.url : item.file?.url)),
    ...link(text(attachment?.rich_text)),
  ])];
  return {
    id, title, startsAt, ...(endsAt === null ? {} : {endsAt}),
    allDay: /^\d{4}-\d{2}-\d{2}$/.test(date?.start ?? ""),
    category: values(fields.Category), status: values(fields["Job Status"]), sort: values(fields.Sort),
    links, url: notionUrl(page.url) || "https://app.notion.com/p/" + id.replaceAll("-",""),
  };
}

class NotionCredentialsExpired extends Error {}

async function readUploads(token: string, target: string, now: number): Promise<NotionUpload[]> {
  const source = await notionRequest(token,"databases/"+target);
  if (source.status === 401) throw new NotionCredentialsExpired();
  if (!source.ok) throw Error("Notion에서 YC Youtube Schedule을 읽을 수 없어요. 사이트 연결의 읽기 권한을 확인해 주세요.");
  const database = await source.json() as {data_sources?: {id:string}[]};
  const id = database.data_sources?.length === 1 && entityId(database.data_sources[0].id);
  if (!id) throw Error("YC Youtube Schedule의 원본 데이터 소스를 하나로 확인할 수 없어요.");
  const filter = {and:[
    {property:"Schedule Date",date:{on_or_after:shiftDay(calendarDay(now),-120)}},
    {property:"Schedule Date",date:{on_or_before:shiftDay(calendarDay(now),365)}},
  ]};
  const entries = new Map<string,NotionUpload>();
  let cursor: string | undefined;
  for (let count=0;count<10;count++) {
    const response = await notionRequest(token,"data_sources/"+id+"/query",{
      filter,page_size:100,...(cursor ? {start_cursor:cursor} : {}),
    });
    if (response.status === 401) throw new NotionCredentialsExpired();
    if (!response.ok) throw Error("Notion의 Schedule Date 일정 목록을 읽지 못했어요.");
    const data = await response.json() as List<Page>;
    for (const page of data.results) {
      const entry = normalizeNotionUpload(page);
      if (entry) entries.set(entry.id,entry);
    }
    if (!data.has_more) return [...entries.values()].sort((a,b)=>a.startsAt-b.startsAt || a.id.localeCompare(b.id));
    cursor = data.next_cursor;
    if (!cursor) break;
  }
  throw Error("Notion 일정 목록을 끝까지 읽지 못했어요. 이전 동기화 결과를 표시합니다.");
}

export async function syncNotionUploads(db: Database, env: NotionUploadEnv, now=Date.now(), force=false) {
  const row = notionOAuthAvailable(env) ? await oauthRow(db) : null;
  const oauth = row?.grant ? row : null;
  const database = entityId(env.NOTION_UPLOAD_DATABASE);
  if ((!oauth && !env.NOTION_UPLOAD_CALENDAR_TOKEN) || !database) return;
  const lease = now + 240000;
  await db.prepare("INSERT OR IGNORE INTO office_notion_upload_calendar(id) VALUES(1)").run();
  const lock = await db.prepare("UPDATE office_notion_upload_calendar SET lease_until=? WHERE id=1 AND lease_until<=?"
    + (force ? "" : " AND (synced_at IS NULL OR synced_at<=?)") + " RETURNING id")
    .bind(lease,now,...(force ? [] : [now-300000])).first();
  if (!lock) return;
  try {
    let entries: NotionUpload[];
    if (oauth) {
      let grant = await calendarGrant(env,oauth);
      if (grant.expires && grant.expires<=now+60000) {
        grant = await refreshCalendarGrant(db,env,oauth,grant);
        entries = await readUploads(grant.access,database,now);
      } else {
        try { entries = await readUploads(grant.access,database,now); }
        catch (error) {
          if (!(error instanceof NotionCredentialsExpired)) throw error;
          grant = await refreshCalendarGrant(db,env,oauth,grant);
          entries = await readUploads(grant.access,database,now);
        }
      }
    } else {
      entries = await readUploads(env.NOTION_UPLOAD_CALENDAR_TOKEN!,database,now);
    }
    await db.prepare("UPDATE office_notion_upload_calendar SET entries=?,synced_at=?,issue='',lease_until=0 WHERE id=1 AND lease_until=?")
      .bind(JSON.stringify(entries),now,lease).run();
  } catch (error) {
    const issue = error instanceof Error && error.message.startsWith("Notion에서") || error instanceof Error && error.message.startsWith("Notion의")
      ? error.message : "Notion 일정 동기화에 실패했어요. 일정표 접근 권한을 확인하거나 다시 연결해 주세요.";
    await db.prepare("UPDATE office_notion_upload_calendar SET issue=?,lease_until=? WHERE id=1 AND lease_until=?")
      .bind(issue,now+60000,lease).run();
  }
}

export async function notionUploadCallback(req: Request, db: Database, env: NotionUploadEnv, session: string) {
  return receiveNotionGrant(req,db,env,session,async token=>{
    const id = entityId(env.NOTION_UPLOAD_DATABASE);
    if (!id) throw Error("Notion calendar source missing");
    const response = await notionRequest(token,"databases/"+id);
    if (!response.ok) throw Error("Notion calendar permission missing");
    const database = await response.json() as {data_sources?: {id:string}[]};
    if (database.data_sources?.length!==1 || !entityId(database.data_sources[0].id)) throw Error("Notion calendar source missing");
    const source = await notionRequest(token,"data_sources/"+database.data_sources[0].id);
    if (!source.ok) throw Error("Notion calendar source permission missing");
  });
}

export async function readUploadSnapshot(db: Database) {
  const row = await db.prepare("SELECT entries,synced_at AS lastSync,issue FROM office_notion_upload_calendar WHERE id=1")
    .first<{entries:string;lastSync:number;issue:string}>();
  return {
    entries:row ? JSON.parse(row.entries) as NotionUpload[] : [],
    lastSync:row?.lastSync ?? null,
    issue:row?.issue ?? "",
  };
}

export async function notionUploads(req: Request, db: Database, env: NotionUploadEnv, session: string, admin=true) {
  const oauthAvailable = notionOAuthAvailable(env);
  const oauth = oauthAvailable ? await oauthRow(db) : null;
  const connected = Boolean(oauth?.grant || env.NOTION_UPLOAD_CALENDAR_TOKEN);
  if (req.method === "POST") {
    const raw=await req.text();
    if (raw.length>2048) return oauthResponse({error:"연결 설정이 너무 길어요."},413);
    const input = await new Response(raw).json().catch(()=>null) as Record<string,unknown> | null;
    if (input?.action==="configure") return configureNotionOAuth(db,env,input);
    if (input?.action==="authorize") return beginNotionOAuth(req,db,env,session);
    if (input?.action!=="sync") return oauthResponse({error:"지원하지 않는 요청이에요."},400);
    if (!connected) return oauthResponse({error:"Notion 읽기 연결을 먼저 승인해 주세요."},409);
    await syncNotionUploads(db,env,Date.now(),true);
  } else if (req.method !== "GET") return oauthResponse({},405);
  const snapshot = connected ? await readUploadSnapshot(db) : {entries:[],lastSync:null,issue:""};
  const result: NotionUploadCalendar = {
    scheduleUrl: notionUrl(env.NOTION_UPLOAD_SCHEDULE_URL),
    connected, lastSync:snapshot.lastSync, entries:snapshot.entries, issue:admin ? snapshot.issue : "",
    ...(admin ? {oauthAvailable,oauthConfigured:Boolean(oauth)} : {}),
  };
  return oauthResponse(result);
}
