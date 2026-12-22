import { floorRecord, readFloorLayout } from "./floor-layout-store";
import { teamApi } from "./team-directory";
import { inDemo } from "../demo-view";
import { sharePreview } from "../share-preview";
import type { Room } from "./team-floor";

export function localCandidates(rooms: Room[], live:Set<string>) {
  const list:object[]=[];
  for(const room of rooms){
    if(room.memory?.length || room.rules?.trim())list.push({kind:"department",id:room.id,name:room.name,memory:room.memory,rules:room.rules});
    for(const a of room.agents){
      if(live.has(a.id) && !a.ai && !a.memory && !a.manual && !a.skills?.length && !a.plugins?.length)continue;
      const context={memory:a.memory,manual:a.manual,skills:a.skills,plugins:a.plugins};
      list.push({kind:"agent",id:a.id,name:a.name,role:a.role,department:room.name,ai:a.ai,context});
    }
  }
  return list;
}

const work=new Map<string,Promise<number>>();
const pendingNotices=new Set<string>();

export function takeLocalSyncNotice(teams: string[]): boolean {
  let hasNotice=false;
  for(const team of teams){
    if(pendingNotices.delete(team))hasNotice=true;
  }
  return hasNotice;
}
export function syncLocal(team:string):Promise<number>{
  if(sharePreview || inDemo() || typeof window==="undefined")return Promise.resolve(0);
  const pending=work.get(team);
  if(pending)return pending;
  const job=upload(team).catch(error=>{work.delete(team);throw error;});
  work.set(team,job);
  return job;
}

async function upload(team:string){
  const raw=readFloorLayout(team);
  if(!raw)return 0;
  const rooms=floorRecord(raw).rooms;
  if(!rooms)return 0;
  const floor=await teamApi<{rooms:Room[]}>("layout?"+new URLSearchParams({team}));
  const live=new Set(floor.rooms.flatMap(room=>room.agents.map(a=>a.id)));
  live.add("office-schedule-agent");
  const list=localCandidates(rooms,live);
  if(!list.length)return 0;
  let conflicts=0;
  for(const item of list){
    const result=await teamApi<{archived:boolean}>("local-settings?"+new URLSearchParams({team}),item);
    if(result.archived){
      pendingNotices.add(team);
      conflicts++;
    }
  }
  return conflicts;
}
