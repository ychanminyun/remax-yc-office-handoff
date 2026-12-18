"use client";
import { officeLocal, inDemo } from "../demo-view";

import { floorRecord } from "./floor-layout-store";

import { sharePreview } from "../share-preview";
import { useEffect,useSyncExternalStore } from "react";

export type CustomTeamId = `team-${string}`;
export type OfficeId = "hq"|"yt"|"kr"|CustomTeamId;
export const HQ_YOUTUBE_DEPARTMENT = "/hq?officeTeam=hq&room=yt";
export const BUILT_INS = {
  hq:{label:"관리자 사무실",short:"HQ",agentId:""},
  yt:{label:"이지현 사무실",short:"YT",agentId:"video"},
  kr:{label:"이경은 사무실",short:"KR",agentId:"design"},
};
export const SERVICES = {claude:"Claude",chatgpt:"ChatGPT (Codex)",notion:"Notion",gmail:"Gmail",drive:"Google Drive",dropbox:"Dropbox"};
export type Permission = "none"|"read"|"write";
export type DirectoryTeam = {id:Exclude<OfficeId,"hq">;name:string;template:"yt"|"kr";config:Record<string,unknown>;permissions:Partial<Record<keyof typeof SERVICES,Permission>>};
const empty:DirectoryTeam[]=[];
let teams=empty;
const subscribers=new Set<()=>void>();
const sub=(fn:()=>void)=>{subscribers.add(fn);return ()=>{subscribers.delete(fn);};};
export const teamRecord=(id:string)=>teams.find(t=>t.id===id);
let liveNames=new Map<string,string>();
export function syncOfficeNames(rows:{id:string;name:string}[]){
  if(rows.length===liveNames.size && rows.every(row=>liveNames.get(row.id)===row.name))return;
  liveNames=new Map(rows.map(row=>[row.id,row.name]));
  teams=[...teams];
  subscribers.forEach(fn=>fn());
  if(subscribers.size)void refreshDirectory().catch(()=>{});
}
export function officeInfo(id:OfficeId) {
  if(id==="hq" || id==="yt" || id==="kr")return {...BUILT_INS[id],label:teamRecord(id)?.name??liveNames.get(id)??BUILT_INS[id].label};
  const record=teamRecord(id);
  return {label:record?.name??liveNames.get(id)??"사무실",short:record?.name??"팀",agentId:id};
}
export const contentOfficeNames = {
  get yt(){return officeInfo("yt").label;},
  get kr(){return officeInfo("kr").label;},
};
export function officeTabLabel(id:OfficeId) {
  return officeInfo(id).label;
}
export function useOfficeDisplayName(id: OfficeId) {
  const directory = useDirectory();
  const saved = directory.find(team => team.id === id)?.config.officeDisplayName;
  if (typeof saved === "string" && saved) return saved;
  return officeInfo(id).label;
}
export function officeId(id:string|null, fallback:OfficeId="hq"):OfficeId {
  return id==="yt"||id==="kr"||id==="hq"?id:teamRecord(id??"")?.id??fallback;
}
export const snapshotKeys=(id:string)=>({floor:"yc-floor-v1:"+id,ceo:"yc-ceo-v1:"+id,board:"yc-blocks-v1:"+id+":board-v2"});
export function copyConfiguration(id:string){
  const config:Record<string,unknown>={...teamRecord(id)?.config};
  for(const [name,key] of Object.entries(snapshotKeys(id))){
    const raw=officeLocal.getItem(key);
    if (!raw) continue;
    const value = name === "floor" ? floorRecord(raw).rooms : JSON.parse(raw);
    if (value !== null) config[name] = value;
  }
  return config;
}
export async function teamApi<T>(route:string,data?:unknown):Promise<T>{
  if(sharePreview || inDemo()) return (await import("./share-demo-directory")).demoTeamRequest(route,data) as T;
  const r=await fetch("/api/teams/"+route,{cache:"no-store",...(data===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)})});
  const v=await r.json();if(!r.ok)throw Error(v.error??"팀 정보를 불러올 수 없어요.");return v;
}
let loading:Promise<void>|null=null;
export function refreshDirectory(){
  if(!loading)loading=teamApi<DirectoryTeam[]>("directory").then(rows=>{
    for(const row of rows){
      if(!row.id.startsWith("team-") || officeLocal.getItem("yc-copy-applied:"+row.id))continue;
      for(const [name,key] of Object.entries(snapshotKeys(row.id))){
        if(row.config[name]!==undefined && officeLocal.getItem(key)===null)officeLocal.setItem(key,JSON.stringify(row.config[name]));
      }
      officeLocal.setItem("yc-copy-applied:"+row.id,"1");
    }
    teams=rows;subscribers.forEach(fn=>fn());
  }).finally(()=>{loading=null;});
  return loading;
}
export function useDirectory(){
  const rows=useSyncExternalStore(sub,()=>teams,()=>empty);
  useEffect(()=>{void refreshDirectory().catch(()=>{});},[]);
  return rows;
}
