import type { CoLink } from "./org";
import {
  teamNames,
  type Roster,
  type Side,
  type Speaker,
} from "./canvas-types";
export const decisions = {
  pending: "요청 대기",
  approved: "요청 승인",
  rejected: "요청 거부",
};
export type Decision = keyof typeof decisions;
export type SharedJob = {id:string; agent:string; agentName:string; title:string; department?:string; prompt:string; result:string};
export type CanvasDeskJob = Pick<SharedJob,"id"|"agentName"|"title"|"department"> & {
  desk: {room:string; agent:string; job?:string; currentWork?:string};
  waitingNote?: boolean;
};
export type WorkMessage = {id:string;by:string;side:Side;at:number;text:string;kind:"note"|"revision"|"report"|"accept"|"reject"};
export type Work = CoLink & {
  owner: Side;
  request: boolean;
  decision: Decision;
  assignee?: Speaker;
  revision: number;
  updated: number;
  by: string;
  done?: Partial<Record<Side, boolean>>;
  sources?: Partial<Record<Side,SharedJob>>;
  deskShare?: true;
  messages?: WorkMessage[];
};
export type Change = {
  action: "create" | "edit" | "delete" | "review" | "done" | "message";
  id?: string;
  sourceYt?: string;
  sourceKr?: string;
  message?: string;
  kind?: WorkMessage["kind"];
  reportJob?: string;
  desk?: CanvasDeskJob["desk"];
  revision?: number;
  title?: string;
  yt?: string;
  kr?: string;
  rule?: string;
  request?: boolean;
  decision?: Decision;
  agent?: string;
  side?: Side;
};
export const peer = (side: Side) => (side === "yt" ? "kr" : "yt");
const field = (v: unknown, n: number) => {
  if (typeof v !== "string" || v.trim().length > n)
    throw Error("입력 길이를 확인해 주세요.");
  return v.trim();
};
export function workSide(
  current: Work | undefined,
  input: Change,
  team: Side,
  admin: boolean,
): Side {
  if (!admin) return team;
  if (current && input.action === "review") return peer(current.owner);
  if (current && input.action !== "done") return current.owner;
  return input.side === "kr" ? "kr" : "yt";
}
export function changeWork(
  current: Work | undefined,
  input: Change,
  team: Side,
  name: string,
  roster: Roster,
): Work | null {
  const stamp = {
    updated: Date.now(),
    by: name,
    revision: (current?.revision ?? 0) + 1,
  };
  if (input.action !== "create") {
    if (!current || input.revision !== current.revision)
      throw Error("작업이 변경되었습니다. 최신 내용을 확인해 주세요.");
    if (input.action === "message") {
      const kind = input.kind;
      const text = field(input.message ?? "", 12000);
      if (!kind || !["note","revision","report","accept","reject"].includes(kind) || !text)
        throw Error("메시지 내용을 확인해 주세요.");
      if (["accept","reject"].includes(kind) && !current.messages?.some(item=>item.kind==="report"))
        throw Error("검토할 AI 보고가 아직 없어요.");
      return {...current,...stamp,messages:[...(current.messages ?? []).slice(-79),
        {id:crypto.randomUUID(),by:name,side:team,at:stamp.updated,text,kind}]};
    }
    if (input.action === "review") {
      if (!current.request || current.owner === team)
        throw Error("요청을 받은 팀만 결정할 수 있습니다.");
      if (
        typeof input.decision !== "string" ||
        !Object.hasOwn(decisions, input.decision)
      )
        throw Error("요청 상태를 선택해 주세요.");
      const agent = roster[team].find((a) => a.id === input.agent);
      if ((input.agent || input.decision === "approved") && !agent)
        throw Error("받은 사무실의 담당 에이전트를 선택해 주세요.");
      const status =
        input.decision === "approved"
          ? "run"
          : input.decision === "rejected"
            ? "blocked"
            : "approval";
      return {
        ...current,
        ...stamp,
        decision: input.decision,
        assignee: input.decision === "rejected" ? undefined : agent,
        done: {},
        [team]: { ...current[team], status },
      };
    }
    if (input.action === "done") {
      if (current.request && current.decision !== "approved")
        throw Error("요청 승인 후 완료할 수 있습니다.");
      return {
        ...current,
        ...stamp,
        done: { ...current.done, [team]: !current.done?.[team] },
      };
    }
    if (current.owner !== team && !(current.deskShare && input.action === "edit"))
      throw Error("등록한 팀만 수정하거나 삭제할 수 있습니다.");
    if (input.action === "delete") return null;
    if (input.action !== "edit") throw Error("지원하지 않는 작업입니다.");
  }
  const title = field(input.title, 160);
  if (!title) throw Error("작업 제목을 입력해 주세요.");
  const request = current?.request ?? input.request === true;
  const owner = current?.owner ?? team;
  const side = (t: Side): Work["yt"] => ({
    text: field(input[t] ?? "", 800) || (owner === t ? "요청 내용 정리" : title),
    status: request && t !== team ? "approval" : "wait",
  });
  return {
    id: current?.id ?? crypto.randomUUID(),
    ...stamp,
    owner,
    deskShare: current?.deskShare,
    done: current?.deskShare ? current.done : undefined,
    sources:current?.sources,
    messages:current?.messages,
    title,
    request,
    decision: "pending",
    yt: side("yt"),
    kr: side("kr"),
    rule:
      field(input.rule ?? "", 400) ||
      teamNames[owner] + " → " + teamNames[peer(owner)],
  };
}
export function workDetail(w: Work) {
  return [
    teamNames[w.owner] + " 등록",
    teamNames.yt + " · " + w.yt.text,
    teamNames.kr + " · " + w.kr.text,
    w.rule,
    w.request ? decisions[w.decision] : "",
    w.assignee?.name ?? "",
    w.done?.yt ? "이지현 사무실 완료" : "",
    w.done?.kr ? "이경은 사무실 완료" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
