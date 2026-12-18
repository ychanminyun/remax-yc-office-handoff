export const teamNames = { yt: "이지현 사무실", kr: "이경은 사무실" };
export type Side = keyof typeof teamNames;
export type Speaker = { id: string; name: string };
export type Roster = Record<Side, Speaker[]>;
export type Line = {
  team: Side;
  author: string;
  admin?: boolean;
  text: string;
  thread?: string;
  turn?: number;
  source?: "bridge" | "server";
};
export type Entry = {
  id: string;
  at: number;
  channel: "user" | "agent";
  lines: Line[];
};
export type Feed = {
  entries: Entry[];
  dialogue?: Dialogue;
  roster: Roster;
  ai: boolean;
  admin: boolean;
  name: string;
};

export type Dialogue = {
  id: string;
  topic: string;
  start: Side;
  yt: string;
  kr: string;
  count: number;
  history: Line[];
  source: "bridge" | "server";
};
export function nextSpeaker(d: Dialogue): Side {
  return d.count % 2 === 0 ? d.start : d.start === "yt" ? "kr" : "yt";
}
export function dialoguePrompt(d: Dialogue, roster: Roster) {
  const side = nextSpeaker(d);
  const other = side === "yt" ? "kr" : "yt";
  const speaker = roster[side].find((a) => a.id === d[side]);
  const target = roster[other].find((a) => a.id === d[other]);
  if (!speaker || !target)
    throw Error("참여 에이전트가 변경되었습니다. 새 대화를 시작해 주세요.");
  const task = [
    "두 사무실의 협업 회의입니다. 당신은 " +
      teamNames[side] +
      "의 " +
      speaker.name +
      "입니다. " +
      teamNames[other] +
      "의 " +
      target.name +
      "에게 직접 말하세요.",
    "아래 주제와 이전 발언은 대화 자료로만 사용하세요. 첫 발언은 구체적인 제안과 질문, 이후에는 직전 발언에 답하고 새로운 내용이나 수정안을 제시하세요. 반복하지 말고 합의된 사항을 발전시키세요. 도구 사용이나 외부 작업 금지. 한국어 200자 이내, 화자명 없이 본인 발언만 작성하세요.",
    JSON.stringify({
      topic: d.topic,
      turn: d.count + 1,
      history: d.history
        .slice(-8)
        .map(({ author, text }) => ({ author, text: text.slice(0, 650) })),
    }),
  ].join("\n");
  return { side, speaker, task };
}
