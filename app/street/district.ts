import {isAgentLook,looksFor} from "../../workspace/office-art";
import type {OfficeId} from "../../workspace/team-directory";
import type {Room, FloorAgent} from "../../workspace/team-floor";

export type FloorId = OfficeId;
export type BuildingId = string;
export type DistrictPick = {building: BuildingId; floor?: FloorId};
export type PublicRoom = Pick<Room,"x"|"y"|"w"|"h"|"kind"|"floor"|"hidden"> & {agents:(Pick<FloorAgent,"color"|"status"> & {look?:number})[]};
export type DistrictFloor = {id:FloorId;name:string;displayName?:string;rooms?:PublicRoom[]};
export type DistrictBuilding = {id:string;name:string;color:string;floors:DistrictFloor[]};
export const buildingColors = {"#f7f5ee":"아이보리","#660000":"버건디","#000e35":"네이비","#0043ff":"블루","#ff1200":"레드","#000000":"블랙"};
export const buildings:DistrictBuilding[] = [{
  id:"exchange",name:"YC 직원 오피스",color:"#f7f5ee",floors:[
    {id:"hq",name:"관리자 사무실"},{id:"yt",name:"이지현 사무실"},{id:"kr",name:"이경은 사무실"}
  ]
}];
export const floorPath = (id:FloorId)=>id==="hq"?"/hq":"/team?as="+encodeURIComponent(id);
export const floorLogin = (id:FloorId, next = floorPath(id))=>"/login?floor="+id+"&next="+encodeURIComponent(next);
export const TEAM_NEW_TASK = "/team/tasks?new=1";
export const TEAM_PENDING_APPROVALS = "/team/approvals?inbox=human&status=pending";
export const isContentTeam = (id: FloorId) => id === "yt" || id === "kr";
export const FLOOR_DISPLAY_NAME_LIMIT = 40;
export function floorDisplayName(floor: DistrictFloor) {
  return floor.displayName ?? (floor.id === "yt" ? "이지현" : floor.id === "kr" ? "이경은" : floor.name);
}
export function parseFloorDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && name.length <= FLOOR_DISPLAY_NAME_LIMIT && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}
export function isFloorId(id:string|null):id is FloorId {
  return id==="hq" || id==="yt" || id==="kr" || /^team-[a-f0-9-]{36}$/.test(id??"");
}
export function publicRooms(rooms:Room[] | PublicRoom[]):PublicRoom[] {
  return rooms.map(({x,y,w,h,kind,floor,hidden,agents})=>({
    x,y,w,h,kind,floor,hidden:!!hidden,agents:agents.map(a=>({color:a.color,status:a.status,look:"id" in a ? looksFor(a.id, a.look) : isAgentLook(a.look) ? a.look : 1}))
  }));
}
export function countStaff(floors:DistrictFloor[]){
  return floors.reduce((total,f)=>total+(f.rooms??[]).reduce((n,r)=>n+r.agents.length,0),0);
}

export function loginDestination(id:FloorId,next:string|null) {
  const fallback = floorPath(id);
  if (!next || !/^\/(?!\/)/.test(next) || /[\\\u0000-\u001f]/.test(next)) return fallback;
  const url = new URL(next,"https://office.invalid");
  const path = url.pathname;
  if (path !== next.split(/[?#]/)[0] || /%2f|%5c/i.test(path)) return fallback;
  const teamPage = /^\/team(?:\/(?:tasks|queue|trash|approvals|cowork|detail|log|prompts|assets|schedule|office\/(?:staff|depts|calendar|results|ceo|lounge|connect|profile)))?$/.test(path);
  if (id === "hq") {
    if (teamPage || (path === "/" && url.searchParams.has("add"))) return next;
    if (/^\/(?:hq|teams|settings|queue|reviews|activity|access|assets|calendar|campaigns|canvas|chief|connections|live|office|prompts|trash|(?:campaigns|tasks|office)\/[^/]+|agents\/[^/]+(?:\/detail)?|office\/pages\/(?:staff|depts|calendar|results|ceo|lounge|connect|profile))$/.test(path)) return next;
  } else if (path === "/queue" || path === "/trash") {
    return "/team" + path + url.search;
  } else if (teamPage && url.searchParams.getAll("as").every(team => team === id)) {
    if (path !== "/team/cowork" || isContentTeam(id)) return next;
  }
  return fallback;
}
