"use client";
import {useResultInbox} from "./approval-results";
import {needsSearch} from "./agent-access";
import {directOrder} from "./direct-office";
import { officeSession } from "../demo-view";


import { restLocation } from "./team-floor";
import { officeInfo } from "./team-directory";
import { refreshDirectory } from "./directory-search.mjs";
import { planAgentTask } from "./agent-capabilities";
import { findTaskTools } from "./task-tools.mjs";
import { TaskToolLinks, type ToolMatches } from "./task-tool-links";

// 팀 채팅함 (팀 사무실 보드 · 라이브 사무실 오른쪽)
// 탭: 대표(지시 · 대화) / 업무 / 결재함(n) / 직원 / 업무 로그, 오른쪽 위 최소화.
// - 대표 탭: 내가 보낸 말 = 노란 말풍선, 대표 답 = 흰 말풍선, 지시가 들어가면 초록 '업무 지시' 영수증.
// - 대표가 계획을 답한 뒤 '이대로 지시'를 누르면 실행해요.
// - 데모: 대화는 이 화면에만 있고 새로고침하면 처음으로 돌아가요. 업무 등록은 데모 데이터(이 브라우저)에 저장돼요.

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useApprovalItems } from "./approvals";
import type { AgentStatusQuestion } from "./office-agent-profile";
import { timeAgo, useOrg, type TeamId } from "./org";
import { StatusChip } from "./org-ui";
import { DESK_LABEL, type FloorAgent, type Room } from "./team-floor";
import { aiLabel } from "./ai-plugins";
import { TeamRoomChat, TeamRoomList, type RMsg, type RoomPatch } from "./team-room-chat";

type Msg = { tools?: ToolMatches; id: number | string; from: "me" | "boss"; speaker?: string; text: string; at: number; order?: string; pending?: string; bullets?: string[] };
type Tab = "boss" | "tasks" | "approvals" | "staff" | "team" | "log";
type AMsg = { tools?: ToolMatches; id: number; from: "me" | "agent"; text: string; at: number; order?: string; role?: string };

/** 직원에게 한 말을 읽어서 할 일 · 역할 · 상태로 바꿔요 (데모 규칙 — 나중에 AI가 이 자리를 맡아요) */
export function readOrder(raw: string, a: FloorAgent, location = "라운지에서"): { reply: string; tools?: ToolMatches; patch?: Partial<FloorAgent>; order?: string; role?: string } {
  const text = raw.trim();
  const role = text.match(/^(?:역할|담당|직무)\s*[:：은는을]?\s*(.+)$/)?.[1] ?? text.match(/^(.+?)(?:을|를)\s*(?:맡아|담당해)/)?.[1];
  if (role && !/오늘|이번|지금/.test(role)) {
    const r = role.replace(/[.!]+$/, "").trim();
    return { reply: `알겠어요. 이제부터 제 역할은 '${r}'이에요. 이 기준으로 일을 받을게요.`, patch: { role: r }, role: r };
  }
  if (/쉬어|쉬게|쉬자|휴식|그만/.test(text)) return { reply: `네, ${location} 쉬고 있을게요. 일이 생기면 불러 주세요.`, patch: { status: "idle", log: location + " 대기" } };
  const { plan, missing: tools } = planAgentTask(text, a, a.ai);
  if (tools.length&&!needsSearch(text)) return { reply: "이 업무에 필요한 도구를 먼저 확인해 주세요.", tools };
  if (!needsSearch(text)&&(/[?？]$|뭐 ?해|상황|어디까지|진행|어때/.test(text)))
    return {
      reply: `지금은 '${a.log}' ${a.status === "approval" ? "올려 두고 결재를 기다리고 있어요" : a.status === "idle" ? "끝내고 쉬는 중이에요" : a.status === "setup" ? "— 아직 연결 전이라 시작 못 했어요" : "하고 있어요"}. ${a.next === "진행 중" ? "계속 진행할게요." : `다음 일정은 ${a.next}예요.`}`,
    };
  const task = text.replace(/[.!]+$/, "");
  const short = `${task.slice(0, 40)}${task.length > 40 ? "…" : ""}`;
  return {
    reply: `맡았어요. '${short}' 바로 시작할게요. 끝나면 ${a.lead ? "제가 검토할게요" : "팀장에게 검토를 맡길게요"}. 사람의 결정이 필요한 건만 대표실에 올려요.`,
    patch: { log: text, status: "run", next: "진행 중", taskTools: plan },
    order: `${short} · AI: ${aiLabel(a.ai)}`,
  };
}

const hhmm = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

// Keep an employee or department conversation when returning from its full-page profile.
const threadEvent = "yc-office-thread-change";
const subscribeThreads = (notify: () => void) => {
  window.addEventListener(threadEvent, notify);
  return () => window.removeEventListener(threadEvent, notify);
};
function useTabThreads<T>(key: string) {
  const fallback = useRef<Record<string, string>>({});
  const read = () => {
    try { return fallback.current[key] ?? officeSession.getItem(key) ?? "{}"; }
    catch { return fallback.current[key] ?? "{}"; }
  };
  const raw = useSyncExternalStore(subscribeThreads, read, () => "{}");
  const threads = useMemo<Record<string,T[]>>(() => {
    try { return JSON.parse(raw) || {}; } catch { return {}; }
  }, [raw]);
  const update = (change: (previous: Record<string,T[]>) => Record<string,T[]>) => {
    const value = JSON.stringify(change(threads));
    fallback.current[key] = value;
    try { officeSession.setItem(key, value); } catch { /* tab memory fallback */ }
    window.dispatchEvent(new Event(threadEvent));
  };
  return [threads, update] as const;
}

export function TeamChat({
  team,
  rooms,
  onOpenRoom,
  onSettings,
  talkWith = null,
  onTalk,
  onAssign,
  onProfile,
  onRoomPatch,
  statusQuestion,
}: {
  team: TeamId;
  rooms: Room[];
  onOpenRoom: (roomId: string) => void;
  onSettings?: () => void;
  /** 1:1 대화 중인 직원 (평면도 · 직원 탭 · 직원 관리에서 고름) */
  talkWith?: string | null;
  onTalk?: (agentId: string | null) => void;
  /** 직원에게 준 역할 · 할 일을 평면도 데이터에 반영 */
  onAssign?: (agentId: string, patch: Partial<FloorAgent>) => void;
  /** 대화 머리의 프로필 버튼 → 직원 프로필 창 */
  onProfile?: (agentId: string) => void;
  /** 팀방에서 정한 팀 기억 · 업무 규칙 저장 */
  onRoomPatch?: (roomId: string, patch: RoomPatch) => void;
  statusQuestion?: AgentStatusQuestion;
}) {
  useEffect(() => { refreshDirectory("claude"); refreshDirectory("chatgpt"); }, []);
  const { state: org } = useOrg();
  const agentId = officeInfo(team).agentId;
  const tasks = org.tasks.filter((t) => t.agentId === agentId);
  const inbox=useResultInbox(team);
  const pending = useApprovalItems(team).filter((a) => a.status === "pending");
  const staff = rooms.flatMap((r) => r.agents.map((a) => ({ a, r })));
  const logs = org.log.filter((l) => l.who === officeInfo(team).label || l.text.includes(officeInfo(team).short) || l.who.includes("총괄")).slice(0, 30);

  const [tab, setTab] = useState<Tab>(talkWith?"staff":"boss");
  const [mini, setMini] = useState(false);
  // 바깥에서 직원을 고르면(평면도 클릭 등) 직원 탭을 펼쳐 그 직원과의 대화를 보여 줘요
  const [prevTalk, setPrevTalk] = useState(talkWith);
  if (talkWith !== prevTalk) {
    setPrevTalk(talkWith);
    if (talkWith) {
      setTab("staff");
      setMini(false);
    }
  }
  const [threads, setThreads] = useTabThreads<AMsg>("yc-chat-dm:" + team);
  const [aDraft, setADraft] = useState("");
  const [t0] = useState(() => Date.now());
  const [teamRoom, setTeamRoom] = useState<string | null>(null);
  const [teamThreads, setTeamThreads] = useTabThreads<RMsg>("yc-chat-room:" + team);
  const [draft, setDraft] = useState("");
  const [seq, setSeq] = useState(3);
  const [msgs, setMsgs] = useState<Msg[]>(() => team.startsWith("team-") ? [{id:1, from:"boss", at:Date.now(), text:officeInfo(team).label+" 사무실이에요. 새 업무를 입력하세요."}] : [
    {
      id: 1,
      from: "boss",
      at: Date.now() - 1000 * 60 * 40,
      text: `${officeInfo(team).label} 오늘 상황이에요.`,
      bullets: team === "hq" ? [`결재 대기 ${pending.length}건 — YT · KR 모아서 대표실에 올려 뒀어요`, "막힘 2건 — Drive '편집 초안' 쓰기 · 분양 자료 원본", "진행 중 — 이번 주 업무 10건 배정 완료"] : team === "kr" ? [`결재 대기 ${pending.length}건 — 대표실에서 확인해 주세요`, "진행 중 — 임대 가이드 캐러셀 7장", "인쇄소 연결 전 — 전단 PDF만 준비"] : [`결재 대기 ${pending.length}건 — 대표실에서 확인해 주세요`, "막힘 1건 — Drive '편집 초안' 저장 권한", "진행 중 — 쇼츠 #13 러프컷"],
    },
    { id: 2, from: "me", at: Date.now() - 1000 * 60 * 12, text: team === "hq" ? "YT 쇼츠 #12는 A안으로 승인할게. Drive 권한도 오늘 안에 풀어 줘" : team === "kr" ? "YT 쇼츠 #12 섬네일은 A안으로 최종 파일 내보내 줘" : "쇼츠 #12 섬네일은 A안으로 가고, 업로드는 금요일 11시로 잡아줘" },
    { id: 3, from: "boss", at: Date.now() - 1000 * 60 * 11, text: team === "hq" ? "확인했어요. AI 총괄 실장이 이지현 사무실과 연결 담당에게 나눠 맡겼어요." : team === "kr" ? "확인했어요. 그래픽 디자이너에게 전달했어요." : "확인했어요. 쇼츠 리드와 업로드 담당에게 전달했어요.", order: team === "hq" ? "쇼츠 #12 A안 승인 · Drive 쓰기 권한 요청 (바로)" : team === "kr" ? "쇼츠 #12 섬네일 A안 최종 파일 (바로)" : "쇼츠 #12 섬네일 A안 · 금 11:00 예약 (바로)" },
  ]);
  const lastQuestion = useRef<string | null>(null);
  useEffect(() => {
    if (!statusQuestion || lastQuestion.current === statusQuestion.id) return;
    lastQuestion.current = statusQuestion.id;
    const { id, agentName, roomName, reply, details } = statusQuestion;
    const at = Date.now();
    setTab("boss");
    setMini(false);
    setMsgs(previous => [
      ...previous,
      { id: id + "-question", from: "me", at, text: `${agentName}, 지금 뭐 하고 있어?` },
      { id: id + "-reply", from: "boss", speaker: `${agentName} · ${roomName}`, at, text: reply, bullets: details },
    ]);
  }, [statusQuestion]);

  const listRef = useRef<HTMLDivElement>(null);
  const sendingOrder = useRef(false);
  const [executing,setExecuting]=useState(false);
  const [orderError,setOrderError]=useState("");
  async function saveOrder(prompt:string,id:string,name:string) {
    if(sendingOrder.current) return false;
    sendingOrder.current=true;
    setOrderError("");
    setExecuting(true);
    try {
      const [job]=await directOrder(team,prompt,[{id,name}],rooms);
      return [job.result,job.lead+" · "+job.review,"결재함에 올렸습니다."].join("\n\n");
    }
    catch(error) {setOrderError(error instanceof Error?error.message:"지시를 저장하지 못했어요.");return false;}
    finally {sendingOrder.current=false;setExecuting(false);}
  }
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, tab, mini, threads, talkWith]);

  const next = () => {
    const n = seq + 1;
    setSeq(n);
    return n;
  };
  const send = (sentAt: number) => {
    const text = draft.trim();
    if (!text) return;
    const tools = needsSearch(text)?[]:findTaskTools(text);
    setDraft("");
    const id = next();
    const mine: Msg = { id, from: "me", text, at: sentAt };
    const reply: Msg = tools.length ? { id: id + 1000, from: "boss", at: sentAt, text: "업무를 배정하기 전에 필요한 도구를 확인해 주세요.", tools } : {
          id: id + 1000,
          from: "boss",
          at: sentAt,
          text: "이렇게 나눠서 진행하려고 해요. 괜찮으면 '이대로 지시'를 눌러 주세요.",
          bullets: ["담당 방에 업무 나누기", "팀장 검토 · 사람의 결정이 필요한 건은 대표실에 요청", "완료되면 여기로 보고"],
          pending: draft,
        };
    setMsgs((m) => [...m, mine, reply]);
  };
  const confirm = async (id: Msg["id"], text: string) => {
    const report=await saveOrder(text,"boss","대표");if(!report)return;
    const o=text.slice(0,46);
    setMsgs((m) => [...m.map((x) => (x.id === id ? { ...x, pending: undefined } : x)), { id: next() + 2000, from: "boss", at: Date.now(), text: report, order: o }]);
  };
  const suggest = () => {
    setMsgs((m) => [
      ...m,
      {
        id: next() + 3000,
        from: "boss",
        at: Date.now(),
        text: "지금 해 볼 만한 일이에요.",
        bullets: ["B-roll 저장 권한 켜기 — 막힌 업무 1건이 풀려요", "쇼츠 #13 자막 초안 — 러프컷 끝나면 바로", "다음 주 쇼츠 5편 주제 확정"],
      },
    ]);
    setTab("boss");
  };

  const talk = talkWith ? staff.find((x) => x.a.id === talkWith) : undefined;
  const threadOf = (a: FloorAgent): AMsg[] =>
    threads[a.id] ?? [{ id: 0, from: "agent", at: t0 - 1000 * 60 * 5, text: `안녕하세요, ${a.name}이에요. 지금은 '${a.log}' 하고 있어요. 할 일이나 역할을 편하게 말해 주세요.` }];
  const sendToAgent = async (text0?: string) => {
    if (!talk) return;
    const text = (text0 ?? aDraft).trim();
    if (!text) return;
    const r = readOrder(text, talk.a, restLocation(rooms));
    if(r.order){
      const result=await saveOrder(text0??aDraft,talk.a.id,talk.a.name);
      if(!result)return;
      r.reply=result;r.order="Codex · "+text.slice(0,40);
    }
    setADraft("");
    if (r.patch&&!r.order) onAssign?.(talk.a.id, r.patch);
    const base = threadOf(talk.a);
    const n = base.reduce((max, msg) => Math.max(max, msg.id), 0) + 1;
    setThreads((t) => ({
      ...t,
      [talk.a.id]: [...base, { id: n, from: "me", text, at: Date.now() }, { id: n + 1, from: "agent", text: r.reply, tools: r.tools, at: Date.now(), order: r.order, role: r.role }],
    }));
  };

  const TABS: { k: Tab; l: string; n?: number }[] = [
    { k: "boss", l: "대표" },
    { k: "tasks", l: "업무" },
    { k: "approvals", l: "결재함", n: pending.length+inbox.count },
    { k: "staff", l: "직원" },
    { k: "team", l: "팀" },
    { k: "log", l: "업무 로그" },
  ];

  return (
    <section className={`pc ${mini ? "mini" : ""}`} aria-label="팀 채팅함">
      {executing&&<small role="status">Codex 실행 중 · 초안과 검토 결과를 기다립니다.</small>}
      {orderError && <p role="alert" className="om-order-error">{orderError}</p>}
      <div className="pc-tabs" role="tablist" aria-label="채팅함 탭">
        {TABS.map((t) => (
          <button
            key={t.k}
            role="tab"
            aria-selected={tab === t.k}
            className={tab === t.k ? "on" : ""}
            onClick={() => {
              setOrderError("");setTab(t.k);
              setMini(false);
              if (talkWith) onTalk?.(null);
            }}
          >
            {t.k === "boss" && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 8l4 4 5-7 5 7 4-4-2 11H5Z" />
              </svg>
            )}
            {t.l}
            {t.n != null && <b>{t.n}</b>}
          </button>
        ))}
        <button className="pc-min" aria-label={mini ? "채팅함 펼치기" : "채팅함 최소화"} aria-expanded={!mini} onClick={() => setMini((v) => !v)}>
          {mini ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M7 17L17 7M9 7h8v8" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M5 19h14" />
            </svg>
          )}
        </button>
      </div>

      {!mini && (
        <div className="pc-body">
          {tab === "boss" && onSettings && (
            <button type="button" className="btn-s pc-ceo-link" onClick={onSettings}>
              대표와의 대화
            </button>
          )}
          {tab === "boss" && (
            <>
              <div className="pc-list" ref={listRef} role="log" aria-label="대표 지시 채팅">
                {msgs.map((m) => (
                  <article key={m.id} className={`pc-msg ${m.from}`}>
                    <span className="pc-who">{m.speaker ?? (m.from === "me" ? "나" : "대표")}</span>
                    <p>{m.text}</p><TaskToolLinks tools={m.tools} />
                    {m.bullets && (
                      <ul>
                        {m.bullets.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ul>
                    )}
                    {m.pending && (
                      <button className="btn-s" onClick={() => confirm(m.id, m.pending!)}>
                        이대로 지시
                      </button>
                    )}
                    {m.order && <span className="pc-order">✓ 업무 지시: {m.order}</span>}
                    <time>{hhmm(m.at)}</time>
                  </article>
                ))}
              </div>
              <div className="pc-quick">
                <button className="btn-s" onClick={suggest}>
                  업무 제안 받기
                </button>
              </div>
              <form
                className="pc-send"
                onSubmit={(e) => {
                  e.preventDefault();
                  send(Math.round(performance.timeOrigin + e.timeStamp));
                }}
              >
                <textarea
                  disabled={executing} value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      send(Math.round(performance.timeOrigin + e.timeStamp));
                    }
                  }}
                  placeholder="대표에게 할 말 (예: 다음 주 쇼츠 5편 주제 정해서 기획실에 넘겨 줘)"
                  aria-label="대표에게 할 말"
                  rows={2}
                />
                <button type="submit" className="btn-s primary" disabled={executing||!draft.trim()}>
                  보내기
                </button>
              </form>
            </>
          )}

          {tab === "tasks" && (
            <div className="pc-list">
              {tasks.length ? (
                tasks.map((t) => (
                  <article key={t.id} className="pc-row">
                    <span className="pc-row-head">
                      <b>{t.title}</b>
                      <StatusChip status={t.status} />
                    </span>
                    <span className="pc-sub">{t.reason ?? t.next}</span>
                  </article>
                ))
              ) : (
                <p className="pc-empty">등록된 업무가 없어요. 대표 탭에서 지시해 보세요.</p>
              )}
            </div>
          )}

          {tab === "approvals" && (
            <div className="pc-list">
              {inbox.view}
              {pending.map((a) => (
                <article key={a.id} className="pc-row">
                  <span className="pc-row-head">
                    <b>{a.title}</b>
                    <span className="pc-tag">결재 대기</span>
                  </span>
                  <span className="pc-sub">
                    {rooms.find((r) => r.id === a.room)?.name ?? a.room} · {a.rec || a.sub}
                  </span>
                </article>
              ))}
              <button className="btn-s" onClick={() => onOpenRoom(rooms.find((r) => r.kind === "meeting")?.id ?? "boss")}>
                대표실에서 결재하기 ↓
              </button>
            </div>
          )}

          {tab === "staff" && talk && (
            <>
              <div className="pc-talk-head">
                <button type="button" className="btn-s sm" onClick={() => onTalk?.(null)} aria-label="직원 목록으로">
                  ← 직원
                </button>
                <span>
                  <b>
                    <i style={{ background: talk.a.color }} aria-hidden="true" />
                    {talk.a.name}
                    {talk.a.lead ? " · 팀장" : ""}
                  </b>
                  <small>
                    {talk.r.name} · {talk.a.role}
                  </small>
                </span>
                <span className="pc-talk-side">
                  <span className={`pc-st st-${talk.a.status}`}>{DESK_LABEL[talk.a.status]}</span>
                  <span className="pc-ai">{aiLabel(talk.a.ai)}</span>
                  {onProfile && (
                    <button type="button" className="btn-s" onClick={() => onProfile(talk.a.id)}>
                      프로필
                    </button>
                  )}
                </span>
              </div>
              <div className="pc-list" ref={listRef}>
                {threadOf(talk.a).map((m) => (
                  <article key={m.id} className={`pc-msg ${m.from === "me" ? "me" : "boss"}`}>
                    <span className="pc-who">{m.from === "me" ? "나" : talk.a.name}</span>
                    <p>{m.text}</p><TaskToolLinks tools={m.tools} />
                    {m.order && <span className="pc-order">✓ 할 일 배정: {m.order}</span>}
                    {m.role && <span className="pc-order role">✓ 역할 변경: {m.role}</span>}
                    <time>{hhmm(m.at)}</time>
                  </article>
                ))}
              </div>
              <div className="pc-quick">
                {["지금 뭐 하고 있어?", `역할: ${talk.a.role}`, "오늘 안에 끝낼 일 하나 골라서 시작해 줘"].map((q) => (
                  <button key={q} type="button" className="btn-s" onClick={() => setADraft(q)}>
                    {q.length > 14 ? `${q.slice(0, 14)}…` : q}
                  </button>
                ))}
              </div>
              <form
                className="pc-send"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendToAgent();
                }}
              >
                <textarea
                  disabled={executing} value={aDraft}
                  onChange={(e) => setADraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      sendToAgent();
                    }
                  }}
                  placeholder={`${talk.a.name}에게 할 말 (예: 쇼츠 #14 자막 초안 오늘 안에 / 역할: 섬네일 A/B 테스트)`}
                  aria-label={`${talk.a.name}에게 할 말`}
                  rows={2}
                />
                <button type="submit" className="btn-s primary" disabled={executing||!aDraft.trim()}>
                  보내기
                </button>
              </form>
            </>
          )}

          {tab === "staff" && !talk && (
            <div className="pc-list">
              <p className="pc-empty" style={{ margin: 0 }}>직원을 누르면 1:1 대화가 열려요. 할 일이나 역할을 말로 맡기고, 프로필 버튼으로 기억 · 매뉴얼 · 스킬 · AI를 정해요.</p>
              {rooms
                .filter((r) => r.agents.length)
                .map((r) => (
                  <section key={r.id} className="pc-dept">
                    <h4>
                      <i style={{ background: r.floor }} aria-hidden="true" />
                      {r.name}
                      <span>{r.agents.length}명</span>
                    </h4>
                    {r.agents.map((a) => (
                      <button key={a.id} className="pc-row pc-staff" onClick={() => onTalk?.(a.id)}>
                        <span className="pc-row-head">
                          <b>
                            <i style={{ background: a.color }} aria-hidden="true" />
                            {a.name}
                            {a.lead ? " · 팀장" : ""}
                          </b>
                          <span className={`pc-st st-${a.status}`}>{DESK_LABEL[a.status]}</span>
                        </span>
                        <span className="pc-sub">{a.log}</span>
                      </button>
                    ))}
                  </section>
                ))}
            </div>
          )}

          {tab === "team" &&
            (() => {
              const r = teamRoom ? rooms.find((x) => x.id === teamRoom) : undefined;
              return r ? (
                <TeamRoomChat
                  officeTeam={team} rooms={rooms}
                  key={r.id}
                  room={r}
                  thread={teamThreads[r.id]}
                  onThread={(m) => setTeamThreads((t) => ({ ...t, [r.id]: m }))}
                  onBack={() => setTeamRoom(null)}
                  onAssign={onAssign}
                  onRoomPatch={(p) => onRoomPatch?.(r.id, p)}
                />
              ) : (
                <TeamRoomList rooms={rooms} onOpen={setTeamRoom} />
              );
            })()}

          {tab === "log" && (
            <div className="pc-list">
              {[...msgs.filter((m) => m.order).map((m) => ({ id: `c${m.id}`, at: m.at, who: "대표", text: `업무 지시 — ${m.order}` })), ...logs]
                .sort((a, b) => b.at - a.at)
                .map((l) => (
                  <article key={l.id} className="pc-row">
                    <span className="pc-row-head">
                      <b>{l.who}</b>
                      <time>{timeAgo(l.at)}</time>
                    </span>
                    <span className="pc-sub">{l.text}</span>
                  </article>
                ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
