import { demoRole, officeLocal } from "../demo-view";
import { parseLoungeChange, plannedLoungeMessages, loungeRunning, visibleLoungeMessage, type LoungeIdea, type LoungeMessage, type LoungeSpeaker, type LoungeThread } from "./office-lounge";
import { readFloorLayout, roomsFromLayout } from "./floor-layout-store";
import { TEAM_FLOOR, newOfficeFloor } from "./team-floor";

type SavedThread = { thread: LoungeThread; owner: string; messages: LoungeMessage[]; ideas: LoungeIdea[] };
const key = (team: string) => "yc-office-lounge:" + team;

export function demoLounge(query: Record<string, string>, payload?: unknown) {
  const team = query.team;
  const role = demoRole(document.cookie);
  const admin = role === "admin";
  if (!admin && team !== (role ?? "yt")) throw Error("이 사무실에 접근할 권한이 없어요.");
  const owner = role ?? "yt";
  const name = admin ? "관리자" : owner === "kr" ? "이경은 사무실 사용자" : "이지현 사무실 사용자";
  const threads: SavedThread[] = JSON.parse(officeLocal.getItem(key(team)) ?? "[]");
  const now = Date.now();
  const save = () => officeLocal.setItem(key(team), JSON.stringify(threads));
  if (!payload) {
    if (!query.thread) return { threads: threads.map(({ thread }) => thread).slice(0,50), canReview: admin };
    const record = threads.find(item => item.thread.id === query.thread);
    if (!record) throw Error("이 사무실에서 대화를 찾을 수 없어요.");
    return {
      thread: record.thread, ideas: record.ideas, canStop: admin || record.owner === owner,
      messages: record.messages.filter(message => visibleLoungeMessage(message, record.thread, now))
        .sort((a,b) => a.at-b.at || a.id.localeCompare(b.id)).slice(-300),
    };
  }
  const input = parseLoungeChange(payload);
  if (!input) throw Error("대화 입력을 확인해 주세요.");
  if (input.action === "start") {
    const previous = threads.find(item => item.thread.id === input.id);
    if (previous) {
      if (previous.owner !== owner || previous.thread.topic !== input.topic) throw Error("이미 사용 중인 대화예요.");
      return { id: input.id };
    }
    const rooms = roomsFromLayout(readFloorLayout(team), team === "hq" || team === "yt" || team === "kr" ? TEAM_FLOOR[team] : newOfficeFloor());
    const roster = rooms.filter(room => !room.hidden && room.kind === "desks")
      .flatMap(room => room.agents.map(agent => ({ id:agent.id, name:agent.name, room:room.name })));
    const members = input.members.map(id => roster.find(agent => agent.id === id)).filter((agent): agent is LoungeSpeaker => Boolean(agent));
    if (members.length !== input.members.length) throw Error("현재 사무실의 에이전트를 선택해 주세요.");
    const messages = plannedLoungeMessages(input.id, input.topic, members, input.turns, now);
    threads.unshift({ owner, messages, ideas: [], thread: { id:input.id, topic:input.topic, createdBy:name,
      createdAt:now, endsAt:messages.at(-1)?.at ?? now, stoppedAt:null, agentCount:members.length } });
    save();
    return { id:input.id };
  }

  const record = threads.find(item => item.thread.id === input.thread);
  if (!record) throw Error("이 사무실에서 대화를 찾을 수 없어요.");
  if (input.action === "post") {
    const previous = record.messages.find(message => message.id === input.id);
    if (previous && (previous.author !== name || previous.text !== input.text)) throw Error("이미 전송된 메시지예요.");
    if (!previous) record.messages.push({ id:input.id, author:name, room:"", kind:admin ? "admin" : "human", text:input.text, at:now });
  } else if (input.action === "stop") {
    if (!admin && record.owner !== owner) throw Error("이 대화를 변경할 권한이 없어요.");
    if (loungeRunning(record.thread, now)) record.thread.stoppedAt = now;
  } else if (input.action === "idea") {
    const message = record.messages.find(item => item.id === input.messageId && visibleLoungeMessage(item, record.thread, now));
    if (!message) throw Error("아이디어로 등록할 메시지를 찾을 수 없어요.");
    if (!record.ideas.some(idea => idea.messageId === message.id)) record.ideas.push({
      id:input.id, messageId:message.id, text:message.text, author:message.author, status:"pending", version:1, reviewer:"", reviewedAt:null,
    });
  } else {
    if (!admin) throw Error("아이디어는 관리자가 검토해요.");
    const idea = record.ideas.find(item => item.id === input.id && item.version === input.version);
    if (!idea) throw Error("이미 변경된 아이디어예요. 최신 내용을 확인해 주세요.");
    Object.assign(idea, { status:input.status, version:idea.version+1, reviewer:name, reviewedAt:now });
  }
  save();
  return { ok:true };
}
