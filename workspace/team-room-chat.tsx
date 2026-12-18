"use client";
import {directOrder} from "./direct-office";

import { findTaskTools } from "./task-tools.mjs";
import { TaskToolLinks, type ToolMatches } from "./task-tool-links";

// 부서(팀) 채팅방 — 채팅함 '팀' 탭
// - 나(사람) · 팀장 에이전트 · 팀원 에이전트가 한 방에서 이야기해요. 에이전트끼리도 주고받아요(팀장이 나누고, 팀원이 보고).
// - 보내는 종류: 대화 · 업무 지시 · 맥락 공유 · 기억 · 보고 요청
//   업무 지시 → 팀장이 팀원에게 나눠 맡기고 각자 '지금 하는 일'이 바뀌어요
//   맥락 공유 · 기억 → 팀 기억에 들어가요 (팀 설정에서 보고 지울 수 있어요)
//   보고 요청 → 팀원마다 지금 상태를 보고해요
// - 데모: 에이전트 답은 정해진 문장이에요. 나중에 각 에이전트의 AI(Claude · ChatGPT)가 이 자리를 맡아요.

import { useRef, useState } from "react";
import { aiLabel } from "./ai-plugins";
import { DESK_LABEL, type FloorAgent, type Room } from "./team-floor";

export type RoomPatch = Partial<Pick<Room, "memory" | "rules">>;
type Kind = "talk" | "order" | "context" | "memory" | "report";
export type RMsg = { tools?: ToolMatches; id: number; who: string; me?: boolean; lead?: boolean; text: string; at: number; kind?: Kind; note?: string };

const KINDS: { k: Kind; l: string; ph: string }[] = [
  { k: "talk", l: "대화", ph: "팀에게 할 말" },
  { k: "order", l: "업무 지시", ph: "팀에 맡길 일 (예: 다음 주 쇼츠 5편 — 주제 · 러프컷 · 자막까지)" },
  { k: "context", l: "맥락 공유", ph: "팀이 알아야 할 배경 (예: 이번 달은 분양 프로젝트가 1순위)" },
  { k: "memory", l: "기억", ph: "팀이 늘 기억할 것 (예: 가격 · 면적은 확인표가 있어야 올림)" },
  { k: "report", l: "보고 요청", ph: "무엇을 보고받을지 (비우면 지금 상황)" },
];
const TAG: Record<Kind, string> = { talk: "", order: "업무 지시", context: "맥락 공유", memory: "기억", report: "보고 요청" };
/** 보낼 때의 시각 (이벤트 처리 중에만 불러요) */
const clock = () => Date.now();
const hhmm = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

function seed(r: Room, t0: number): RMsg[] {
  const lead = r.agents.find((a) => a.lead) ?? r.agents[0];
  const others = r.agents.filter((a) => a !== lead);
  if (!lead) return [];
  const out: RMsg[] = [{ id: 1, who: lead.name, lead: true, at: t0 - 50 * 60000, text: `오늘 ${r.name} 계획이에요. 제 쪽은 '${lead.log}'. ${others.length ? "각자 진행 상황 짧게 남겨 주세요." : ""}` }];
  others.forEach((a, i) => out.push({ id: 2 + i, who: a.name, at: t0 - (40 - i * 6) * 60000, text: a.status === "idle" ? `지금은 대기 중이에요 (${a.log}). 일 있으면 주세요.` : a.status === "setup" ? `${a.log} — 연결되면 바로 시작할게요.` : `${a.log} 진행 중이에요.`, kind: "report" }));
  if (others[0]) out.push({ id: 20, who: lead.name, lead: true, at: t0 - 20 * 60000, text: `${others[0].name}님, 끝나면 제가 먼저 검토할게요. 사람의 결정이 필요한 건만 대표실에 올려요.` });
  return out;
}

export function TeamRoomChat({
  officeTeam, rooms, room,
  thread,
  onThread,
  onBack,
  onAssign,
  onRoomPatch,
}: {
  officeTeam: string; rooms: Room[];
  room: Room;
  /** 이 팀방 대화 (채팅함이 들고 있어서 다른 방에 다녀와도 그대로) */
  thread?: RMsg[];
  onThread: (msgs: RMsg[]) => void;
  onBack: () => void;
  onAssign?: (id: string, patch: Partial<FloorAgent>) => void;
  onRoomPatch?: (patch: RoomPatch) => void;
}) {
  const [t0] = useState(() => Date.now());
  const msgs = thread ?? seed(room, t0);
  const [kind, setKind] = useState<Kind>("order");
  const [assignee,pick]=useState("");
  const [draft, setDraft] = useState("");
  const [busy,setBusy]=useState(false);
  const sending=useRef(false);
  const [orderError,setOrderError]=useState("");
  const [settings, setSettings] = useState(false);
  const [rules, setRules] = useState(room.rules ?? "");
  const seq = useRef(1000 + (thread?.length ?? 0) * 10);
  const lead = room.agents.find((a) => a.lead) ?? room.agents[0];
  const members = room.agents.filter((a) => a !== lead);
  const memory = room.memory ?? [];

  const id = () => ++seq.current;
  const send = async () => {
    const text = draft.trim();
    if (!text && kind !== "report") return;
    if (!lead || sending.current) return;
    setOrderError("");
    const now = clock();
    const out: RMsg[] = [{ id: id(), who: "나", me: true, text: text || "지금 상황 보고해 주세요", at: now, kind }];
    if (kind === "order") {
      const assigned=assignee==="all"?room.agents:[room.agents.find(a=>a.id===assignee)??lead];
      const jobs=assigned.map(a=>({a,job:text}));
      sending.current=true;setBusy(true);
      setOrderError("Codex 실행 중 · 담당 직원과 팀장 검토를 기다립니다.");
      try{
        const results=await directOrder(officeTeam,draft,jobs.map(({a,job})=>({id:a.id,name:a.name,assignment:job})),rooms);
        for(const result of results)out.push({id:id(),who:result.agentName,lead:result.agent===lead.id,at:clock(),text:result.result+"\n\n"+result.lead+" · "+result.review+"\n\n결재함에 올렸습니다."});
        setOrderError("");
      }catch(error){setOrderError(error instanceof Error?error.message:"실행 실패");return}
      finally{sending.current=false;setBusy(false)}
    } else if (kind === "context" || kind === "memory") {
      onRoomPatch?.({ memory: [...memory, text].slice(-12) });
      out.push({ id: id(), who: lead.name, lead: true, at: now, kind, note: "팀 기억에 들어갔어요", text: kind === "memory" ? "팀 기억에 넣었어요. 앞으로 모두 이 기준으로 일해요." : "공유 고마워요. 팀 기억에 넣고 지금 하는 일에도 반영할게요." });
      if (members[0]) out.push({ id: id(), who: members[0].name, at: now, text: "확인했어요. 제 작업에도 맞춰 둘게요." });
    } else if (kind === "report") {
      room.agents.forEach((a) =>
        out.push({ id: id(), who: a.name, lead: a === lead, at: now, kind: "report", text: `[${DESK_LABEL[a.status]}] ${a.log}${a.next && a.next !== "진행 중" ? ` · 다음: ${a.next}` : ""}` }),
      );
      out.push({ id: id(), who: lead.name, lead: true, at: now, text: "보고 정리했어요. 사람의 결정이 필요한 건은 대표실 결재함에서 확인해 주세요." });
    } else {
      out.push({ id: id(), who: lead.name, lead: true, at: now, text: "네, 팀에 전달했어요. 필요하면 업무 지시로 바꿔서 나눠 맡길게요." });
    }
    setDraft("");
    onThread([...msgs, ...out]);
  };

  return (
    <>
      {orderError && <p role="alert" className="om-order-error">{orderError}</p>}
      <div className="pc-talk-head">
        <button type="button" className="btn-s sm" onClick={onBack} aria-label="팀 목록으로">
          ← 팀
        </button>
        <span>
          <b>
            <i style={{ background: room.floor }} aria-hidden="true" />
            {room.name} 팀방
          </b>
          <small>
            {lead ? `${lead.name}(팀장)` : ""}
            {members.length ? ` · ${members.map((a) => a.name).join(" · ")}` : ""} · 나
          </small>
        </span>
        <button type="button" className={`btn-s ${settings ? "on" : ""}`} aria-expanded={settings} onClick={() => setSettings((v) => !v)}>
          팀 설정
        </button>
      </div>

      {settings && (
        <div className="pc-team-set">
          <b>팀 기억 · 맥락 ({memory.length})</b>
          {memory.length ? (
            <ul>
              {memory.map((m, i) => (
                <li key={`${i}-${m}`}>
                  <span>{m}</span>
                  <button type="button" aria-label="이 기억 지우기" onClick={() => onRoomPatch?.({ memory: memory.filter((_, k) => k !== i) })}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pc-empty" style={{ margin: 0 }}>아직 없어요. 아래에서 &apos;기억&apos;이나 &apos;맥락 공유&apos;로 보내면 쌓여요.</p>
          )}
          <label>
            <b>업무 규칙</b>
            <textarea rows={2} value={rules} onChange={(e) => setRules(e.target.value)} placeholder="예: 매일 10:00 시작 · 팀장 검토 · 필요 시 대표실 결재 · 외부 발송 금지" />
          </label>
          <button type="button" className="btn-s" disabled={rules === (room.rules ?? "")} onClick={() => onRoomPatch?.({ rules })}>
            규칙 저장
          </button>
        </div>
      )}

      <div className="pc-list">
        {msgs.map((m) => (
          <article key={m.id} className={`pc-msg ${m.me ? "me" : "boss"} ${m.lead ? "lead" : ""}`}>
            <span className="pc-who">
              {m.who}
              {m.lead && <em className="pc-lead">팀장</em>}
              {m.kind && TAG[m.kind] && <em className={`pc-kind k-${m.kind}`}>{TAG[m.kind]}</em>}
            </span>
            <p>{m.text}</p><TaskToolLinks tools={m.tools} />
            {m.note && <span className="pc-order">✓ {m.note}</span>}
            <time>{hhmm(m.at)}</time>
          </article>
        ))}
      </div>
      <div className="pc-kinds" role="group" aria-label="보낼 종류">
        {KINDS.map((k) => (
          <button disabled={busy} key={k.k} type="button" className={`btn-s ${kind === k.k ? "on" : ""}`} aria-pressed={kind === k.k} onClick={() => setKind(k.k)}>
            {k.l}
          </button>
        ))}
      </div>
      {kind === "order" && (
        <select className="pc-assignee" disabled={busy} aria-label="팀 채팅 담당 직원"
          value={assignee || lead?.id} onChange={event => pick(event.target.value)}>
          {room.agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
          <option value="all">팀 전체</option>
        </select>
      )}
      <form
        className="pc-send"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea disabled={busy}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={KINDS.find((k) => k.k === kind)!.ph}
          aria-label={`${room.name} 팀방에 보낼 말`}
          rows={2}
        />
        <button type="submit" className="btn-s primary" disabled={busy||(!draft.trim() && kind !== "report")}>
          보내기
        </button>
      </form>
    </>
  );
}

/** 팀 목록 (팀 탭 첫 화면) */
export function TeamRoomList({ rooms, onOpen }: { rooms: Room[]; onOpen: (roomId: string) => void }) {
  const teams = rooms.filter((r) => r.kind === "desks" && r.agents.length);
  return (
    <div className="pc-list">
      <p className="pc-empty" style={{ margin: 0 }}>부서마다 팀방이 있어요. 나 · 팀장 · 팀원이 함께 이야기하고, 업무 지시 · 맥락 · 기억 · 보고를 한곳에서 나눠요.</p>
      {teams.map((r) => {
        const lead = r.agents.find((a) => a.lead) ?? r.agents[0];
        return (
          <button key={r.id} type="button" className="pc-row pc-staff pc-team" onClick={() => onOpen(r.id)}>
            <span className="pc-row-head">
              <b>
                <i style={{ background: r.floor }} aria-hidden="true" />
                {r.name}
              </b>
              <span className="pc-ai">{r.agents.length}명</span>
            </span>
            <span className="pc-sub">
              팀장 {lead.name} · {lead.log}
              {r.memory?.length ? ` · 팀 기억 ${r.memory.length}` : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}
