import { easternDateTime, easternTimestamp } from "./attendance";

export const PROMPT_MAX_BYTES = 256 * 1024;
export type PromptFormat = "md" | "txt";
export const promptColors = { none:"없음", red:"빨강", orange:"주황", yellow:"노랑", green:"초록", blue:"파랑", purple:"보라", gray:"회색" } as const;
export type PromptColor = keyof typeof promptColors;
export const isPromptColor = (value:unknown): value is PromptColor => typeof value==="string" && Object.hasOwn(promptColors,value);
export type PromptDraft = { title: string; format: PromptFormat; body: string; color?: PromptColor };
export type PromptSummary = Omit<PromptDraft, "body"> & { id: string; version: number; updatedAt: number; editor: string; trashedAt?: number | null; purgeAt?: number | null };
export type PromptDocument = PromptSummary & { body: string };

export function parsePromptDraft(value: unknown): PromptDraft | null {
  if (!value || typeof value !== "object") return null;
  const { title, format, body, color } = value as Partial<PromptDraft>;
  if (typeof title !== "string" || !title.trim() || title.trim().length > 120 ||
      (format !== "txt" && format !== "md") || typeof body !== "string" ||
      new TextEncoder().encode(body).byteLength > PROMPT_MAX_BYTES) return null;
  return { title: title.trim(), format, body, ...(isPromptColor(color)?{color}:{}) };
}

export function promptSummary({ id, title, format, version, updatedAt, editor, trashedAt, purgeAt, color }: PromptDocument): PromptSummary {
  return { id, title, format, version, updatedAt, editor, trashedAt, purgeAt, color };
}


// Calendar months preserve the Toronto wall time; shorter months use their last day.
export function promptExpiry(trashedAt:number) {
  const local=easternDateTime(trashedAt);
  const [year,month,day]=local.slice(0,10).split("-").map(Number);
  const maxDay=new Date(Date.UTC(year,month+3,0)).getUTCDate();
  const date=new Date(Date.UTC(year,month+2,Math.min(day,maxDay))).toISOString().slice(0,10);
  const wall=date+local.slice(10);
  const exact=easternTimestamp(wall);
  if(exact!==null) return exact + trashedAt%60000;
  const hour=Number(local.slice(11,13));
  return easternTimestamp(date+"T"+String(hour+1).padStart(2,"0")+local.slice(13)) ?? trashedAt+92*86400000;
}
