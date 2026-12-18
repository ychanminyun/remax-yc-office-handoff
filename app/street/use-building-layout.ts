"use client";
import { officeLocal, officeStorageKey, inDemo } from "../../demo-view";

import {sharePreview} from "../../share-preview";
import {useSyncExternalStore, useEffect} from "react";
import {buildings, publicRooms, type DistrictBuilding} from "./district";
import {TEAM_FLOOR} from "../../workspace/team-floor";
import {readFloorLayout, roomsFromLayout, subscribeToFloorLayout} from "../../workspace/floor-layout-store";

const initial=buildings.map(b=>({...b,floors:b.floors.map(f=>({...f,rooms:publicRooms(TEAM_FLOOR[f.id as keyof typeof TEAM_FLOOR])}))}));
let serverRows:DistrictBuilding[]=buildings, snapshot:DistrictBuilding[]=initial;
const listeners=new Set<()=>void>();
function update(){
  const next=serverRows.map(b=>({...b,floors:b.floors.map(f=>{
    if(f.rooms)return f;
    const defaults=TEAM_FLOOR[f.id as keyof typeof TEAM_FLOOR]??[];
    return {...f,rooms:publicRooms(roomsFromLayout(readFloorLayout(f.id),defaults))};
  })}));
  if(JSON.stringify(next)===JSON.stringify(snapshot))return;
  snapshot=next;listeners.forEach(fn=>fn());
}
let pending:Promise<void>|null=null;
export function refreshDistrict(){
  if(sharePreview || inDemo()) return pending ??= import("../../workspace/share-demo-directory").then(({demoBuildings})=>{
    serverRows=demoBuildings();update();
  }).finally(()=>{pending=null;});
  return pending??=fetch("/api/teams/district",{cache:"no-store"}).then(async r=>{
    if(!r.ok)throw Error("건물 안내를 불러올 수 없어요.");
    serverRows=await r.json();update();
  }).finally(()=>{pending=null;});
}
export function districtChanged(){
  officeLocal.setItem("yc-district-change",crypto.randomUUID());
  void refreshDistrict().catch(()=>{});
}
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn);};}
export function useDistrict(){
  const rows=useSyncExternalStore(subscribe,()=>snapshot,()=>initial);
  useEffect(()=>{
    const reload=()=>{void refreshDistrict().catch(()=>{});};
    const stored=(e:StorageEvent)=>{if(e.key===officeStorageKey("yc-district-change"))reload();};
    update();reload();
    const stop=subscribeToFloorLayout(update), timer=setInterval(()=>{if(!document.hidden)reload();},3000);
    window.addEventListener("focus",reload);window.addEventListener("storage",stored);
    return ()=>{stop();clearInterval(timer);window.removeEventListener("focus",reload);window.removeEventListener("storage",stored);};
  },[]);
  return rows;
}
