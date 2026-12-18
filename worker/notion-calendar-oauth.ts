import type { Database } from "./team-registry";

export const notionCallbackPath = "/api/teams/notion-calendar-callback";
export const notionOAuthSchema = [
  "CREATE TABLE IF NOT EXISTS office_notion_calendar_oauth (id INTEGER PRIMARY KEY, config TEXT NOT NULL, grant TEXT NOT NULL DEFAULT '', state_hash TEXT NOT NULL DEFAULT '', session_hash TEXT NOT NULL DEFAULT '', state_expiry INTEGER NOT NULL DEFAULT 0)",
];

type Credentials = { clientId: string; clientSecret: string };
export type NotionGrant = { access: string; refresh: string; expires: number };
type OAuthRow = { config: string; grant: string };
export type NotionOAuthEnv = { NOTION_CALENDAR_ENCRYPTION_KEY?: string };

const encode = new TextEncoder();
const decode = new TextDecoder();
const api = "https://api.notion.com/v1/oauth/";
const keyFormat = /^[0-9a-f]{64}$/i;
const idFormat = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
class NotionExchangeError extends Error {
  constructor(readonly stage: string) { super("Notion OAuth token exchange failed"); }
}

const headers = { "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer" };
export const oauthResponse = (data: unknown, status = 200) => Response.json(data,{status,headers});
export const oauthReturn = (status: string) => new Response(null, {
  status:303, headers:{...headers,Location:"/hq?notionCalendar="+status+"#notion-calendar-connection"},
});

export function notionOAuthAvailable(env: NotionOAuthEnv) {
  return keyFormat.test(env.NOTION_CALENDAR_ENCRYPTION_KEY ?? "");
}
async function encryptionKey(env: NotionOAuthEnv) {
  if (!notionOAuthAvailable(env)) throw Error("Notion encryption unavailable");
  const bytes = Uint8Array.from(env.NOTION_CALENDAR_ENCRYPTION_KEY!.match(/../g)!, pair => parseInt(pair,16));
  return crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);
}
const encodeBytes = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decodeBytes = (value: string) => Uint8Array.from(atob(value),char=>char.charCodeAt(0));
async function seal(env: NotionOAuthEnv, field: "config" | "grant", value: Credentials | NotionGrant) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {name:"AES-GCM",iv,additionalData:encode.encode("yc-youtube-calendar:"+field)},
    await encryptionKey(env), encode.encode(JSON.stringify(value)),
  );
  return encodeBytes(iv)+"."+encodeBytes(new Uint8Array(ciphertext));
}
async function unseal<T>(env: NotionOAuthEnv, field: "config" | "grant", value: string): Promise<T> {
  const [iv,ciphertext] = value.split(".");
  const plaintext = await crypto.subtle.decrypt(
    {name:"AES-GCM",iv:decodeBytes(iv),additionalData:encode.encode("yc-youtube-calendar:"+field)},
    await encryptionKey(env), decodeBytes(ciphertext),
  );
  return JSON.parse(decode.decode(plaintext)) as T;
}
async function digest(value: string) {
  return encodeBytes(new Uint8Array(await crypto.subtle.digest("SHA-256",encode.encode(value))));
}
function redirectUri(req: Request) {
  return new URL(notionCallbackPath,req.url).href;
}
export function oauthRow(db: Database) {
  return db.prepare("SELECT config,grant FROM office_notion_calendar_oauth WHERE id=1").first<OAuthRow>();
}

export async function configureNotionOAuth(db: Database, env: NotionOAuthEnv, input: Record<string,unknown>) {
  if (!notionOAuthAvailable(env)) return oauthResponse({error:"서버의 암호화 설정을 먼저 완료해 주세요."},503);
  const clientId = typeof input.clientId === "string" ? input.clientId.trim() : "";
  const clientSecret = typeof input.clientSecret === "string" ? input.clientSecret.trim() : "";
  if (!idFormat.test(clientId) || !/^[!-~]{12,256}$/.test(clientSecret)) {
    return oauthResponse({error:"Notion의 OAuth 클라이언트 ID와 시크릿을 확인해 주세요."},400);
  }
  const config = await seal(env,"config",{clientId,clientSecret});
  const saved = await db.prepare("INSERT INTO office_notion_calendar_oauth(id,config) VALUES(1,?)"
    + " ON CONFLICT(id) DO UPDATE SET config=excluded.config,state_expiry=0 WHERE grant='' RETURNING id").bind(config).first();
  return saved ? oauthResponse({ok:true}) : oauthResponse({error:"이미 승인된 연결이 있어요."},409);
}

export async function beginNotionOAuth(req: Request, db: Database, env: NotionOAuthEnv, session: string) {
  const row = notionOAuthAvailable(env) ? await oauthRow(db) : null;
  if (!row) return oauthResponse({error:"Notion OAuth 앱 설정을 먼저 저장해 주세요."},409);
  const credentials = await unseal<Credentials>(env,"config",row.config);
  const state = crypto.randomUUID()+"."+crypto.randomUUID();
  const staged = await db.prepare("UPDATE office_notion_calendar_oauth SET state_hash=?,session_hash=?,state_expiry=?"
    + " WHERE id=1 AND config=? RETURNING id")
    .bind(await digest(state),await digest(session),Date.now()+600_000,row.config).first();
  if (!staged) return oauthResponse({error:"연결 설정이 바뀌었어요. 다시 시도해 주세요."},409);
  const url = new URL(api+"authorize");
  url.search = new URLSearchParams({
    client_id:credentials.clientId, redirect_uri:redirectUri(req), response_type:"code", owner:"user", state,
  }).toString();
  return oauthResponse({url:url.href});
}

async function exchange(credentials: Credentials, body: Record<string,string>): Promise<NotionGrant> {
  let response: Response;
  try {
    response = await fetch(api+"token",{
      method:"POST", redirect:"manual", signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Basic "+btoa(credentials.clientId+":"+credentials.clientSecret),
        "Content-Type":"application/json","Notion-Version":"2026-12-01"},
      body:JSON.stringify(body),
    });
  } catch { throw new NotionExchangeError("transport"); }
  if (!response.ok) throw new NotionExchangeError(String(response.status));
  const value = await response.json().catch(()=>null) as { access_token?:string; refresh_token?:string | null; expires_in?:number } | null;
  if (typeof value?.access_token !== "string" || !value.access_token) throw new NotionExchangeError("response");
  return {
    access:value.access_token, refresh:value.refresh_token ?? "",
    expires:typeof value.expires_in==="number" && value.expires_in>0 ? Date.now()+value.expires_in*1000 : 0,
  };
}

export async function receiveNotionGrant(req: Request, db: Database, env: NotionOAuthEnv, session: string,
  checkAccess: (token: string) => Promise<void>) {
  const params = new URL(req.url).searchParams;
  const state = params.get("state");
  if (!notionOAuthAvailable(env) || !state || state.length!==73) return oauthReturn("invalid");
  const hash = await digest(state);
  const row = await db.prepare("UPDATE office_notion_calendar_oauth SET state_expiry=0"
    + " WHERE id=1 AND state_hash=? AND session_hash=? AND state_expiry>? RETURNING config,grant")
    .bind(hash,await digest(session),Date.now()).first<OAuthRow>();
  if (!row) return oauthReturn("invalid");
  const code = params.get("code");
  if (!code || code.length>4096) return oauthReturn(params.has("error") ? "denied" : "invalid");
  let grant: NotionGrant;
  try {
    grant = await exchange(await unseal<Credentials>(env,"config",row.config),{
      grant_type:"authorization_code",code,redirect_uri:redirectUri(req),
    });
  } catch (error) {
    const stage = error instanceof NotionExchangeError ? error.stage : "config";
    console.warn("Notion calendar OAuth exchange failed",stage);
    return oauthReturn("exchange-"+stage);
  }
  try { await checkAccess(grant.access); }
  catch { return oauthReturn("access"); }
  const saved = await db.prepare("UPDATE office_notion_calendar_oauth SET grant=?"
    + " WHERE id=1 AND config=? AND state_hash=? AND state_expiry=0 RETURNING id")
    .bind(await seal(env,"grant",grant),row.config,hash).first();
  return oauthReturn(saved ? "connected" : "invalid");
}

export async function calendarGrant(env: NotionOAuthEnv, row: OAuthRow) {
  return unseal<NotionGrant>(env,"grant",row.grant);
}
export async function refreshCalendarGrant(db: Database, env: NotionOAuthEnv, row: OAuthRow, grant: NotionGrant) {
  if (!grant.refresh) throw Error("Notion OAuth grant must be approved again");
  const credentials = await unseal<Credentials>(env,"config",row.config);
  const next = await exchange(credentials,{grant_type:"refresh_token",refresh_token:grant.refresh});
  const saved = await db.prepare("UPDATE office_notion_calendar_oauth SET grant=? WHERE id=1 AND grant=? RETURNING id")
    .bind(await seal(env,"grant",next),row.grant).first();
  if (!saved) throw Error("Notion OAuth grant changed");
  return next;
}
