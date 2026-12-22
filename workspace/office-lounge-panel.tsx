"use client";

import { useEffect, useRef, useState } from "react";
import { ideaLabels, loungeRunning, type IdeaDecision, type LoungeDetail, type LoungeList } from "./office-lounge";
import { officeInfo } from "./team-directory";
import { DESK_LABEL, loungeRoom } from "./team-floor";
import type { TeamOffice } from "./team-office";
import { timeAgo, useOrg } from "./org";
import { managementApi, useManagementData } from "./use-office-management";
import { Panel } from "./ui";

const resource = "office-lounge";
const topicsByOffice = {
  hq: ["이번 주 YT · KR 우선순위를 어떻게 나눌까?", "결재가 쌓이지 않게 하는 보고 방식", "막힌 연결(Drive · Dropbox)을 먼저 풀 순서"],
  yt: ["이번 달 구독자 목표를 달성하려면 무엇부터 해야 할까?", "쇼츠 첫 3초를 더 강하게 만드는 법", "막힌 B-roll 저장 문제 대신 할 수 있는 일"],
  kr: ["섬네일 시안을 하루 안에 넘기려면?", "캐러셀 저장하기를 늘리는 구성", "전단 템플릿을 매물마다 빨리 바꾸는 법"],
};

export function OfficeLounge({ office, visible }: { office: TeamOffice; visible: boolean }) {
  const room = loungeRoom(office.visibleRooms);
  return <Panel title="AI 라운지" className="office-lounge-panel">
    {room ? <LoungeRoom office={office} visible={visible}/>
      : <p className="muted">이 사무실에 등록된 라운지가 없어요.</p>}
  </Panel>;
}

function LoungeRoom({ office, visible }: { office: TeamOffice; visible: boolean }) {
  const { state: org } = useOrg();
  const { team } = office;
  const roster = office.visibleRooms.filter(room => room.kind === "desks").flatMap(room =>
    room.agents.map(agent => ({ id:agent.id, name:agent.name, room:room.name, status:agent.status })));
  const topics = topicsByOffice[team as keyof typeof topicsByOffice] ?? [];
  const [topic, setTopic] = useState("");
  const [members, setMembers] = useState(() => roster.slice(0,3).map(agent => agent.id));
  const [turns, setTurns] = useState(4);
  const [chosen, setChosen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const startId = useRef<string | null>(null);
  const postIds = useRef<Record<string,string>>({});
  const chat = useRef<HTMLDivElement>(null);
  const { data: list, error: listError, refresh: refreshList } = useManagementData<LoungeList>(resource, { team }, visible, 2800);
  const currentId = chosen ?? list?.threads[0]?.id;
  const { data: detail, error: detailError, refresh: refreshDetail } = useManagementData<LoungeDetail>(
    resource, { team, thread:currentId ?? "" }, visible && Boolean(currentId), 1600,
  );
  const thread = detail?.thread;
  const selected = members.filter(id => roster.some(agent => agent.id === id));
  const currentDraft = currentId ? drafts[currentId] ?? "" : "";
  const messages = detail?.messages ?? [];
  const latest = messages.at(-1)?.id;
  const ideas = detail?.ideas ?? [];
  const ideaByMessage = new Map(ideas.map(idea => [idea.messageId, idea]));
  const now = Date.now();
  const running = thread ? loungeRunning(thread, now) : false;
  const feed = [
    ...org.messages.map(message => ({ id:"canvas-"+message.id, who:message.who, at:message.at, text:message.text })),
    ...org.log.filter(log => log.who === officeInfo(team).label).map(log => ({ id:log.id, who:log.who, at:log.at, text:log.text })),
  ].sort((a,b) => b.at-a.at).slice(0,12);

  useEffect(() => {
    if (visible && chat.current) chat.current.scrollTop = chat.current.scrollHeight;
  }, [visible, currentId, latest]);

  async function change(body: Record<string, unknown>, done?: (result: { id?: string }) => void) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    setActionError("");
    try {
      const result = await managementApi<{ id?: string }>(resource, { team }, body);
      done?.(result);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "라운지 변경 내용을 저장하지 못했어요.");
    } finally {
      await Promise.all([refreshList(), refreshDetail()]);
      setBusy(false);
    }
  }

  function start() {
    if (!topic.trim()) return;
    const id = startId.current ??= crypto.randomUUID();
    void change({ action:"start", id, topic, turns, members:selected }, result => {
      setChosen(result.id ?? id);
      setTopic("");
      startId.current = null;
    });
  }

  function post() {
    if (!currentId || !currentDraft.trim()) return;
    const id = postIds.current[currentId] ??= crypto.randomUUID();
    void change({ action:"post", thread:currentId, text:currentDraft, id }, () => {
      delete postIds.current[currentId];
      setDrafts(previous => ({ ...previous, [currentId]:"" }));
    });
  }

  function editTopic(value: string) {
    setTopic(value);
    startId.current = null;
  }

  return <>
    {actionError && <p className="lounge-feedback" role="alert">{actionError}</p>}
    {notice && <p className="lounge-feedback" role="status">{notice}</p>}
    <div className="pxw-lounge">
      <section className="pxw-col" aria-label="라운지 대화 목록">
        <form className="stack" onSubmit={event => { event.preventDefault(); start(); }}>
          <b className="pxw-h">새 대화</b>
          <input className="pxw-input" value={topic} disabled={busy} maxLength={240} placeholder="대화 주제"
            aria-label="대화 주제" onChange={event => editTopic(event.target.value)}/>
          {topics.length > 0 && <div className="pxw-topics">
            {topics.map(topic => <button type="button" key={topic} className="px-btn" disabled={busy} onClick={() => editTopic(topic)}>{topic}</button>)}
          </div>}
          <span className="pxw-dim">참여 에이전트 · 최대 4명</span>
          <div className="pxw-people">
            {roster.map(agent => <button type="button" key={agent.id} className={selected.includes(agent.id) ? "on" : ""}
              disabled={busy || (selected.length >= 4 && !selected.includes(agent.id))} aria-pressed={selected.includes(agent.id)}
              onClick={() => {
                startId.current = null;
                setMembers(selected.includes(agent.id) ? selected.filter(id => id !== agent.id) : [...selected, agent.id]);
              }}>{agent.name} <span>{agent.room} · {DESK_LABEL[agent.status]}</span></button>)}
          </div>
          {selected.length > 0 && <label className="pxw-row">
            <span className="pxw-dim">에이전트가 말하는 횟수</span>
            <input className="pxw-input num" type="number" min={1} max={8} value={turns} disabled={busy}
              onChange={event => { startId.current = null; setTurns(Math.max(1, Math.min(8, Number(event.target.value) || 1))); }}/>
          </label>}
          <button type="submit" className="btn-s primary" disabled={busy || !topic.trim()}>대화 시작</button>
        </form>
        {listError && <p role="alert">{listError}</p>}
        {list && list.threads.length > 0 && <ul className="pxw-convs">
          {list.threads.map(item => <li key={item.id}><button type="button" className={currentId === item.id ? "on" : ""}
            aria-pressed={currentId === item.id} onClick={() => { setChosen(item.id); setActionError(""); setNotice(""); }}>
            <b>{item.topic}</b><span className="pxw-dim">{item.createdBy} · {timeAgo(item.createdAt)}</span>
          </button></li>)}
        </ul>}
      </section>
      <section className="pxw-col mid" aria-label="현재 라운지 대화">
        {thread ? <>
          <div className="lounge-thread-title">
            <h3>{thread.topic}</h3>
            {running && detail?.canStop && <button className="btn-s sm" type="button" disabled={busy}
              onClick={() => void change({ action:"stop", thread:thread.id })}>에이전트 답변 중단</button>}
          </div>
          <div className="pxw-talk" role="log" aria-label="라운지 대화 메시지" ref={chat}>
            {!messages.length && <p className="muted">{running ? "에이전트 답변을 기다리는 중이에요." : "첫 메시지를 보내 대화에 참여하세요."}</p>}
            {messages.map(message => <article key={message.id} data-speaker={message.kind}>
              <span className="pxw-who">{message.author} <em>{message.kind === "agent" ? "에이전트 예시" : message.kind === "admin" ? "관리자" : "인간 사용자"}</em></span>
              <p>{message.text}</p>
              <div className="lounge-message-actions">
                {ideaByMessage.has(message.id)
                  ? <span className="badge">아이디어 · {ideaLabels[ideaByMessage.get(message.id)!.status]}</span>
                  : <button type="button" className="btn-s sm" disabled={busy}
                    onClick={() => void change({ action:"idea", id:crypto.randomUUID(), thread:thread.id, messageId:message.id },
                      () => setNotice("아이디어를 등록했어요."))}>아이디어 등록</button>}
              </div>
            </article>)}
          </div>
          <form className="lounge-compose" onSubmit={event => { event.preventDefault(); post(); }}>
            <textarea aria-label="라운지 메시지" rows={2} value={currentDraft} placeholder="대화에 메시지 보내기" maxLength={4000} disabled={busy}
              onChange={event => {
                delete postIds.current[thread.id];
                setDrafts(previous => ({ ...previous, [thread.id]:event.target.value }));
              }}/>
            <button type="submit" className="btn-s primary" disabled={busy || !currentDraft.trim()}>보내기</button>
          </form>
        </> : <p className="pxw-empty">{detailError || (currentId ? "대화를 불러오는 중이에요." : "새 대화를 시작하거나 목록에서 참여할 대화를 선택하세요.")}</p>}
      </section>
      <aside className="pxw-col" aria-label="라운지 아이디어">
        <h3 className="pxw-h">아이디어</h3>
        {ideas.length ? <ul className="lounge-ideas">
          {ideas.map(idea => <li key={idea.id}>
            <div className="row"><strong>{idea.author}</strong><span className={`badge ${idea.status === "approved" ? "tone-ok" : idea.status === "rejected" ? "tone-bad" : "tone-warn"}`}>{ideaLabels[idea.status]}</span></div>
            <p>{idea.text}</p>
            {idea.reviewer && <small className="muted">검토한 관리자 · {idea.reviewer}</small>}
            {list?.canReview && <div className="row lounge-idea-actions" aria-label="아이디어 결정">
              {(["approved", "rejected", "held"] as IdeaDecision[]).map(status => <button type="button" key={status} className="btn-s sm"
                disabled={busy || idea.status === status} onClick={() => void change({
                  action:"decide", id:idea.id, thread:thread?.id, version:idea.version, status,
                }, () => setNotice(`아이디어를 ${ideaLabels[status]}했어요.`))}>{ideaLabels[status]}</button>)}
            </div>}
          </li>)}
        </ul> : <p className="muted">등록된 아이디어가 없어요.</p>}
        {feed.length > 0 && <details className="lounge-feed">
          <summary>업무 중 오간 말</summary>
          <ul className="pxw-feed">{feed.map(item => <li key={item.id}>
            <span className="pxw-dim">{timeAgo(item.at)}</span> <b>{item.who}</b><p>{item.text}</p>
          </li>)}</ul>
        </details>}
      </aside>
    </div>
  </>;
}
