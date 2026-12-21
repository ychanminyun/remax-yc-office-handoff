import {distribution} from "./bridge-distribution";
import type {D1Database,R2Bucket} from "@cloudflare/workers-types";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { integrationStatus, publishReport, type DayReport, type PublishEnv } from "./report";
import { ready, teamRegistry, sessionToken, endPasswordSession } from "./team-registry";
import {purgeSharedAssets} from "./shared-assets";
import { purgeExpiredTrash } from "./office-trash";
import { runOfficeAgents } from "./office-agent-runs";
import { runNotionShorts, type NotionShortsEnv } from "./notion-shorts";
import { syncNotionUploads, type NotionUploadEnv } from "./notion-upload-calendar";
import { sharePreview } from "../share-preview";
import { demoCookie, demoRole } from "../demo-view";
import { buildings } from "../app/street/district";
import { characterArtResponse } from "./office-character-art";
import { CHARACTER_ART_PATH } from "../workspace/office-character";
import { guardRequest, handleAuthRoute, type AuthEnv } from "./auth";

interface Env extends PublishEnv, AuthEnv, NotionShortsEnv, NotionUploadEnv {
  BRIDGE_PUBLIC_REPO?: string;
  ASSETS: {fetch(request:Request):Promise<Response>};
  DB: D1Database;
  BUCKET?: R2Bucket;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

let nextAssetCleanup=0;
async function cleanSharedAssets(env:Env) {
  const now=Date.now();
  if(now<nextAssetCleanup)return;
  nextAssetCleanup=now+300000;
  try {await purgeSharedAssets(env.DB,env.BUCKET,now);}
  catch {nextAssetCleanup=0; console.error("Shared asset cleanup failed.");}
}

const worker = {
  async scheduled(_controller: unknown, env: Env) {
    await ready(env.DB,env);
    await Promise.all([purgeExpiredTrash(env.DB),purgeSharedAssets(env.DB,env.BUCKET),syncNotionUploads(env.DB,env)]);
    await runNotionShorts(env.DB,env);
    await runOfficeAgents(env.DB,env);
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const download = await distribution(request,env.BRIDGE_PUBLIC_REPO);
    if(download)return download;
    if (url.pathname.startsWith(CHARACTER_ART_PATH)) return characterArtResponse(url.pathname, request.method);

    // Only an intentional document visit starts a new sign-in. Never log out on a prefetch.
    if (url.pathname === "/login" && request.method === "GET" && sessionToken(request) &&
        request.headers.get("Sec-Fetch-Dest") === "document" &&
        !/prefetch/i.test(request.headers.get("Sec-Purpose") ?? request.headers.get("Purpose") ?? "")) {
      return new Response(null,{status:303,headers:{"Location":url.pathname+url.search,
        "Cache-Control":"private, no-store","Set-Cookie":await endPasswordSession(request,env)}});
    }
    const demo = demoRole(request.headers.get("Cookie"));
    if (url.pathname === "/demo/start" || url.pathname === "/demo/end" ||
        (demo && !url.pathname.startsWith("/api/") && request.headers.get("Sec-Fetch-Dest")==="document")) {
      return new Response(null,{status:303,headers:{"Location":"/login","Cache-Control":"no-store",
        "Set-Cookie":demoCookie+"=; Path=/; SameSite=Lax; Max-Age=0"}});
    }

    const companyRoute = {
      "/api/company/prompts": "/api/teams/prompts",
      "/api/company/session": "/api/auth/me",
      "/api/company/login": "/api/teams/login",
      "/api/company/owner": "/api/teams/owner",
    }[url.pathname];
    if (companyRoute) {
      url.pathname = companyRoute;
      const authenticated = new Request(url, request);
      const response = await (companyRoute === "/api/auth/me" ? handleAuthRoute(authenticated, env) : teamRegistry(authenticated,env));
      if (!response) return new Response(null, {status:404});
      if (companyRoute !== "/api/teams/login" || !response.ok || !demo) return response;
      const headers = new Headers(response.headers);
      headers.append("Set-Cookie", `${demoCookie}=; Path=/; SameSite=Lax; Max-Age=0${url.protocol === "https:" ? "; Secure" : ""}`);
      return new Response(response.body, {status:response.status,headers});
    }

    if (sharePreview && url.pathname.startsWith("/api/")) {
      const headers = { "Cache-Control": "no-store" };
      if (request.method !== "GET") return new Response("공유 데모에서는 서버 변경을 할 수 없어요.", { status: 405, headers });
      switch (url.pathname) {
        case "/api/auth/me":
          return Response.json({ enabled: false, user: null, home: "/", demo }, { headers });
        case "/api/teams/district":
          return Response.json(buildings, { headers });
        case "/api/teams/directory":
          return Response.json([], { headers });
        default:
          return new Response("공유 데모에서는 이 기능을 사용할 수 없어요.", { status: 404, headers });
      }
    }

    const teamsResponse = await teamRegistry(request, env);
    if (teamsResponse) {
      if (teamsResponse.ok && request.method === "GET" && url.pathname === "/api/teams/notion-upload-calendar") {
        ctx.waitUntil(syncNotionUploads(env.DB,env));
      }
      if (teamsResponse.ok && url.pathname === "/api/teams/shared-assets" && !url.searchParams.has("file")) {
        ctx.waitUntil(cleanSharedAssets(env));
      }
      if (!url.searchParams.has("personal") && env.OPENAI_API_KEY && teamsResponse.ok && request.method === "POST"
          && ["/api/teams/office-jobs", "/api/teams/office-deadlines", "/api/teams/approval-requests"].includes(url.pathname)) {
        ctx.waitUntil(runOfficeAgents(env.DB,env));
      }
      return teamsResponse;
    }
    const authResponse = await handleAuthRoute(request, env);
    if (authResponse) return authResponse;
    const blocked = await guardRequest(request, env);
    if (blocked) return blocked;

    // 연동 설정 여부만 알려준다 (값은 절대 내보내지 않는다)
    if (url.pathname === "/api/integrations") {
      return Response.json(integrationStatus(env));
    }

    // 완료 보고를 Notion + Discord로 동시 발행
    if (url.pathname === "/api/report") {
      if (request.method !== "POST") return new Response("POST only", { status: 405 });
      try {
        const report = (await request.json()) as DayReport;
        const result = await publishReport(report, env);
        return Response.json(result);
      } catch (error) {
        return Response.json({ error: String(error) }, { status: 400 });
      }
    }

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
