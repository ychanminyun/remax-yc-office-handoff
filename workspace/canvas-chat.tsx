"use client";
import {requestedApps} from "./app-requests";
import {useAppRequests} from "./app-request-dialog";
import { useEffect, useRef, useState } from "react";
import { inDemo, officeLocal } from "../demo-view";
import { sharePreview } from "../share-preview";
import { TEAM_FLOOR } from "./team-floor";
import { connectCanvasBridge } from "./canvas-bridge";
import { dialoguePrompt, type Dialogue } from "./canvas-types";
import { Panel } from "./ui";
import { contentOfficeNames as teamNames } from "./team-directory";
import { type Entry, type Feed, type Side } from "./canvas-types";

const endpoint = "/api/teams/office-canvas";
const demoKey = "canvas-demo-chat-v1";
const demoMembers = (side: Side) =>
  TEAM_FLOOR[side].flatMap((room) =>
    room.agents.map(({ id, name }) => ({ id, name })),
  );
const demoEntries = (): Entry[] =>
  JSON.parse(officeLocal.getItem(demoKey) || "[]");

function Messages({
  entries,
  channel,
}: {
  entries: Entry[];
  channel: Entry["channel"];
}) {
  const apps = useAppRequests();
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const rows = entries.filter((row) => row.channel === channel);
  const last = rows.at(-1)?.id;
  const previous = useRef(last);
  useEffect(() => {
    if (channel !== "agent" || last === previous.current) return;
    const index = rows.findIndex(row => row.id === previous.current);
    previous.current = last;
    const incoming = rows.slice(index + 1).flatMap(row => row.lines)
      .filter(line => line.turn && requestedApps(line.text).length);
    if (incoming.length) void apps.inspect(requestedApps(incoming.map(line => line.text).join("\n")),incoming.map(line => line.author).join(", "));
  }, [channel,last,rows,apps]);
  useEffect(() => {
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [last]);
  return (
    <>
    {channel==="agent" && apps.view}
    <div
      ref={log}
      role="log"
      aria-label={
        channel === "agent" ? "에이전트 대화 기록" : "사용자 대화 기록"
      }
      onScroll={(e) => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 45;
      }}
      style={{
        maxHeight: 260,
        overflowY: "auto",
        display: "grid",
        gap: 8,
        overflowWrap: "anywhere",
      }}
    >
      {!rows.length && (
        <span className="muted">
          {channel === "agent"
            ? "두 사무실의 에이전트가 주고받은 대화가 여기에 표시됩니다."
            : "아직 메시지가 없습니다."}
        </span>
      )}
      {rows.map((row) => (
        <div key={row.id} className="msg">
          {row.lines.map((line, i) => (
            <div key={i} style={{ paddingBlock: 4 }}>
              <span
                className={
                  line.admin
                    ? "badge"
                    : line.team === "yt"
                      ? "who-yt"
                      : "who-kr"
                }
              >
                {line.admin ? "관리자" : teamNames[line.team]}
              </span>{" "}
              <b>{line.author}</b>{" "}
              <small className="muted">
                {channel === "agent" &&
                  (line.turn
                    ? (line.source === "bridge" ? "로컬 Codex" : "서버 AI") +
                      " · " +
                      line.turn +
                      "번째 발언 · "
                    : !i && "주제 · ")}
                {new Date(row.at).toLocaleString("ko-KR", {
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </small>
              <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>
                {line.text}
                {channel==="agent" && !!line.turn && apps.action(line.text,line.author)}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
    </>
  );
}

export function CanvasChat({ team, admin }: { team: Side; admin: boolean }) {
  const [feed, setFeed] = useState<Feed>();
  const [demo] = useState(() => inDemo() || sharePreview);
  const [offline, setOffline] = useState(false);
  const [selected, select] = useState({ yt: "", kr: "" });
  const running = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const localThread = "canvas-dialogue-" + (admin ? "hq" : team);
  const refresh = useRef(() => {});
  useEffect(() => {
    let active = true,
      loading = false,
      version = 0,
      cursor = "",
      polls = 0;
    const local = demo;
    const load = async (force = false) => {
      if (loading && !force) return;
      loading = true;
      const current = ++version;
      try {
        if (local) {
          setFeed({
            entries: demoEntries(),
            roster: { yt: demoMembers("yt"), kr: demoMembers("kr") },
            name: admin ? "관리자 데모" : "데모 사용자",
            ai: false,
            dialogue: JSON.parse(officeLocal.getItem(localThread) || "null"),
            admin,
          });
        } else {
          const res = await fetch(
            endpoint +
              (!force && cursor && ++polls % 30 ? "?after=" + cursor : ""),
            { cache: "no-store", signal: AbortSignal.timeout(10000) },
          );
          if (!res.ok) {
            if (
              active &&
              current === version &&
              [401, 403].includes(res.status)
            ) {
              setFeed(undefined);
              cursor = "";
            }
            throw Error();
          }
          const data = await res.json();
          if (!active || current !== version) return;
          if (!data.unchanged) {
            cursor = data.entries.at(-1)?.id ?? "empty";
            setFeed(data);
          }
        }
        setOffline(false);
      } catch {
        if (active && current === version) setOffline(true);
      } finally {
        if (current === version) loading = false;
      }
    };
    const reload = () => void load(true);
    refresh.current = reload;
    reload();
    const timer = local
      ? undefined
      : window.setInterval(() => void load(), 1000);
    window.addEventListener("focus", reload);
    if (local) window.addEventListener("storage", reload);
    return () => {
      active = false;
      running.current?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener("storage", reload);
      refresh.current = () => {};
    };
  }, [team, admin, demo, localThread]);
  if (!feed)
    return (
      <Panel title="캔버스 대화">
        {offline
          ? "채팅 연결 실패 · 로그인 상태를 확인해 주세요."
          : "대화를 불러오는 중…"}
      </Panel>
    );
  const other = team === "yt" ? "kr" : "yt";
  const chosen = (side: Side) =>
    feed.roster[side].find((a) => a.id === selected[side]) ??
    feed.roster[side][0];
  const post = async (body: Record<string, unknown>, signal?: AbortSignal) => {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "전송 실패");
    return data;
  };
  const appendDemo = (entry: Entry, d?: Dialogue) => {
    officeLocal.setItem(
      demoKey,
      JSON.stringify([...demoEntries().slice(-159), entry]),
    );
    if (d) officeLocal.setItem(localThread, JSON.stringify(d));
  };
  const discuss = async (text?: string) => {
    if (running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setNotice("");
    try {
      let d: Dialogue | undefined = text ? undefined : feed.dialogue;
      const bridge = (d ? d.source === "bridge" : !feed.ai)
        ? connectCanvasBridge(signal)
        : undefined;
      setProgress("AI 연결 중…");
      if (bridge) await bridge.ready;
      if (text) {
        const yt = chosen("yt")!.id,
          kr = chosen("kr")!.id;
        if (demo) {
          const id = crypto.randomUUID();
          d = {
            id,
            topic: text,
            start: team,
            yt,
            kr,
            count: 0,
            history: [],
            source: "bridge",
          };
          appendDemo(
            {
              id,
              channel: "agent",
              at: Date.now(),
              lines: [
                { team, admin, author: feed.name, text, thread: id, turn: 0 },
              ],
            },
            d,
          );
        } else
          d = (
            await post(
              { channel: "agent", action: "start", text, yt, kr },
              signal,
            )
          ).dialogue;
        refresh.current();
      }
      if (!d) throw Error("대화 주제를 입력해 주세요.");
      let conversation: Dialogue = d;
      while (!signal.aborted) {
        signal.throwIfAborted();
        const { side, speaker } = dialoguePrompt(conversation, feed.roster);
        setProgress(teamNames[side] + " · " + speaker.name + " 작성 중");
        const result = await bridge?.run(conversation, feed.roster);
        signal.throwIfAborted();
        if (demo && result) {
          const line = {
            team: side,
            author: speaker.name,
            text: result,
            thread: conversation.id,
            turn: conversation.count + 1,
            source: conversation.source,
          };
          conversation = {
            ...conversation,
            count: line.turn,
            history: [...conversation.history, line].slice(-8),
          };
          appendDemo(
            {
              id: crypto.randomUUID(),
              at: Date.now(),
              channel: "agent",
              lines: [line],
            },
            conversation,
          );
        } else
          conversation = (
            await post(
              {
                channel: "agent",
                action: "turn",
                thread: conversation.id,
                count: conversation.count,
                result,
              },
              signal,
            )
          ).dialogue;
        refresh.current();
      }
      setNotice("대화를 중지했습니다.");
    } catch (e) {
      if (!signal.aborted) throw e;
      setNotice("대화를 중지했습니다.");
    } finally {
      controller.abort();
      running.current = null;
      setProgress("");
      refresh.current();
    }
  };
  const send = async (channel: Entry["channel"], text: string) => {
    if (channel === "agent") return discuss(text);
    if (demo)
      appendDemo({
        id: crypto.randomUUID(),
        channel,
        at: Date.now(),
        lines: [{ team, admin, author: feed.name, text }],
      });
    else await post({ channel, text });
    refresh.current();
  };

  return (
    <div className="stack">
      <small role="status" className="muted">
        {offline
          ? "연결 끊김 · 재시도 중"
          : demo
            ? "데모 · 이 브라우저에서만 공유"
            : "채팅 1초마다 업데이트"}{" "}
        · {feed.admin ? "관리자 · " : ""}
        {feed.name}
      </small>
      <Panel title="사용자 채팅">
        <Messages entries={feed.entries} channel="user" />
        <Composer channel="user" send={send} />
      </Panel>
      <Panel title="에이전트 채팅">
        <Messages entries={feed.entries} channel="agent" />
        {
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
              marginTop: 12,
            }}
          >
            {([team, other] as Side[]).map((side) => (
              <label key={side} className="field" style={{ minWidth: 0 }}>
                <span>{teamNames[side]} 에이전트</span>
                <select
                  disabled={!!progress}
                  className="field-input"
                  style={{ width: "100%", minWidth: 0 }}
                  value={chosen(side)?.id ?? ""}
                  onChange={(e) =>
                    select({ ...selected, [side]: e.target.value })
                  }
                >
                  {feed.roster[side].map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        }
        {
          <div className="stack" style={{ marginTop: 12, gap: 10 }}>
            <small className="muted">
              {feed.ai ? "서버 AI" : "로컬 Codex · YC Office Bridge 팝업 필요"}{" "}
              · 중지할 때까지 대화가 이어지고 발언마다 AI 사용량이 소모됩니다. 실행 중에는 이 화면을 열어 두세요.
            </small>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              {progress ? (
                <button
                  className="btn-s"
                  onClick={() => running.current?.abort()}
                >
                  대화 중지
                </button>
              ) : (
                feed.dialogue && (
                  <button
                    className="btn-s"
                    onClick={() =>
                      void discuss().catch((e) => setNotice(e.message))
                    }
                  >
                    이전 대화 이어가기
                  </button>
                )
              )}
            </div>
            {feed.dialogue && (
              <small className="muted" style={{ overflowWrap: "anywhere" }}>
                이전 주제 · {feed.dialogue.topic} · 기존 참여자로 이어집니다.
              </small>
            )}
            <span role="status">{progress || notice}</span>
            {!chosen(team) || !chosen(other) ? (
              <p>양쪽 사무실에 에이전트가 필요합니다.</p>
            ) : (
              <Composer channel="agent" send={send} disabled={!!progress} />
            )}
          </div>
        }
      </Panel>
    </div>
  );
}

function Composer({
  channel,
  send,
  disabled,
}: {
  disabled?: boolean;
  channel: Entry["channel"];
  send: (channel: Entry["channel"], text: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const agent = channel === "agent";
  const label = agent ? "에이전트 대화 주제" : "두 팀에 메시지 보내기";
  return (
    <form
      style={{ marginTop: 12 }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || busy || !text.trim()) return;
        setBusy(true);
        setError("");
        try {
          await send(channel, text.trim());
          setText("");
        } catch (err) {
          setError(err instanceof Error ? err.message : "전송에 실패했습니다.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div style={{ display: "flex", gap: 6 }}>
        <input
          className="field-input"
          style={{ flex: 1, minWidth: 0 }}
          aria-label={label}
          placeholder={label}
          maxLength={1000}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn-s" disabled={disabled || busy || !text.trim()}>
          {busy
            ? agent
              ? "대화 중…"
              : "전송 중…"
            : agent
              ? "대화 시작"
              : "보내기"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
