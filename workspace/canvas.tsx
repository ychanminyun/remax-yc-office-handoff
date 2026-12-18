"use client";
import { useEffect, useRef, useState } from "react";
import { inDemo, officeLocal } from "../demo-view";
import { sharePreview } from "../share-preview";
import "./canvas-work-editor.css";
import {CanvasWorkThread} from "./canvas-work-thread";
import { CanvasChat } from "./canvas-chat";
import { contentOfficeNames as teamNames } from "./team-directory";
import { type Roster, type Side } from "./canvas-types";
import {
  changeWork,
  decisions,
  peer,
  workSide,
  workDetail,
  type Change,
  type Decision,
  type Work,
  type CanvasDeskJob,
} from "./canvas-work";
import { TEAM_FLOOR } from "./team-floor";
import { timeAgo, useOrg } from "./org";
import { Kpis, StatusChip } from "./org-ui";
import { PageHead, Panel } from "./ui";
import { BlockGrid } from "./block-grid";
import { archiveLocalItem } from "./office-trash-client";
import { AgentPortrait } from "./agent-portrait";
import { looksFor } from "./office-art";

const url = "/api/teams/office-canvas?work=1";
const key = "canvas-work-v1";
type Snapshot = {
  links: Work[];
  roster: Roster;
  log: { id: string; at: number; text: string }[];
};
const people = (side: Side) =>
  TEAM_FLOOR[side]
    .filter((r) => !r.hidden && r.kind === "desks")
    .flatMap((r) => r.agents.map(({ id, name }) => ({ id, name })));
type Apply = (change: Change, onSaved?: (work: Work) => void) => Promise<boolean>;

function Review({
  work,
  roster,
  apply,
  busy,
}: {
  work: Work;
  roster: Roster;
  apply: Apply;
  busy: boolean;
}) {
  const [decision, set] = useState(work.decision);
  const [agent, pick] = useState(work.assignee?.id ?? "");
  const receiver = peer(work.owner);
  return (
    <form
      className="stack"
      style={{ gap: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        void apply({
          action: "review",
          id: work.id,
          revision: work.revision,
          decision,
          agent: decision === "rejected" ? "" : agent,
        });
      }}
    >
      <label className="field">
        <span>{teamNames[receiver]} 담당 AI 에이전트</span>
        <select
          className="field-input"
          value={agent}
          disabled={decision === "rejected"}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">담당자 선택</option>
          {roster[receiver].map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <div
        style={{
          display: "flex",
          gap: 14,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        {(Object.keys(decisions) as Decision[]).map((k) => (
          <label
            key={k}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              cursor: "pointer",
            }}
          >
            <input
              style={{ margin: 0, accentColor: "var(--text)" }}
              type="checkbox"
              checked={decision === k}
              onChange={() => set(k)}
            />{" "}
            {decisions[k]}
          </label>
        ))}
        <button
          className="btn-s sm"
          disabled={busy || (decision === "approved" && !agent)}
        >
          처리 저장
        </button>
      </div>
      {decision === "approved" && !agent && (
        <small>승인하려면 담당 에이전트를 선택하세요.</small>
      )}
    </form>
  );
}

export function Canvas({
  team,
  admin = false,
}: {
  team: Side;
  admin?: boolean;
}) {
  const { state: org, ready } = useOrg();
  const [demo] = useState(() => inDemo() || sharePreview);
  const [data, setData] = useState<Snapshot>();
  const [editor, edit] = useState<{
    work?: Work;
    request: boolean;
    copy?: Work;
  }>();
  const quickShare = Boolean(editor && !editor.work && !editor.request && !admin && !demo);
  const [jobs,setJobs]=useState<Partial<Record<Side,CanvasDeskJob[]>>>({});
  const [jobsError,setJobsError]=useState("");
  const [jobRefresh,setJobRefresh]=useState(0);
  const [jobsLoading,setJobsLoading]=useState(false);
  const [sharedNotice,setSharedNotice]=useState("");
  useEffect(()=>{
    if (!editor || editor.work?.deskShare || demo) return;
    const controller=new AbortController();
    setJobsError("");
    setJobsLoading(true);
    const offices = admin ? ["yt","kr"] as const : [team];
    void Promise.allSettled(offices.map(async office => {
        const response = await fetch(url+"&jobs="+office+(quickShare ? "&desk=1" : ""),{cache:"no-store",signal:controller.signal});
        if(!response.ok) throw Error("사무실 업무 목록을 불러오지 못했어요.");
        const list=await response.json();
        if(!controller.signal.aborted) setJobs(items=>({...items,[office]:list}));
    })).then(results=>{
      if (controller.signal.aborted) return;
      setJobsLoading(false);
      if (results.some(result=>result.status==="rejected")) setJobsError("업무 목록을 불러오지 못했어요. 다시 불러와 주세요.");
    });
    return ()=>controller.abort();
  },[editor,demo,admin,team,quickShare,jobRefresh]);
  const [error, show] = useState("");
  const [offline, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const openedWork = useRef("");
  const refresh = useRef(() => {});
  const other = peer(team);
  useEffect(() => {
    if (!ready) return;
    let active = true,
      cursor = "",
      ticket = 0,
      polls = 0,
      loading = false;
    const read = async (force = false) => {
      if (loading && !force) return;
      const n = ++ticket;
      loading = true;
      try {
        if (demo) {
          const local = officeLocal.getItem(key);
          const initial: Snapshot = {
            links: org.links.map((w) => ({
              ...w,
              owner: w.kr.status === "approval" ? "yt" : "kr",
              request: w.kr.status === "approval" || w.yt.status === "approval",
              decision: "pending",
              revision: 1,
              updated: 0,
              by: "데모",
            })),
            roster: { yt: people("yt"), kr: people("kr") },
            log: [],
          };
          if (!local) officeLocal.setItem(key, JSON.stringify(initial));
          setData(local ? JSON.parse(local) : initial);
        } else {
          const res = await fetch(
            url + (!force && cursor && ++polls % 30 ? "&after=" + cursor : ""),
            { cache: "no-store", signal: AbortSignal.timeout(10000) },
          );
          if (!res.ok) {
            if (active && ticket === n && [401, 403].includes(res.status)) {
              setData(undefined);
              cursor = "";
            }
            throw Error();
          }
          const updated = await res.json();
          if (!active || n !== ticket) return;
          if (!updated.unchanged) {
            setData(updated);
            cursor = updated.cursor;
          }
        }
        fail(false);
      } catch {
        if (active && ticket === n) fail(true);
      } finally {
        if (n === ticket) loading = false;
      }
    };
    const load = () => void read(true);
    refresh.current = load;
    load();
    const timer = demo ? undefined : setInterval(() => void read(), 1500);
    if (demo) window.addEventListener("storage", load);
    window.addEventListener("focus", load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("storage", load);
      window.removeEventListener("focus", load);
      refresh.current = () => {};
    };
  }, [ready, demo, org.links]);
  const apply: Apply = async (change, onSaved) => {
    if (busy) return false;
    setBusy(true);
    show("");
    try {
      if (demo) {
        const snap: Snapshot = JSON.parse(officeLocal.getItem(key) ?? "null");
        const old = snap.links.find((w) => w.id === change.id);
        const next = changeWork(
          old,
          change,
          workSide(old, change, team, admin),
          admin ? "관리자 데모" : teamNames[team],
          snap.roster,
        );
        if (old && !next)
          archiveLocalItem({
            kind: "canvas",
            team: old.owner,
            title: old.title,
            detail: workDetail(old),
          });
        snap.links = snap.links.filter((w) => w.id !== old?.id);
        if (next) snap.links.unshift(next);
        snap.log.unshift({
          id: crypto.randomUUID(),
          at: Date.now(),
          text: (next ?? old)!.title + (next ? " · 저장" : " · 삭제"),
        });
        officeLocal.setItem(key, JSON.stringify(snap));
      } else {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        });
        if (!res.ok)
          throw Error((await res.json()).error || "저장하지 못했습니다.");
        if (onSaved) onSaved((await res.json()).item);
      }
      return true;
    } catch (e) {
      show((e as Error).message);
      return false;
    } finally {
      setBusy(false);
      refresh.current();
    }
  };
  const links = data?.links ?? [];
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash.startsWith("work-") || openedWork.current === hash) return;
    const card = document.getElementById(hash);
    if (!card) return;
    openedWork.current = hash;
    card.scrollIntoView({block:"center"});
    card.focus({preventScroll:true});
  }, [links]);
  const waiting = (s: Side) =>
    links.filter((w) => w.request && w.owner !== s && w.decision === "pending")
      .length;
  const draft = editor?.work ?? editor?.copy;
  const open = (v: typeof editor) => {
    show("");
    setSharedNotice("");
    edit(v);
  };
  const EditorBody = quickShare ? "details" : "div";
  const legacy = demo
    ? []
    : org.links.filter(
        (w) =>
          !["k1", "k2", "k3"].includes(w.id) &&
          !links.some((i) => i.title === w.title),
      );
  return (
    <div className="page">
      <PageHead title="캔버스">
        <button
          className="btn-s"
          disabled={!data}
          onClick={() => open({ request: false })}
        >
          ＋ 작업 추가
        </button>
        <button
          className="btn-s primary"
          disabled={!data}
          onClick={() => open({ request: true })}
        >
          {admin ? "연동 업무 요청" : teamNames[other] + "에 요청"}
        </button>
      </PageHead>
      <p className="muted" style={{ margin: "-10px 0 0" }}>
        {teamNames.yt}과 {teamNames.kr}, 관리자가 작업과 대화를 공유합니다. 요청을 받은
        팀과 관리자가 담당자를 지정하고 승인 여부를 결정합니다.
      </p>
      {offline && <p role="alert">작업 연결 끊김 · 재시도 중</p>}
      {error && <p role="alert">{error}</p>}
      {sharedNotice && <p role="status">{sharedNotice}</p>}
      {editor && (
        <Panel
          className="canvas-work-editor"
          action={quickShare ? <button type="button" className="btn-s" onClick={()=>open(undefined)}>닫기</button> : undefined}
          title={
            editor.work
              ? "작업 수정"
              : editor.request
                ? "연동 업무 요청"
                : "연결된 작업 추가"
          }
        >
          {quickShare && <section className="canvas-quick-share" aria-label="내 에이전트 업무 불러오기">
            <div className="canvas-quick-share-heading">
              <h3>내 에이전트 업무 불러오기</h3>
              <button type="button" className="btn-s sm" disabled={jobsLoading}
                onClick={()=>setJobRefresh(value=>value+1)}>다시 불러오기</button>
            </div>
            <p className="muted">공유한 업무의 지시와 결과는 {teamNames[other]}과 관리자가 볼 수 있어요.</p>
            {jobsError && <p role="alert">{jobsError}</p>}
            {jobsLoading && <p role="status">업무를 불러오는 중…</p>}
            {!jobsLoading && !jobsError && jobs[team]?.length === 0 && <p className="muted">공유할 업무나 대기 메모가 없어요.</p>}
            <ul className="canvas-quick-share-list">
              {(jobs[team] ?? []).map(job=><li key={job.id}>
                <AgentPortrait look={looksFor(job.desk.agent)}/>
                <div className="canvas-job-label">
                  <small>{job.department} · {job.agentName}{job.waitingNote ? " · 대기 메모" : ""}</small>
                  <b>{job.title}</b>
                </div>
                <button type="button" className="btn-s sm primary" disabled={busy || jobsLoading || Boolean(jobsError)}
                  aria-label={job.title+" 캔버스에 공유하기"}
                  onClick={()=>void apply({action:"create",desk:job.desk},work=>{
                    const hash = "work-"+work.id;
                    openedWork.current = "";
                    window.history.replaceState(window.history.state,"","#"+hash);
                    setSharedNotice(teamNames[other]+"과 업무를 공유했어요.");
                    edit(undefined);
                  })}>캔버스에 공유하기</button>
              </li>)}
            </ul>
          </section>}
          <EditorBody className={quickShare ? "canvas-manual-entry" : undefined}>
          {quickShare && <summary>직접 입력해 작업 추가</summary>}
          <form
            key={draft?.id ?? String(editor.request)}
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const get = (k: string) => String(f.get(k) ?? "");
              if (
                await apply({
                  action: editor.work ? "edit" : "create",
                  request: editor.request,
                  id: editor.work?.id,
                  revision: editor.work?.revision,
                  title: get("title"),
                  yt: get("yt"),
                  kr: get("kr"),
                  rule: [get("handoff"),get("rule")].filter(Boolean).join(" · ").slice(0,400),
                  sourceYt: demo ? undefined : get("sourceYt"),
                  sourceKr: demo ? undefined : get("sourceKr"),
                  side: get("side") === "kr" ? "kr" : "yt",
                })
              )
                edit(undefined);
            }}
          >
            {admin && !editor.work && (
              <label className="field">
                <span>시작 팀</span>
                <select name="side" className="field-input">
                  <option value="yt">{teamNames.yt} → {teamNames.kr}</option>
                  <option value="kr">{teamNames.kr} → {teamNames.yt}</option>
                </select>
              </label>
            )}
            {!demo && !editor.work?.deskShare && <>
              <p className="muted">선택한 업무의 지시와 현재 결과가 두 사무실 및 관리자에게 공유돼요. 상대 사무실 목록에는 이미 공유된 업무만 표시됩니다.</p>
              {jobsError && <p role="alert">{jobsError}</p>}
              {(["yt","kr"] as const).map(office=>{
                const options = admin || team===office ? (jobs[office] ?? []).filter(item=>item.desk.job) :
                  links.flatMap(item=>item.sources?.[office] ? [item.sources[office]!] : []);
                const saved = draft?.sources?.[office];
                const choices=[...new Map([...options,...(saved?[saved]:[])].map(item=>[item.id,item])).values()];
                const name=office==="yt"?"sourceYt":"sourceKr";
                const own=admin||team===office;
                return <fieldset key={office} className="canvas-job-picker">
                  <legend>{teamNames[office]} · {own?"진행 중 업무":"공유된 업무"}</legend>
                  <label className="canvas-job-option"><input type="radio" name={name} value="" defaultChecked={!saved}/>연결 안 함</label>
                  {!choices.length && <p className="muted">{own
                    ? (jobs[office] ? "공유할 수 있는 배정 업무가 없어요." : "업무를 불러오는 중…")
                    : "이 사무실에서 공유한 업무가 없어요."}</p>}
                  {choices.length>0 && <div className="canvas-job-options">
                    {choices.map(item=><label className="canvas-job-option" key={item.id}>
                      <input type="radio" name={name} value={item.id} defaultChecked={saved?.id===item.id}
                        onChange={event=>{
                          const title=event.target.form?.elements.namedItem("title");
                          if(title instanceof HTMLInputElement && !title.value)title.value=item.title.slice(0,90);
                        }}/>
                      <span className="canvas-job-label">
                        <small>{item.department ?? "부서 미지정"} · {item.agentName}</small>
                        <b>{item.title.slice(0,90)}{item.title.length>90?"…":""}</b>
                      </span>
                    </label>)}
                  </div>}
                </fieldset>;
              })}
            </>}
            <label className="field">
              <span>작업 제목</span>
              <input
                name="title"
                required
                maxLength={160}
                defaultValue={draft?.title}
              />
            </label>
            {([team, other] as Side[]).map((s) => (
              <label key={s} className="field">
                <span>{teamNames[s]} 작업</span>
                <input
                  name={s}
                  maxLength={800}
                  defaultValue={draft?.[s].text}
                />
              </label>
            ))}
            <label className="field">
              <span>연동 조건</span>
              <select name="handoff" defaultValue=""><option value="">조건 선택 안 함</option><option>함께 초안 작성</option><option>초안 검토 후 수정 요청</option><option>승인 후 다음 작업 진행</option></select>
              <input name="rule" maxLength={400} defaultValue={draft?.rule} />
            </label>
            {editor.work && !editor.work.deskShare && (
              <small>
                수정하면 완료 표시가 초기화됩니다. 연동 요청은 담당자를 해제하고
                다시 대기 상태로 돌립니다.
              </small>
            )}
            <div>
              <button
                className="btn-s"
                type="button"
                onClick={() => open(undefined)}
              >
                취소
              </button>{" "}
              <button className="btn-s primary" disabled={busy}>
                {editor.work
                  ? "수정 저장"
                  : editor.request
                    ? "요청 보내기"
                    : "작업 저장"}
              </button>
            </div>
          </form>
          </EditorBody>
        </Panel>
      )}
      {legacy.length > 0 && (
        <details>
          <summary>이 브라우저에만 있는 이전 작업 {legacy.length}건</summary>
          {legacy.map((w) => (
            <p key={w.id}>
              {w.title}{" "}
              <button
                className="btn-s sm"
                onClick={() =>
                  open({
                    request: true,
                    copy: {
                      ...w,
                      owner: team,
                      request: true,
                      decision: "pending",
                      revision: 0,
                      updated: 0,
                      by: "",
                    },
                  })
                }
              >
                검토 후 공유
              </button>
            </p>
          ))}
        </details>
      )}
      <BlockGrid
        storeKey={`${admin ? "hq" : team}:canvas`}
        label="캔버스"
        blocks={[
          {
            id: "kpi",
            title: "숫자 요약",
            box: { x: 0, y: 0, w: 12, h: 3 },
            node: (
              <Kpis
                items={[
                  { label: "연결된 작업", value: links.length },
                  {
                    label: teamNames[team] + " 확인 대기",
                    value: waiting(team),
                  },
                  {
                    label: teamNames[other] + " 확인 대기",
                    value: waiting(other),
                  },
                  {
                    label: "승인된 요청",
                    value: links.filter(
                      (w) => w.request && w.decision === "approved",
                    ).length,
                  },
                ]}
              />
            ),
          },
          {
            id: "links",
            auto: true,
            title: "연결된 작업",
            box: { x: 0, y: 3, w: 7, h: 16 },
            node: (
              <Panel title="연결된 작업">
                <div className="stack">
                  {!links.length && (
                    <span className="muted">
                      {data
                        ? "아직 연결된 작업이 없습니다."
                        : "작업을 불러오는 중…"}
                    </span>
                  )}
                  {links.map((w) => (
                    <article
                      key={w.id}
                      id={"work-" + w.id}
                      tabIndex={-1}
                      className="run-card"
                      style={{
                        overflowWrap: "anywhere",
                        wordBreak: "keep-all",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <b style={{ flex: 1 }}>{w.title}</b>
                        {(admin || team === w.owner || w.deskShare) && (
                            <button
                              className="btn-s sm"
                              onClick={() => {
                                open({ work: w, request: w.request });
                                document
                                  .querySelector(".ws-main")
                                  ?.scrollTo(0, 0);
                                requestAnimationFrame(() =>
                                  document
                                    .querySelector<HTMLInputElement>(
                                      'input[name="title"]',
                                    )
                                    ?.focus(),
                                );
                              }}
                            >
                              수정
                            </button>
                        )}
                        {(admin || team === w.owner) && (
                            <button
                              className="btn-s sm"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  confirm(
                                    "‘" +
                                      w.title +
                                      "’ 작업을 휴지통으로 이동할까요?",
                                  )
                                )
                                  void apply({
                                    action: "delete",
                                    id: w.id,
                                    revision: w.revision,
                                  });
                              }}
                            >
                              삭제
                            </button>
                        )}
                      </div>
                      {w.request && (
                        <div>
                          <b>{decisions[w.decision]}</b> · {teamNames[w.owner]}{" "}
                          → {teamNames[peer(w.owner)]} · 담당{" "}
                          {w.assignee?.name ?? "미지정"}
                        </div>
                      )}
                      <div className="pair">
                        {([team, other] as Side[]).map((s, i) => (
                          <div
                            key={s}
                            className={
                              "side " + (s === team && !admin ? "mine" : "")
                            }
                            style={{ order: i === 0 ? 1 : 3 }}
                          >
                            <span>
                              <span
                                className={s === "yt" ? "who-yt" : "who-kr"}
                              >
                                {teamNames[s]}
                              </span>
                            </span>
                            <span>{w[s].text}</span>
                            {w.sources?.[s] && <details><summary>{w.sources[s]?.agentName} · {w.sources[s]?.title}</summary>
                              <p className="prewrap">{w.sources[s]?.prompt}</p>
                              {w.sources[s]?.result && <p className="prewrap">{w.sources[s]?.result}</p>}
                            </details>}
                            <div>
                              {w.done?.[s] ? (
                                <b>완료</b>
                              ) : (
                                <StatusChip status={w[s].status} />
                              )}{" "}
                              {(admin || team === s) &&
                                (!w.request || w.decision === "approved") && (
                                  <button
                                    className="btn-s sm"
                                    disabled={busy}
                                    onClick={() =>
                                      void apply({
                                        action: "done",
                                        side: s,
                                        id: w.id,
                                        revision: w.revision,
                                      })
                                    }
                                  >
                                    {w.done?.[s] ? "완료 취소" : "완료"}
                                  </button>
                                )}
                            </div>
                          </div>
                        ))}
                        <div
                          className="link-rule"
                          style={{ order: 2, wordBreak: "keep-all" }}
                        >
                          ⇄{" "}
                          <span>
                            {w.rule.replace(
                              /\b(YT|KR)\b/g,
                              (c) => teamNames[c === "YT" ? "yt" : "kr"],
                            )}
                          </span>
                        </div>
                      </div>
                      {w.request && (admin || team !== w.owner) && data && (
                        <Review
                          key={w.revision}
                          work={w}
                          roster={data.roster}
                          apply={apply}
                          busy={busy}
                        />
                      )}
                      <CanvasWorkThread work={w} team={team} admin={admin} busy={busy} apply={apply}/>
                      <small className="muted">
                        {w.by}
                        {w.updated ? " · " + timeAgo(w.updated) : ""}
                      </small>
                    </article>
                  ))}
                </div>
              </Panel>
            ),
          },
          {
            id: "msgs",
            auto: true,
            title: "캔버스 대화",
            box: { x: 7, y: 3, w: 5, h: 16 },
            node: <div style={{flex:"none",minWidth:0}}><CanvasChat team={team} admin={admin} /></div>,
          },
          {
            id: "sync",
            auto: true,
            title: "연동 기록",
            box: { x: 0, y: 19, w: 12, h: 6 },
            node: (
              <Panel title="연동 기록">
                {data?.log.length
                  ? data.log.slice(0, 10).map((l) => (
                      <div key={l.id}>
                        {timeAgo(l.at)} · {l.text}
                      </div>
                    ))
                  : "아직 기록이 없어요."}
              </Panel>
            ),
          },
        ]}
      />
    </div>
  );
}
