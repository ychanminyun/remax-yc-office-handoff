import { canReadUploadCalendar, type NotionUpload } from "../workspace/notion-upload-types";
import { uploadCalendarContext } from "../workspace/upload-calendar-context";
import type { Database } from "./team-registry";

export async function readPublishingContext(db:Database, team:string, request:string, now=Date.now(), dueAt?:number) {
  if (!canReadUploadCalendar(team)) return null;
  const row = await db.prepare("SELECT entries,synced_at AS lastSync FROM office_notion_upload_calendar WHERE id=1")
    .first<{entries:string;lastSync:number}>();
  return row ? uploadCalendarContext(JSON.parse(row.entries) as NotionUpload[],request,row.lastSync,now,dueAt) : null;
}
