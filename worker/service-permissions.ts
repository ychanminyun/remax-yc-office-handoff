import { bridgeApps, effectiveAppPermission, type Permission, type ServicePermissions } from "../workspace/service-permissions";
import type { Database } from "./team-registry";
import { validTarget } from "../workspace/office-management";

type Connection = { service:string; plugin:string; state:string; access:Permission };
const reply = (body:unknown, status=200) => Response.json(body, {status,headers:{"Cache-Control":"no-store"}});
type Plugin = {name:string; nativeId?:string};
function validPlugin(value:unknown): value is Plugin {
  if (!value || typeof value !== "object") return false;
  const plugin = value as Partial<Plugin>;
  return typeof plugin.name === "string" && plugin.name.length > 0 && plugin.name.length <= 160 &&
    (plugin.nativeId === undefined || typeof plugin.nativeId === "string" && plugin.nativeId.length <= 160);
}

export async function officeAppAccess(req:Request, db:Database, team:string) {
  if (req.method !== "POST") return reply({error:"지원하지 않는 요청이에요."},405);
  if (team === "all") return reply({error:"사무실을 선택해 주세요."},400);
  const data = await req.json().catch(() => null) as {agent?:unknown; plugins?:unknown}|null;
  if (!validTarget(data?.agent) || !Array.isArray(data?.plugins) || !data.plugins.length ||
      data.plugins.length > 50 || !data.plugins.every(validPlugin)) {
    return reply({error:"직원과 플러그인 정보를 확인해 주세요."},400);
  }
  const [office, employee, tools] = await Promise.all([
    db.prepare("SELECT permissions FROM office_teams WHERE id=?").bind(team).first<{permissions:string}>(),
    db.prepare("SELECT grants FROM office_access WHERE team=? AND agent=?").bind(team,data.agent).first<{grants:string}>(),
    db.prepare("SELECT service,plugin,state,access FROM office_tools WHERE team=? AND agent=? AND provider='codex'")
      .bind(team,data.agent).all<Connection>(),
  ]);
  if (!office) return reply({error:"이 사무실을 찾을 수 없어요."},404);
  if (!employee || !JSON.parse(employee.grants).includes("apps"))
    return reply({error:"직원별 연결 앱·플러그인 권한을 먼저 허용해 주세요."},403);
  const policy = JSON.parse(office.permissions) as ServicePermissions;
  const appAccess: Record<string,"read"|"write"> = {};
  for (const plugin of data.plugins) {
    const matches = tools.results.filter(row => row.plugin
      ? row.plugin === plugin.name || row.plugin === plugin.nativeId
      : row.service === plugin.name);
    const services = new Set(matches.map(row => row.service));
    if (services.size !== 1) return reply({error:plugin.name+"의 직원별 연결 설정을 확인해 주세요."},403);
    const name = matches[0].service;
    if (!bridgeApps.has(name)) return reply({error:name+"은 Bridge 자동 실행을 지원하지 않아요."},403);
    if (matches.some(row => row.state !== "connected" || (row.access !== "read" && row.access !== "write")))
      return reply({error:name+"의 직원별 연결 상태와 접근 범위를 확인해 주세요."},403);
    const connectionAccess = matches.every(row => row.access === "write") ? "write" : "read";
    const effective = effectiveAppPermission(policy,name,connectionAccess);
    if (effective === "none") return reply({error:name+" 사용이 이 사무실의 앱 연동 권한에서 차단되어 있어요."},403);
    appAccess[name] = appAccess[name] === "read" || effective === "read" ? "read" : "write";
  }
  return reply({appAccess});
}
