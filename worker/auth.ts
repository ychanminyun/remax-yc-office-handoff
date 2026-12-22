import { passwordSession, endPasswordSession, type Database } from "./team-registry";

export interface AuthEnv {
  DB?: Database;
  OFFICE_SITES_ADMIN_HASH?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ACCESS_SESSION_SECRET?: string;
}

function redirect(to: string, headers: HeadersInit = {}) {
  const h = new Headers(headers);
  h.set("Location", to);
  h.set("Cache-Control", "private, no-store");
  return new Response(null, {status:302, headers:h});
}

function reply(data: object, status = 200) {
  return Response.json(data, {status, headers:{"Cache-Control":"private, no-store"}});
}

// A platform identity is optional profile information. Only an office password
// session can grant access, including for the original site owner.
async function chatIdentity(request: Request) {
  const id = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email")?.trim();
  if (!id || !email) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("office-chatgpt:" + id));
  return { email, subject: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("") };
}

export async function handleAuthRoute(request: Request, env: AuthEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/auth/")) return null;
  if (url.pathname === "/api/auth/logout") {
    return redirect("/login?bye=1", {"Set-Cookie":await endPasswordSession(request,env)});
  }
  const member = await passwordSession(request,env);
  if (url.pathname === "/api/auth/me") {
    return reply({enabled:false, user:member ? {name:member.name, role:member.template,
      roleLabel:member.name,teamId:member.id} : null, home:member?.id === "hq" ? "/hq" : "/team"});
  }
  if (url.pathname !== "/api/auth/chatgpt-link") return reply({error:"비밀번호로 로그인하세요."},404);
  if (!member || !env.DB) return reply({error:"사무실 비밀번호로 다시 로그인하세요."},401);
  const chat = await chatIdentity(request);
  if (request.method === "GET") {
    if (!chat) return reply({linked:false});
    const linked = !!await env.DB.prepare("SELECT 1 FROM office_chatgpt_links WHERE subject=? AND key_id=?")
      .bind(chat.subject,member.keyId).first();
    return reply({linked, floor:member.id, ...(linked || url.searchParams.get("confirm")==="1" ? {email:chat.email} : {})});
  }
  if (request.method !== "POST" || request.headers.get("Origin") !== url.origin ||
      !request.headers.get("Content-Type")?.startsWith("application/json")) return reply({error:"잘못된 요청입니다."},403);
  const body = await request.json().catch(() => null);
  if (!chat || body?.floor !== member.id || body?.email !== chat.email)
    return reply({error:"계정이 변경되었습니다. 다시 확인하세요."},409);
  if (body.action === "unlink") {
    await env.DB.prepare("DELETE FROM office_chatgpt_links WHERE subject=? AND key_id=?").bind(chat.subject,member.keyId).run();
    return reply({linked:false});
  }
  if (body.action !== "link") return reply({error:"잘못된 요청입니다."},400);
  await env.DB.prepare("INSERT OR IGNORE INTO office_chatgpt_links(subject,key_id) VALUES(?,?)")
    .bind(chat.subject,member.keyId).run();
  return reply({linked:true,email:chat.email,floor:member.id});
}

const PUBLIC_PAGES = new Set(["/login"]);
const TEAM_PAGES = new Set(["/team", "/loading"]);

function looksLikeFile(pathname: string): boolean {
  return /\.[a-z0-9]+$/i.test(pathname);
}
function isInternal(pathname: string): boolean {
  return pathname.startsWith("/@") || pathname.startsWith("/_vinext/") || pathname.startsWith("/__") || pathname.startsWith("/node_modules/");
}

export async function guardRequest(request: Request, env: AuthEnv): Promise<Response | null> {
  const url = new URL(request.url);
  let path = url.pathname.replace(/\/+$/, "") || "/";
  // 화면 이동 때 쓰는 페이지 데이터(…/office.rsc, /index.rsc)도 그 페이지와 똑같이 막아요.
  const isRsc = path.endsWith(".rsc") || request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
  if (path.endsWith(".rsc")) path = path.slice(0, -4).replace(/\/index$/, "") || "/";
  if (path.startsWith("/api/auth/") || isInternal(path) || (!isRsc && !path.startsWith("/api/") && looksLikeFile(path))) return null;

  const isApi = path.startsWith("/api/") || isRsc;

  if (path === "/") return null;
  if (PUBLIC_PAGES.has(path)) return null;
  const member = await passwordSession(request,env);
  if (!member) {
    if (isApi) return Response.json({ error: "login_required" }, { status: 401 });
    return redirect(`/login?next=${encodeURIComponent(path + url.search)}`);
  }
  if (member.id === "hq") return null;

  // 팀 계정: 자기 팀 화면만. 관리자 화면 · API는 주소로 열어도 막아요.
  if (member.id.startsWith("team-") && path==="/team/cowork") return redirect("/team");
  if (path === "/team" && url.searchParams.has("as") && url.searchParams.get("as") !== member.id) return redirect("/team");
  if (!isRsc && (path === "/queue" || path === "/trash")) return redirect("/team" + path + url.search);
  if (TEAM_PAGES.has(path) || path.startsWith("/team/")) return null;
  if (isApi) return Response.json({ error: "admin_only" }, { status: 403 });
  return redirect("/team?blocked=1");
}
