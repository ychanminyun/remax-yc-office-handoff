import { cleanField, validTarget } from "./office-management";

export const ideaLabels = { pending: "검토 대기", approved: "승인", rejected: "반려", held: "보류" } as const;
export type IdeaStatus = keyof typeof ideaLabels;
export type IdeaDecision = Exclude<IdeaStatus, "pending">;
export type LoungeSpeaker = { id: string; name: string; room: string };
export type LoungeThread = { id: string; topic: string; createdBy: string; createdAt: number; endsAt: number; stoppedAt: number | null; agentCount: number };
export type LoungeMessage = { id: string; author: string; kind: "agent" | "admin" | "human"; room: string; text: string; at: number };
export type LoungeIdea = { id: string; messageId: string; text: string; author: string; status: IdeaStatus; version: number; reviewer: string; reviewedAt: number | null };
export type LoungeList = { threads: LoungeThread[]; canReview: boolean };
export type LoungeDetail = { thread: LoungeThread; messages: LoungeMessage[]; ideas: LoungeIdea[]; canStop: boolean };

export const isLoungeId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

export function parseLoungeChange(payload: unknown) {
  if (!payload || typeof payload !== "object") return null;
  const input = payload as Record<string, unknown>;
  if (input.action === "start") {
    const topic = cleanField(input.topic, 240);
    const members = input.members;
    const turns = Number(input.turns);
    if (!isLoungeId(input.id) || !topic || !Array.isArray(members) || members.length > 4 || !members.every(validTarget)
      || new Set(members).size !== members.length
      || !Number.isInteger(turns) || turns < 1 || turns > 8) return null;
    return { action: "start" as const, id: input.id, topic, members: members as string[], turns };
  }
  const thread = input.thread;
  if (!isLoungeId(thread)) return null;
  if (input.action === "stop") return { action: "stop" as const, thread };
  if (!isLoungeId(input.id)) return null;
  if (input.action === "post") {
    const message = cleanField(input.text, 4000);
    return message ? { action: "post" as const, thread, id: input.id, text: message } : null;
  }
  if (input.action === "idea" && typeof input.messageId === "string" && /^[a-z0-9-]{36,42}$/.test(input.messageId)) {
    return { action: "idea" as const, thread, id: input.id, messageId: input.messageId };
  }
  if (input.action === "decide" && typeof input.status === "string" && input.status !== "pending"
    && Object.hasOwn(ideaLabels, input.status) && typeof input.version === "number" && Number.isSafeInteger(input.version) && input.version >= 1) {
    return { action: "decide" as const, thread, id: input.id, status: input.status as IdeaDecision, version: input.version };
  }
  return null;
}

export function plannedLoungeMessages(thread: string, topic: string, members: LoungeSpeaker[], turns: number, at: number): LoungeMessage[] {
  const suggestions = [
    (room: string) => `${room}에서는 “${topic}”에 필요한 자료와 막힌 업무부터 확인하면 좋겠어요.`,
    (room: string) => `${room}에서 이번 주에 바로 시도할 수 있는 한 가지로 좁혀 봐요.`,
    (room: string) => `${room}에서 작은 초안을 만든 뒤, 같은 기준으로 결과를 비교해 보면 좋겠어요.`,
    (room: string) => `${room}에서 필요한 자료와 담당자를 먼저 확인하고 마감일을 정해요.`,
    (room: string) => `${room}의 초안을 검토할 체크리스트를 만든 뒤 공유해요.`,
    () => `“${topic}”에서 사실 확인이 필요한 부분은 출처와 함께 기록해요.`,
  ];
  return Array.from({ length: members.length * turns }, (_, index) => {
    const member = members[index % members.length];
    return { id: `${thread}-a${index}`, author: member.name, room: member.room, kind: "agent",
      at: at + (index + 1) * 1400, text: suggestions[index % suggestions.length](member.room) };
  });
}

export const loungeRunning = (thread: LoungeThread, now: number) => thread.stoppedAt === null && thread.endsAt > now;
export const visibleLoungeMessage = (message: LoungeMessage, thread: LoungeThread, now: number) =>
  message.at <= now && (message.kind !== "agent" || thread.stoppedAt === null || message.at <= thread.stoppedAt);
