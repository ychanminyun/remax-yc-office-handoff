import { canReadUploadCalendar, type NotionUploadCalendar } from "./notion-upload-types";
import { appendUploadCalendarContext, uploadCalendarContext } from "./upload-calendar-context";
import { managementApi } from "./use-office-management";

export async function readBridgeCalendar(team:string) {
  if (!canReadUploadCalendar(team)) return null;
  return managementApi<NotionUploadCalendar>("notion-upload-calendar",{}).catch(()=>null);
}

export function bridgeTaskWithCalendar(task:string, calendar:NotionUploadCalendar|null, request=task) {
  return calendar ? appendUploadCalendarContext(task,uploadCalendarContext(calendar.entries,request,calendar.lastSync)) : task;
}
