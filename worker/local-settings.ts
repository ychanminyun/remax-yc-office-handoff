import type { Database } from "./team-registry";
import { readOfficeFloor } from "./office-floor-snapshot";
import { withScheduleRoom, type Room } from "../workspace/team-floor";
import { officeLayout, validRoomContext } from "../workspace/office-floor-snapshot";
import { parseAgentContext } from "../workspace/agent-context";
import { manualOf, skillsOf } from "../workspace/agent-capabilities";

const response=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const invalid=()=>response({error:"기기 설정 형식을 확인하세요."},400);
const retry=()=>response({error:"서버 변경을 확인한 뒤 다시 동기화합니다."},409);
const label=(s:unknown):s is string=>typeof s==="string" && s.length>0 && s.length<=120;
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

// One employee or department per request. A concurrent edit always wins.
export async function syncLocalSettings(db:Database,team:string,raw:Record<string,unknown>|null) {
  if(!raw || !label(raw.id)||!label(raw.name))return invalid();
  const {id,name,kind}=raw;
  const floor=await readOfficeFloor(db,team);
  if(!floor)return invalid();
  const rooms=structuredClone(withScheduleRoom(floor.rooms));
  let conflict=false, changed=false, inserted=false;
  let candidate:unknown;
  if(kind==="agent"){
    const room=rooms.find(r=>r.agents.some(a=>a.id===id));
    const agent=room?.agents.find(a=>a.id===id);
    const matches=!!agent && agent.name===name && (!raw.role || agent.role===raw.role);
    const ai=raw.ai;
    if(ai!==undefined && ai!=="claude" && ai!=="chatgpt" && ai!=="auto")return invalid();
    const fields=raw.context as Record<string,unknown>|undefined;
    if(fields!==undefined && (!fields || typeof fields!=="object" || Array.isArray(fields)))return invalid();
    const defaults={memory:"",manual:agent&&room?manualOf(agent,room):"",skills:agent?skillsOf(agent):[],plugins:[]};
    const context=parseAgentContext({...defaults,...fields});
    if(!context || (!fields && !ai))return invalid();
    const keys=(Object.keys(context) as (keyof typeof context)[]).filter(k=>fields && Object.hasOwn(fields,k));
    const role=typeof raw.role==="string"?raw.role.slice(0,500):undefined;
    const department=typeof raw.department==="string"?raw.department.slice(0,120):undefined;
    candidate={kind,id,name,role,department,ai,context:Object.fromEntries(keys.map(k=>[k,context[k]]))};
    if(!matches)conflict=true;
    else {
      if(keys.length){
        const current=await db.prepare("SELECT profile FROM office_agent_profiles WHERE team=? AND agent=?").bind(team,id).first<{profile:string}>();
        if(current){
          const saved=JSON.parse(current.profile);
          conflict=keys.some(k=>!equal(saved[k],context[k]));
        } else {
          const row=await db.prepare("INSERT OR IGNORE INTO office_agent_profiles SELECT ?,?,?,1 WHERE COALESCE((SELECT revision FROM office_floor_snapshot WHERE team=?),'')=? RETURNING version")
            .bind(team,id,JSON.stringify(context),team,floor.revision).first();
          if(!row)return retry();
          inserted=true;
        }
      }
      if(ai && agent.ai!==ai){
        if(agent.ai===undefined){agent.ai=ai;changed=true;}
        else conflict=true;
      }
    }
  }else if(kind==="department"){
    const incoming={memory:raw.memory,rules:raw.rules} as Room;
    if(!validRoomContext(incoming) || (incoming.memory===undefined && incoming.rules===undefined))return invalid();
    candidate={kind,id,name,memory:incoming.memory,rules:incoming.rules};
    const room=rooms.find(r=>r.id===id && r.name===name);
    if(!room)conflict=true;
    else for(const k of ["memory","rules"] as const){
      if(incoming[k]===undefined || equal(room[k],incoming[k]))continue;
      if(room[k]!==undefined)conflict=true;
      else {Object.assign(room,{[k]:incoming[k]});changed=true;}
    }
  }else return invalid();
  if(changed){
    const revision=crypto.randomUUID();
    const data=JSON.stringify(officeLayout(rooms));
    const success=await db.prepare("INSERT INTO office_floor_snapshot VALUES(?,?,?) ON CONFLICT(team) DO UPDATE SET rooms=excluded.rooms,revision=excluded.revision WHERE office_floor_snapshot.revision=? RETURNING revision")
      .bind(team,data,revision,floor.revision).first();
    if(!success)return retry();
  }
  let archived=false;
  if(conflict){
    const json=JSON.stringify(candidate);
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(json));
    const fingerprint=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
    const row=await db.prepare("INSERT OR IGNORE INTO office_profile_recovery(team,fingerprint,settings,created) VALUES(?,?,?,?) RETURNING fingerprint")
      .bind(team,fingerprint,json,Date.now()).first();
    archived=!!row;
  }
  return response({changed:changed||inserted,conflict,archived});
}
