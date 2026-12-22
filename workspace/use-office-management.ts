"use client";

import {newJob,advance,type BridgeJob} from "./bridge-jobs";
import { useCallback, useEffect, useRef, useState } from "react";
import { easternDateTime, easternTimestamp } from "./attendance";
import { inDemo, officeLocal } from "../demo-view";
import { sharePreview } from "../share-preview";
import type { OfficeConnection, OfficeEvent, OfficeJob } from "./office-management";
import { jobStatuses, officeTimestamp } from "./office-management";
import { officeJobRestoreStatus, type LocalWorkRestore } from "./office-trash";
import { archiveLocalItem } from "./office-trash-client";
import { demoApprovalRequests } from "./demo-approval-requests";
import { teamApi } from "./team-directory";

import { staffDepartments, type OfficeStaff } from "./office-staff";
import { readFloorLayout, roomsFromLayout } from "./floor-layout-store";
import { newOfficeFloor, TEAM_FLOOR } from "./team-floor";
import { dateRange, defaultShortsSettings } from "./work-calendar";

const demoDeadlineKey = "yc-demo-office-deadlines";
const demoJobsKey = "yc-office-management:office-jobs";
type DemoDeadline = {id:string;title:string;dueAt:number;version:number};

export function restoreDemoCalendarWork(restore: Extract<LocalWorkRestore, { source: "office" }>) {
  const jobs = JSON.parse(officeLocal.getItem(demoJobsKey) ?? "[]") as OfficeJob[];
  const deadlines = JSON.parse(officeLocal.getItem(demoDeadlineKey) ?? "[]") as DemoDeadline[];
  const job = jobs.find(item => item.id === restore.id);
  if (!job || job.status !== "canceled" || job.version !== restore.version || !deadlines.some(item => item.id === job.id)) {
    throw Error("업무가 이미 변경됐어요. 새로고침해 주세요.");
  }
  job.status = officeJobRestoreStatus(restore.status);
  job.version++;
  job.closedAt = null;
  officeLocal.setItem(demoJobsKey,JSON.stringify(jobs));
}

import { standardPolicy } from "./execution-policy";
import {validGrants,type Access} from "./agent-access";
type Resource = "execution-policy" | "office-access" | "office-lounge" | "office-board-links" | "office-jobs" | "office-tools" | "office-calendar" | "office-roster" | "office-staff" | "approval-requests" | "office-deadlines" | "office-job-counts" | "notion-shorts" | "notion-upload-calendar";

export async function managementApi<T>(resource:Resource, query:Record<string,string>, data?:Record<string,unknown>):Promise<T> {
  if (data?.action==="bridge")query={...query,personal:"1"};
  if (!inDemo() && !sharePreview) return teamApi<T>(resource+"?"+new URLSearchParams(query),data);
  if (resource === "notion-upload-calendar") return {connected:false,lastSync:null,issue:"",entries:[]} as T;
  if(resource==="execution-policy" && !data) return {version:0,policy:standardPolicy,effective:standardPolicy} as T;
  if(resource==="office-access"){
    const key="yc-office-access:"+JSON.stringify([query.team,query.agent]);
    const prev=JSON.parse(officeLocal.getItem(key)??'{"version":0,"grants":[]}') as Access;
    if(!data)return prev as T;
    if(prev.version!==data.version||!validGrants(data.grants))throw Error("권한이 변경됐습니다. 다시 불러오세요.");
    const next={version:prev.version+1,grants:data.grants};
    officeLocal.setItem(key,JSON.stringify(next));
    return next as T;
  }
  if (resource === "office-jobs" && query.waiting === "1") return { agents: [] } as T;
  if (resource === "office-lounge") return (await import("./demo-office-lounge")).demoLounge(query, data) as T;
  if (resource === "office-board-links") return (await import("./demo-board-links")).demoBoardLinks(query.team, data) as T;
  if (resource === "approval-requests") return demoApprovalRequests(query, data) as T;
  if (resource === "office-deadlines" || resource === "office-job-counts" || resource === "notion-shorts") return demoCalendar(resource,query,data) as T;
  if(resource==="office-roster") return [] as T;
  if (resource === "office-staff") {
    const team = query.team;
    const floor = team === "hq" || team === "yt" || team === "kr" ? TEAM_FLOOR[team] : newOfficeFloor();
    return { departments: staffDepartments(roomsFromLayout(readFloorLayout(team), floor)), unassigned: [] } as T;
  }
  const key="yc-office-management:"+resource;
  const items = JSON.parse(officeLocal.getItem(key) ?? "[]") as Array<OfficeJob | OfficeConnection | OfficeEvent>;
  const scope = (entry:{team:string}) => query.team==="all" || entry.team===query.team;
  const now=Date.now();
  if (!data) {
    if (resource==="office-tools") return items.filter(scope) as T;
    if (resource==="office-calendar") {
      const range = query.from ? dateRange(query.from,query.until) : null;
      return (items as OfficeEvent[]).filter(item=>scope(item) && Boolean(item.private)===(query.private==="1")
        && (range ? item.startsAt >= range[0] && item.startsAt < range[1] : easternDateTime(item.startsAt).startsWith(query.period || "")))
        .sort((a,b)=>a.startsAt-b.startsAt).map(item => ({ ...item, editable: true })) as T;
    }
    const deadlines = JSON.parse(officeLocal.getItem(demoDeadlineKey) ?? "[]") as DemoDeadline[];
    const isActive = (status:string) => ["queued","running","team_review","awaiting_approval","needs_input"].includes(status);
    const records = (items as OfficeJob[]).filter(job => scope(job) && (!query.agent || job.agent === query.agent))
      .flatMap(job => {
        const deadline = deadlines.find(item => item.id === job.id);
        const matches = query.id ? job.id === query.id
          : query.queue === "1" ? isActive(job.status) || Boolean(deadline && job.status !== "canceled")
          : query.results === "1" ? ["completed","human_approved"].includes(job.status) && Boolean(job.result)
          : query.active === "1" ? isActive(job.status) : easternDateTime(job.assignedAt).startsWith(query.period || "");
        return matches ? [{...job,dueAt:deadline?.dueAt,title:deadline?.title}] : [];
      }).reverse();
    if (query.queue === "1") records.sort((a,b) => a.dueAt == null ? Number(b.dueAt != null)
      : b.dueAt == null ? -1 : (query.order === "latest" ? b.dueAt-a.dueAt : a.dueAt-b.dueAt));
    const offset=Number(query.offset || 0);
    const summary = query.summary === "1" ? Object.entries(records.reduce<Record<string,number>>((counts,item) => {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
      return counts;
    }, {})).map(([status,count]) => ({ status, count })) : undefined;
    return {items:records.slice(offset,offset+100),more:records.length>offset+100,summary} as T;
  }
  if(resource==="office-jobs"&&data.action==="bridge"){
    const list=(items as BridgeJob[]).filter(j=>j.bridge&&j.team===query.team);
    if(data.step==="list")return list.reverse() as T;
    const old=list.find(j=>j.id===data.id);
    if(data.step!=="create"&&!old)throw Error("업무를 찾을 수 없습니다.");
    const next=old?advance(old,data):newJob(query.team,{id:String(data.agent),name:String(data.agentName)},"데모 사용자",data.prompt);
    officeLocal.setItem(key,JSON.stringify(old?items.map(j=>j===old?next:j):[...items,next]));
    return next as T;
  }
  const row=items.find(entry=>entry.id===data.id && scope(entry));
  if (data.id && !row) throw Error("항목을 찾을 수 없어요.");
  const id=String(data.id ?? crypto.randomUUID());
  let next:object|undefined;
  if (data.action==="delete") {
    if (resource === "office-calendar" && row) {
      const event = row as OfficeEvent;
      archiveLocalItem({kind:"calendar",team:event.team,title:event.title,detail:easternDateTime(event.startsAt).replace("T"," ")});
    }
    if (resource === "office-tools" && row) {
      const connection = row as OfficeConnection;
      archiveLocalItem({kind:"settings",team:connection.team,title:connection.service,detail:connection.provider});
    }
    officeLocal.setItem(key,JSON.stringify(items.filter(entry=>entry!==row)));
    return {ok:true} as T;
  }
  if (resource==="office-jobs") {
    if (data.action==="status" || data.action==="trash") {
      const job = row as OfficeJob;
      const status = data.action === "trash" ? "canceled" : data.status;
      const allowed = data.action === "trash" ? Object.keys(jobStatuses).filter(key=>key !== "canceled") : status === "canceled" ? ["queued","running","team_review","needs_input"] : ["queued","running"];
      if (("bridge" in job && status!=="canceled") || !allowed.includes(job.status) || job.version !== data.version || data.status === "awaiting_approval") {
        throw Error("다른 화면에서 이미 바뀌었어요. 최신 목록에서 다시 열어 주세요.");
      }
      if (status === "canceled") {
        const deadlines = JSON.parse(officeLocal.getItem(demoDeadlineKey) ?? "[]") as DemoDeadline[];
        const deadline = deadlines.find(item => item.id === job.id);
        const schedule = deadline ? `${job.agentName} · 기존 마감 ${officeTimestamp.format(deadline.dueAt)} (토론토)` : "";
        archiveLocalItem({kind:"task",team:job.team,title:deadline?.title ?? job.prompt,
          detail:[schedule,"업무 취소",job.assignment].filter(Boolean).join("\n")},
          {source:"office",id:job.id,version:job.version+1,status:job.status});
      }
      next={...row,status,version:job.version+1,
        closedAt:status==="completed" || status==="canceled"?now:null};
    } else {
      const targets=data.targets as {id:string;name:string;assignment?:string}[];
      officeLocal.setItem(key,JSON.stringify([...items,...targets.map(target=>({id:crypto.randomUUID(),team:query.team,
        agent:target.id,agentName:target.name,actor:"데모 사용자",prompt:data.prompt,assignment:target.assignment||"",
        status:"queued",assignedAt:now,closedAt:null,version:1}))]));
      return {ok:true} as T;
    }
  } else if (resource==="office-tools") {
    next={...row,...data,id,team:query.team,ownerName:"데모 사용자",editable:true,updatedAt:now,version:((row as OfficeConnection | undefined)?.version??0)+1};
  } else {
    const startsAt=easternTimestamp(String(data.local ?? ""));
    if (startsAt===null) throw Error("토론토 날짜와 시각을 확인해 주세요.");
    next={id,team:query.team,title:data.title,startsAt,private:Number(Boolean(data.private)),creator:"데모 사용자"};
  }
  officeLocal.setItem(key,JSON.stringify([...items.filter(entry=>entry!==row),next]));
  return (next || {ok:true}) as T;
}

function demoCalendar(resource: string, query: Record<string,string>, input?: Record<string,unknown>) {
  const jobsKey = demoJobsKey;
  const jobs = JSON.parse(officeLocal.getItem(jobsKey) ?? "[]") as OfficeJob[];
  const scope = (team:string) => query.team === "all" || query.team === team;
  if (resource === "office-job-counts") {
    const counts = new Map<string,{agent:string;status:string;count:number}>();
    for (const job of jobs.filter(job => scope(job.team) && ["queued","running","awaiting_approval"].includes(job.status))) {
      const key = `${job.agent}:${job.status}`;
      const count = counts.get(key);
      if (count) count.count++;
      else counts.set(key,{agent:job.agent,status:job.status,count:1});
    }
    return [...counts.values()];
  }
  if (resource === "notion-shorts") {
    if (input?.action === "sync") throw Error("실제 관리자 모드에서 Notion을 연결해 주세요.");
    if (input?.action === "save") officeLocal.setItem("yc-demo-notion-shorts",JSON.stringify(input.settings));
    return {settings:JSON.parse(officeLocal.getItem("yc-demo-notion-shorts") ?? "null") ?? defaultShortsSettings,
      notionReady:false,modelReady:false,lastSync:null,issue:""};
  }
  const deadlines = JSON.parse(officeLocal.getItem(demoDeadlineKey) ?? "[]") as DemoDeadline[];
  if (!input) {
    const range = dateRange(query.from,query.until);
    return !range ? [] : jobs.flatMap(job => {
      const row = deadlines.find(item => item.id === job.id);
      return row && scope(job.team) && (query.canceled === "1" || job.status !== "canceled") && row.dueAt >= range[0] && row.dueAt < range[1]
        ? [{...job,...row,jobVersion:job.version,instructions:job.assignment,editable:job.status === "queued"}] : [];
    });
  }
  const dueAt = easternTimestamp(String(input.local ?? ""));
  if (dueAt === null) throw Error("토론토 날짜와 시각을 확인해 주세요.");
  if (input.action === "move" || input.action === "edit") {
    const row = deadlines.find(item => item.id === input.id && item.version === input.version);
    const job = jobs.find(item => item.id === input.id && scope(item.team));
    if (!row || !job || (job.status !== "queued" && (input.action === "edit" || job.status !== "running"))) throw Error("같은 업무가 이미 변경됐어요.");
    if (input.action === "edit") {
      if (job.version !== input.jobVersion || typeof input.title !== "string" || !input.title.trim()) throw Error("업무 제목 또는 최신 버전을 확인해 주세요.");
      row.title = input.title.trim();
      job.prompt = row.title;
      job.assignment = String(input.instructions ?? "").trim();
      job.version++;
      officeLocal.setItem(jobsKey,JSON.stringify(jobs));
    }
    row.dueAt = dueAt;
    row.version++;
  } else if (input.action === "create") {
    const id = crypto.randomUUID();
    deadlines.push({id,title:String(input.title),dueAt,version:1});
    jobs.push({id,team:query.team,agent:String(input.agent),agentName:String(input.agentName),actor:"데모 사용자",
      prompt:String(input.title),assignment:String(input.instructions ?? ""),status:"queued",assignedAt:Date.now(),closedAt:null,version:1});
    officeLocal.setItem(jobsKey,JSON.stringify(jobs));
  }
  officeLocal.setItem(demoDeadlineKey,JSON.stringify(deadlines));
  return {ok:true};
}

export function recordOfficeOrder(team:string,prompt:string,targets:{id:string;name:string;assignment?:string}[]) {
  return managementApi("office-jobs",{team},{prompt,targets});
}

export function useManagementData<T>(resource:Resource, query:Record<string,string>, enabled = true, pollMs = 12000,
  load: (resource: Resource, query: Record<string,string>) => Promise<T> = managementApi<T>) {
  const route=new URLSearchParams(query).toString();
  const generation=useRef(0);
  const [result,setResult]=useState<{route:string;value:T}>();
  const [error,setError]=useState("");
  const refresh=useCallback(async ()=>{
    if (!enabled) return;
    const request=++generation.current;
    try {
      const value=await load(resource,Object.fromEntries(new URLSearchParams(route)));
      if(request===generation.current) {setResult({route,value});setError("");}
    } catch (error) {
      if(request===generation.current) setError(error instanceof Error?error.message:"목록을 불러오지 못했어요.");
    }
  },[resource,route,enabled,load]);
  useEffect(()=>{
    if (!enabled) return;
    void refresh();
    const timer=window.setInterval(refresh,pollMs);
    const updated="yc-office-updated:"+resource;
    window.addEventListener("focus",refresh);
    window.addEventListener(updated,refresh);
    const listensToJobs = resource === "office-job-counts" || resource === "office-deadlines";
    if (listensToJobs) window.addEventListener("yc-office-updated:office-jobs",refresh);
    return ()=>{
      ++generation.current;
      window.clearInterval(timer);
      window.removeEventListener("focus",refresh);
      window.removeEventListener(updated,refresh);
      if (listensToJobs) window.removeEventListener("yc-office-updated:office-jobs",refresh);
    };
  },[refresh,resource,enabled,pollMs]);
  return { data:result?.route===route?result.value:undefined,error,refresh };
}
