"use client";

import Link from "next/link";
import { Suspense, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { recommendAgent, useOrg, type OrgTaskBrief } from "../../../workspace/org";
import { Crumbs, StatusChip } from "../../../workspace/org-ui";
import { PageHead, Panel, StatusBadge } from "../../../workspace/ui";
import { useAuthMe } from "../../login/auth-client";
import { archiveLocalItem, trashChanged } from "../../../workspace/office-trash-client";
import { cancelScheduledTask, CHANNEL_META, taskDisplayTitle, visibleTasks } from "../../../workspace/domain";
import { jobStatuses, officeTimestamp, type OfficeJob } from "../../../workspace/office-management";
import { useOffice } from "../../../workspace/store";
import { officeTabLabel, type OfficeId } from "../../../workspace/team-directory";
import { managementApi, useManagementData } from "../../../workspace/use-office-management";
import { queuedDeadline } from "../../../workspace/work-calendar";

type Draft = OrgTaskBrief & { title: string; due: string };
const EMPTY: Draft = { title: "", goal: "", due: "", source: "", output: "", save: "" };

type QueueOrder = "soon" | "latest";
type JobPage = { items: OfficeJob[]; more: boolean };
type QueueRow = { id: string; title: string; assigned: string; status: ReactNode; dueAt: number | null; note: string; held?: boolean; trash: () => void | Promise<void> };

function ExecutionList({ org, name, team }: { org: ReturnType<typeof useOrg>["state"]; name: (id: string) => string; team: string }) {
  const router = useRouter();
  const { state, me, act, ready } = useOffice();
  const { deleteTask } = useOrg();
  const [moving,setMoving] = useState(false);
  const [notice,setNotice] = useState("");
  const admin = team === "all";
  const [order,setOrder] = useState<QueueOrder>("soon");
  const [pages,setPages] = useState<JobPage[]>([]);
  const [loadingMore,setLoadingMore] = useState(false);
  const [moreError,setMoreError] = useState("");
  const query = {team,queue:"1",order};
  const {data,error,refresh} = useManagementData<JobPage>("office-jobs",query);
  const jobs = new Map([...(data?.items ?? []),...pages.flatMap(page=>page.items)].map(item=>[item.id,item]));
  const rows: QueueRow[] = [
    ...(admin ? org.tasks : []).map(task=>({id:task.id,title:task.title,assigned:name(task.agentId),status:<StatusChip status={task.status}/>,
      dueAt:queuedDeadline(task),note:task.reason ?? task.next,held:task.held,trash:()=>deleteTask(task.id)})),
    ...(admin ? visibleTasks(state,me.id) : []).filter(task=>task.status !== "CANCELED" && task.status !== "PUBLISHED").map(task=>{
      const dueAt = Date.parse(task.dueAt);
      return {id:task.id,title:taskDisplayTitle(state,task),assigned:state.members.find(member=>member.id===task.assigneeId)?.name ?? "미배정",
        status:<StatusBadge status={task.status}/>,dueAt:Number.isFinite(dueAt) ? dueAt : null,note:CHANNEL_META[task.channel].label,
        trash: () => {
          if (!ready) throw Error("캠페인 업무를 불러오는 중이에요.");
          const result = act((current, actor, at) => cancelScheduledTask(current, actor, task.id, task.lockVersion, at, true));
          if (!result.ok) throw Error(result.message);
          archiveLocalItem({kind:"task",team:"hq",title:taskDisplayTitle(state,task),detail:CHANNEL_META[task.channel].label},
            {source:"campaign",id:task.id,version:task.lockVersion + 1,status:task.status});
        }};
    }),
    ...Array.from(jobs.values(),job=>({id:job.id,title:job.title || job.prompt,assigned:job.agentName,
      status:<span className={`badge tone-${job.status === "running" ? "work" : job.status === "awaiting_approval" ? "warn" : "neutral"}`}>{jobStatuses[job.status]}</span>,
      dueAt:job.dueAt ?? null,note:officeTabLabel(job.team as OfficeId),trash:async()=>{
        await managementApi("office-jobs",{team:job.team},{action:"trash",id:job.id,version:job.version});
      }})),
  ];
  rows.sort((a,b)=>Number(a.dueAt === null)-Number(b.dueAt === null)
    || (order === "latest" ? (b.dueAt ?? 0)-(a.dueAt ?? 0) : (a.dueAt ?? 0)-(b.dueAt ?? 0))
    || a.title.localeCompare(b.title,"ko") || a.id.localeCompare(b.id));

  async function trash(item: QueueRow) {
    setMoving(true);
    setNotice("");
    setMoreError("");
    try {
      await item.trash();
      setPages([]);
      await refresh();
      window.dispatchEvent(new Event("yc-office-updated:office-jobs"));
      window.dispatchEvent(new Event(trashChanged));
      setNotice("업무를 휴지통으로 옮겼어요.");
    } catch (cause) {
      setMoreError(cause instanceof Error ? cause.message : "업무를 휴지통으로 옮기지 못했어요.");
      await refresh();
    } finally {
      setMoving(false);
    }
  }

  async function more() {
    setLoadingMore(true);
    setMoreError("");
    try {
      const next = await managementApi<JobPage>("office-jobs",{...query,offset:String(100*(pages.length+1))});
      setPages(previous=>[...previous,next]);
    } catch (cause) {
      setMoreError(cause instanceof Error ? cause.message : "업무를 더 불러오지 못했어요.");
    } finally { setLoadingMore(false); }
  }
  return <Panel title="실행 대기열" action={<div className="row">
    <label>정렬 <select aria-label="업무 정렬" value={order} disabled={loadingMore || moving} onChange={event=>{
      setOrder(event.target.value as QueueOrder);setPages([]);setMoreError("");
    }}>
      <option value="soon">마감 빠른 순</option><option value="latest">마감 늦은 순</option>
    </select></label>
    {admin && <Link href="/campaigns" className="btn-s sm">캠페인 흐름</Link>}
  </div>}>
    {(error || moreError) && <p role="alert">{error || moreError}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="tbl-wrap">
      <table className="org-table queue-table">
        <colgroup>
          <col style={{width:"32%"}}/><col style={{width:"15%"}}/><col style={{width:"13%"}}/>
          <col style={{width:"18%"}}/><col style={{width:"17%"}}/><col style={{width:"5%"}}/>
        </colgroup>
        <thead><tr>
          <th>업무</th><th>담당</th><th>상태</th>
          <th aria-sort={order === "soon" ? "ascending" : "descending"}>마감 일시 (토론토)</th><th>다음 실행 · 대기 이유</th><th scope="col">휴지통</th>
        </tr></thead>
        <tbody>{rows.map(item=>{
          const href = admin ? `/tasks/${encodeURIComponent(item.id)}` : "/team/tasks";
          return <tr key={item.id} className="queue-task-row" style={item.held ? {opacity:0.55} : undefined}
            onClick={event=>{
              if (!(event.target instanceof Element) || event.target.closest("a,button") || window.getSelection()?.toString()) return;
              router.push(href);
            }}>
            <td><Link href={href}>{item.title}</Link>{item.held && <span className="muted"> · 보류 중</span>}</td>
            <td>{item.assigned}</td><td>{item.status}</td>
            <td className="muted">{item.dueAt === null ? "—" : <time dateTime={new Date(item.dueAt).toISOString()}>{officeTimestamp.format(item.dueAt)}</time>}</td>
            <td className="muted">{item.note}</td>
            <td><button type="button" className="btn-s sm" disabled={loadingMore || moving}
              aria-label={item.title + " 휴지통으로 이동"} title="휴지통으로 이동" onClick={() => void trash(item)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v6m4-6v6"/>
              </svg>
            </button></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {(pages.at(-1)?.more ?? data?.more) && <button type="button" className="btn-s" disabled={loadingMore || moving} onClick={() => void more()}>
      {loadingMore ? "불러오는 중…" : "업무 더 보기"}
    </button>}
  </Panel>;
}

function Queue() {
  const params = useSearchParams();
  const router = useRouter();
  const { state: org, addTask } = useOrg();
  const open = params.get("new") === "1";
  const preset = params.get("agent") ?? "";
  const [d, setD] = useState<Draft>(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const [rec, setRec] = useState<{ agentId: string; draft: Draft } | null>(null);
  const [pick, setPick] = useState("");
  const name = (id: string) => org.agents.find((a) => a.id === id)?.name ?? id;

  const close = () => {
    setD(EMPTY);
    setRec(null);
    setErr(null);
    router.replace("/queue");
  };

  const blockedReason = (agentId: string) => {
    if (agentId === "video" && !org.perms.find((p) => p.agentId === "video" && p.service === "drive" && p.scope.includes("편집 초안"))?.write)
      return "Drive '편집 초안' 쓰기가 꺼져 있어 저장 단계에서 막혀요.";
    return null;
  };

  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: "업무 · 실행 대기열", href: open ? "/queue" : undefined }, ...(open ? [{ label: "새 업무 요청" }] : [])]} />
      <PageHead title="업무 · 실행 대기열">
        {!open && (
          <Link href="/queue?new=1" className="btn-s primary">
            + 새 업무 요청
          </Link>
        )}
      </PageHead>

      {open && !rec && (
        <Panel title="새 업무 요청">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              if (!d.title.trim()) return setErr("제목을 입력하세요.");
              const agentId = preset || recommendAgent(`${d.title} ${d.goal}`);
              setRec({ agentId, draft: d });
              setPick(agentId);
            }}
          >
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span>제목 *</span>
              <input value={d.title} onChange={(e) => { setD({ ...d, title: e.target.value }); setErr(null); }} placeholder="분양 프로젝트 쇼츠용 B-roll 정리" aria-invalid={!!err} />
            </label>
            {err && <p className="err-text" role="alert" style={{ gridColumn: "1 / -1", margin: 0 }}>{err}</p>}
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span>목표</span>
              <input value={d.goal} onChange={(e) => setD({ ...d, goal: e.target.value })} placeholder="촬영본에서 쓸 B-roll 컷을 장면별로 정리" />
            </label>
            <label className="field">
              <span>마감</span>
              <input type="date" value={d.due} onChange={(e) => setD({ ...d, due: e.target.value })} />
            </label>
            <label className="field">
              <span>원본 링크</span>
              <input value={d.source} onChange={(e) => setD({ ...d, source: e.target.value })} placeholder="Notion · 영상 브리프" />
            </label>
            <label className="field">
              <span>결과물 형식</span>
              <input value={d.output} onChange={(e) => setD({ ...d, output: e.target.value })} placeholder="B-roll 목록 + 구성안 문서" />
            </label>
            <label className="field">
              <span>저장 위치</span>
              <input value={d.save} onChange={(e) => setD({ ...d, save: e.target.value })} placeholder="Drive › 편집 초안" />
            </label>
            <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" className="btn-s ghost" onClick={close}>취소</button>
              <button type="submit" className="btn-s primary">요청 제출</button>
            </div>
          </form>
        </Panel>
      )}

      {rec && (
        <Panel title="AI 총괄 실장 추천">
          <div className="stack">
            <p style={{ margin: 0 }}>
              <b>{name(pick)}</b>에게 배정하는 걸 추천해요.
            </p>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              이유: 요청 내용이 {org.agents.find((a) => a.id === rec.agentId)?.role} 업무와 맞아요.
            </p>
            {blockedReason(pick) && <p className="err-text" style={{ margin: 0 }}>주의: {blockedReason(pick)}</p>}
            <label className="field" style={{ maxWidth: 320 }}>
              <span>담당</span>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                {org.agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                className="btn-s primary"
                onClick={() => {
                  const { title, due, goal, source, output, save } = rec.draft;
                  addTask({
                    title: title.trim(), agentId: pick, due,
                    brief: { goal: goal.trim(), source: source.trim(), output: output.trim(), save: save.trim() },
                  });
                  close();
                }}
              >
                이대로 배정
              </button>
              {blockedReason(pick) && <Link href="/connections?tab=perms" className="btn-s">권한 먼저 설정</Link>}
              <button className="btn-s ghost" onClick={() => setRec(null)}>요청 고치기</button>
            </div>
          </div>
        </Panel>
      )}

      <ExecutionList org={org} name={name} team="all"/>
      <p className="note">
        캠페인 단위 작업(인스타그램 · 유튜브 롱폼 · 쇼츠)은 <Link href="/campaigns">캠페인</Link>과 <Link href="/office">역할별 작업함</Link>에서 이어서 관리해요.
      </p>
    </div>
  );
}

function TeamQueue() {
  const session = useAuthMe();
  const { state } = useOrg();
  const team = session?.user?.teamId;
  if (!team) return <p className="page" role="status">실행 대기열을 여는 중…</p>;
  return <div className="page">
    <PageHead title="업무 · 실행 대기열"><Link href="/team/tasks?new=1" className="btn-s primary">+ 새 업무 요청</Link></PageHead>
    <ExecutionList org={state} name={id=>id} team={team}/>
  </div>;
}

export default function QueuePage({ teamView = false }: { teamView?: boolean }) {
  return (
    <Suspense fallback={null}>
      {teamView ? <TeamQueue/> : <Queue/>}
    </Suspense>
  );
}
