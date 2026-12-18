import { demoLocalTrash, filterDemoTrash, purgeDemoTrash } from "./office-trash-client";
import type { TrashItem } from "./office-trash";
import { demoRole, officeLocal } from "../demo-view";
import { sharePreview } from "../share-preview";
import { parsePromptDraft, promptExpiry, promptSummary, type PromptDocument } from "./prompt-documents";
import { buildings, buildingColors, isContentTeam, isFloorId, parseFloorDisplayName, type DistrictBuilding } from "../app/street/district";
import { newOfficeFloor, TEAM_FLOOR } from "./team-floor";
import { isConnectionService, type ConnectionRequest } from "./connection-requests";
import type { DirectoryTeam } from "./team-directory";

const storageKey = "yc-share-directory-v1";
const samples: DirectoryTeam[] = [
  {id:"yt", name:"이지현 사무실", template:"yt", config:{}, permissions:{}},
  {id:"kr", name:"이경은 사무실", template:"kr", config:{}, permissions:{}},
];
type DemoPrompt = PromptDocument & { team?: string; department?: string; departmentName?: string };
type DemoDirectory = { buildings: DistrictBuilding[]; teams: DirectoryTeam[]; connectionRequests?: ConnectionRequest[]; prompts?: DemoPrompt[] };
function readDemo(): DemoDirectory {
  const saved = officeLocal.getItem(storageKey);
  return saved ? JSON.parse(saved) : {buildings:structuredClone(buildings), teams:structuredClone(samples)};
}

export function demoBuildings() { return readDemo().buildings; }

export function demoTeamRequest(route: string, input: unknown): unknown {
  const demo = readDemo();
  if (route === "directory") return demo.teams;
  const data = (input ?? {}) as Record<string, unknown>;
  const [resource, query] = route.split("?", 2);
  if (resource === "office-display-name") {
    const role = demoRole(document.cookie);
    const id = data.id;
    const name = parseFloorDisplayName(data.name);
    if (typeof id !== "string" || !isFloorId(id) || !isContentTeam(id) || !name) throw Error("사무실 이름은 1~40자로 입력해 주세요.");
    if (role !== "admin" && role !== id) throw Error("이 사무실 이름을 수정할 권한이 없어요.");
    const team = demo.teams.find(item => item.id === id);
    if (!team) throw Error("사무실을 찾을 수 없어요.");
    team.config.officeDisplayName = name;
    officeLocal.setItem(storageKey, JSON.stringify(demo));
    return {id,name};
  }
  if (resource === "floor-display-name") {
    if (!sharePreview && demoRole(document.cookie) !== "admin") throw Error("관리자 로그인이 필요해요.");
    const name = parseFloorDisplayName(data.name);
    if (!name) throw Error("층 표시 이름은 1~40자로 입력하세요.");
    const floor = demo.buildings.flatMap(building => building.floors).find(floor => floor.id === data.id);
    if (!floor) throw Error("층을 찾을 수 없어요.");
    floor.displayName = name;
    officeLocal.setItem(storageKey, JSON.stringify(demo));
    return { id: floor.id, displayName: name };
  }
  if (resource === "trash") {
    const local = demoLocalTrash();
    const now = Date.now();
    const prompts: TrashItem[] = (demo.prompts ?? []).flatMap(doc => {
      if (!doc.trashedAt) return [];
      const purgeAt = doc.purgeAt ?? promptExpiry(doc.trashedAt);
      return purgeAt > now ? [{ kind: "prompt", id: "prompt:" + doc.id, title: doc.title, team: doc.team ?? "",
        detail: doc.body, deletedAt: doc.trashedAt, purgeAt }] : [];
    });
    if (data.action === "purge" && typeof data.id === "string") {
      const id = data.id;
      if (id.startsWith("prompt:")) {
        demo.prompts = (demo.prompts ?? []).filter(doc => !doc.trashedAt || doc.id !== id.slice(7));
        officeLocal.setItem(storageKey, JSON.stringify(demo));
      } else purgeDemoTrash(id);
      return { ok: true };
    }
    return filterDemoTrash([...local, ...prompts], new URLSearchParams(query));
  }
  if (resource === "prompts") {
    const params = new URLSearchParams(query);
    const team = params.get("team") ?? "";
    const department = params.get("department") ?? "";
    const trash = params.get("trash") === "1";
    if (input===undefined && params.get("offices")==="1") return demo.teams.map(({id,name})=>({id,name}));
    const raw=demo.prompts??[];
    const now=Date.now();
    const prompts=raw.filter(doc=>!doc.trashedAt || (doc.purgeAt??promptExpiry(doc.trashedAt))>now);
    if(prompts.length!==raw.length) {
      demo.prompts=prompts;
      officeLocal.setItem(storageKey,JSON.stringify(demo));
    }
    if(input===undefined && params.get("all")==="1"){
      const admin=demoRole(window.document.cookie)==="admin" || (sharePreview && params.get("previewAdmin")==="1");
      return prompts.filter(doc=>Boolean(doc.trashedAt)===trash && (admin||(!trash&&doc.team!=="hq")))
        .map(doc=>({...promptSummary(doc),team:doc.team??"",department:doc.department??""})).sort((a,b)=>b.updatedAt-a.updatedAt);
    }
    const scoped = prompts.filter(doc => (doc.team ?? "") === team && (doc.department ?? "") === department);
    if (input === undefined) {
      if (params.get("departments") === "1") {
        return Array.from(new Map(prompts.filter(doc => doc.team === team && doc.department)
          .map(doc => [doc.department!, {id:doc.department!,name:doc.departmentName || doc.department!}])).values());
      }
      const documents = scoped.filter(doc => Boolean(doc.trashedAt) === trash);
      const id = params.get("document");
      if (!id) return documents.map(promptSummary).sort((a,b) => b.updatedAt - a.updatedAt);
      const document = documents.find(doc => doc.id === id);
      if (!document) throw Error("문서를 찾을 수 없어요.");
      return document;
    }
    const existing = scoped.find(doc => doc.id === data.id);
    if (data.id && (!existing || existing.version !== data.version)) {
      throw Error("문서가 바뀌었어요. 목록을 새로고침한 뒤 다시 시도해 주세요.");
    }
    if(data.action==="purge") {
      if(!existing?.trashedAt) throw Error("휴지통 안의 문서만 삭제할 수 있어요.");
      demo.prompts=prompts.filter(doc=>doc!==existing);
      officeLocal.setItem(storageKey,JSON.stringify(demo));
      return {ok:true};
    }
    let document: DemoPrompt;
    if (data.action === "trash" || data.action === "restore") {
      if (!existing || Boolean(existing.trashedAt) !== (data.action === "restore")) throw Error("문서를 이동할 수 없어요.");
      document = { ...existing, version: existing.version + 1, updatedAt: now, trashedAt: data.action === "trash" ? now : null,purgeAt:data.action==="trash"?promptExpiry(now):null };
    } else {
      const draft = parsePromptDraft(data);
      if (!draft || trash || existing?.trashedAt) throw Error("제목과 파일 형식, 문서 크기를 확인해 주세요.");
      const editor = data.editor === "YT" || data.editor === "KR" ? data.editor : "관리자";
      document = {...draft,id:existing?.id ?? crypto.randomUUID(),version:(existing?.version ?? 0)+1,updatedAt:now,editor,
        team:typeof data.targetTeam==="string"?data.targetTeam:team,department:typeof data.targetDepartment==="string"?data.targetDepartment:department,departmentName:typeof data.departmentName === "string" ? data.departmentName : existing?.departmentName};
    }
    demo.prompts = [document, ...prompts.filter(doc => doc.id !== document.id)];
    officeLocal.setItem(storageKey, JSON.stringify(demo));
    return document;
  }
  if (route === "connection-requests") {
    const requests = demo.connectionRequests ?? [];
    if (input === undefined) return requests;
    const team = demo.teams.find(entry => entry.id === data.team);
    const service = data.service;
    if (!team || !isConnectionService(service)) throw Error("요청할 팀과 서비스를 확인하세요.");
    const request = requests.find(entry => entry.team === team.id && entry.service === service);
    if (data.action === "request") {
      if (!request || request.status === "rejected") {
        const next: ConnectionRequest = {team:team.id,teamName:team.name,service,status:"pending",requestedAt:Date.now()};
        demo.connectionRequests = [next, ...requests.filter(entry => entry !== request)];
      }
    } else if (data.action === "review" && (data.status === "approved" || data.status === "rejected")) {
      if (request?.status !== "pending") throw Error("이미 처리됐거나 요청을 찾을 수 없어요.");
      request.status = data.status;
    } else {
      throw Error("처리할 요청을 확인하세요.");
    }
    officeLocal.setItem(storageKey, JSON.stringify(demo));
    return {ok:true};
  }
  const name = String(data.name ?? "").trim();
  const color = String(data.color ?? "");
  let id: string;
  if (route === "building" || route === "color") {
    if (!Object.hasOwn(buildingColors, color)) throw Error("건물 색을 선택하세요.");
    const building = demo.buildings.find(entry => entry.id === data.id);
    if (route === "color") {
      if (!building) throw Error("건물을 찾을 수 없어요.");
      building.color = color;
      id = building.id;
    } else {
      if (!name || name.length > 40) throw Error("건물 이름은 1~40자로 입력하세요.");
      if (demo.buildings.some(entry => entry.name === name)) throw Error("이미 사용 중인 건물 이름이에요.");
      id = "building-" + crypto.randomUUID();
      demo.buildings.push({id, name, color, floors:[]});
    }
  } else if (route === "create") {
    if (!name || name.length > 40) throw Error("팀 이름은 1~40자로 입력하세요.");
    if (demo.teams.some(team => team.name === name)) throw Error("이미 사용 중인 팀 이름이에요.");
    const building = demo.buildings.find(entry => entry.id === (data.building ?? "exchange"));
    if (!building) throw Error("건물을 찾을 수 없어요.");
    const source = demo.teams.find(team => team.id === data.id);
    if (data.id && !source) throw Error("복사할 팀을 찾을 수 없어요.");
    const template = source?.template ?? "yt";
    const config = source
      ? {floor:TEAM_FLOOR[template], ...source.config, ...(data.config as Record<string, unknown>)}
      : {floor:newOfficeFloor()};
    const teamId = `team-${crypto.randomUUID()}` as const;
    id = teamId;
    demo.teams.push({id:teamId, name, template, config, permissions:{}});
    building.floors.push({id:teamId, name});
  } else {
    throw Error("공유 데모에서는 이 설정을 변경할 수 없어요.");
  }
  officeLocal.setItem(storageKey, JSON.stringify(demo));
  return {id};
}
