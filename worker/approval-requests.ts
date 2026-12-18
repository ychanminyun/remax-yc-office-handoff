import { APPROVAL_DATA, teamForPendingApprovalCard } from "../workspace/approval-card-data";
import { approvalPageSize, parseApprovalChange, parseApprovalQuery, type ApprovalRequest } from "../workspace/approval-requests";
import { insertTrash, trashRecordAt } from "./office-trash";
import type { Database } from "./team-registry";

export const approvalRequestSchema = [
  `CREATE TABLE IF NOT EXISTS office_approval_requests ( id TEXT PRIMARY KEY, team TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, sender TEXT NOT NULL, sender_role TEXT NOT NULL, submitter TEXT NOT NULL, submitted_by TEXT NOT NULL, requested_at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reviewed_by TEXT NOT NULL DEFAULT '', decided_at INTEGER, reason TEXT NOT NULL DEFAULT '' )`,
  "CREATE TABLE IF NOT EXISTS office_approval_routing (request_id TEXT PRIMARY KEY, human_decision TEXT NOT NULL, job_id TEXT)",
  "CREATE INDEX IF NOT EXISTS office_approval_status_date ON office_approval_requests(status,requested_at DESC,id DESC)",
  "CREATE INDEX IF NOT EXISTS office_approval_team_date ON office_approval_requests(team,requested_at DESC,id DESC)",
];

const fields = `id, team, title, detail, sender, sender_role AS senderRole, submitted_by AS submittedBy,
  requested_at AS requestedAt, status, reviewed_by AS reviewedBy, decided_at AS decidedAt, reason`;
const listFields = fields + ", route.human_decision AS humanDecision, route.job_id AS jobId, submitter LIKE 'office-agent:%' AS automated";
const requestTable = " FROM office_approval_requests LEFT JOIN office_approval_routing route ON route.request_id=office_approval_requests.id";
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const invalid = () => reply({ error: "요청 내용과 재검토 사유를 확인해 주세요." }, 400);
const denied = () => reply({ error: "이 승인 요청을 처리할 권한이 없어요." }, 403);

export async function officeApprovalRequests(req: Request, db: Database, actor: { admin: boolean; key: string; name: string }, team: string, params: URLSearchParams) {
  if (req.method === "GET") {
    if (params.get("teamPendingCount") === "1") {
      if (!actor.admin || team !== "all") return denied();
      const row = await db.prepare("SELECT COUNT(*) AS total FROM office_approval_requests"
        + " WHERE status='pending' AND sender_role='human' AND team IN ('yt','kr')").first<{total:number}>();
      return reply({ total: row?.total ?? 0 });
    }
    const query = parseApprovalQuery(params);
    if (!query) return invalid();
    const conditions: string[] = [];
    const bindings: (string | number)[] = [];
    if (team !== "all") {
      conditions.push("team=?");
      bindings.push(team);
    }
    if (query.status !== "all") {
      conditions.push("status=?");
      bindings.push(query.status);
    }
    if (query.inbox !== "all") conditions.push(query.inbox === "human" ? "sender_role='human'" : "sender_role<>'human'");
    const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    const [rows, counts] = await db.batch([
      db.prepare("SELECT " + listFields + requestTable + where + " ORDER BY requested_at DESC,id DESC LIMIT ? OFFSET ?")
        .bind(...bindings, approvalPageSize, query.offset),
      db.prepare("SELECT COUNT(*) AS total FROM office_approval_requests" + where).bind(...bindings),
    ]) as [{ results: ApprovalRequest[] }, { results: { total: number }[] }];
    const total = counts.results[0].total;
    return reply({ items: rows.results, total, more: query.offset + rows.results.length < total });
  }

  if (req.method !== "POST") return reply({ error: "지원하지 않는 요청이에요." }, 405);
  if (team === "all") return denied();
  const text = await req.text();
  if (text.length > 100000) return reply({ error: "요청 내용이 너무 길어요." }, 413);
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { return invalid(); }
  if (payload && typeof payload === "object" && "action" in payload && payload.action === "forward") {
    if (actor.admin || (team !== "yt" && team !== "kr")) return denied();
    return forwardPendingWork(db, actor, team, payload as Record<string, unknown>);
  }
  const input = parseApprovalChange(payload);
  if (!input) return invalid();
  if (input.action === "submit") {
    if (actor.admin || team === "hq") return denied();
    const inserted = await db.prepare("INSERT INTO office_approval_requests"
      + " (id,team,title,detail,sender,sender_role,submitter,submitted_by,requested_at)"
      + " VALUES(?,?,?,?,?,'human',?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id")
      .bind(input.id,team,input.title,input.detail,actor.name,actor.key,actor.name,Date.now()).first<{ id: string }>();
    if (inserted) return reply({ ok: true }, 201);
    const sameRequest = await db.prepare("SELECT id FROM office_approval_requests WHERE id=? AND team=?"
      + " AND submitter=? AND sender_role='human' AND title=? AND detail=?")
      .bind(input.id,team,actor.key,input.title,input.detail).first<{ id: string }>();
    return sameRequest ? reply({ ok: true }) : reply({ error: "이미 사용된 요청 번호예요." }, 409);
  }
  if (!actor.admin) return denied();

  const now = Date.now();
  const pending = "request.id=? AND request.team=? AND request.status='pending'";
  const origin = "SELECT route.job_id FROM office_approval_routing route JOIN office_approval_requests request"
    + " ON route.request_id=request.id WHERE " + pending;
  const agentOrigin = origin + " AND request.submitter LIKE 'office-agent:%'";
  const afterDecision = { accepted: "human_approved", rejected: "canceled", reconsider: "queued" }[input.status];
  const statements = [
    db.prepare("UPDATE office_agent_runs SET revision=?,issue='',retry_at=0,failures=0 WHERE job_id=(" + agentOrigin + ")")
      .bind(input.reason, input.id, team),
    db.prepare("UPDATE office_job_log SET status=?,closed_at=NULLIF(?,0),version=version+1"
      + " WHERE team=? AND status='awaiting_approval' AND id=(" + agentOrigin + ")")
      .bind(afterDecision, input.status === "reconsider" ? 0 : now, team, input.id, team),
    db.prepare("UPDATE office_job_log SET status=?,version=version+1 WHERE team=? AND status='awaiting_approval' AND id=(" + origin + ")")
      .bind(input.status === "accepted" ? "running" : "queued", team, input.id, team),
    db.prepare("UPDATE office_approval_requests SET status=?, reviewed_by=?, decided_at=?, reason=?"
      + " WHERE id=? AND team=? AND status='pending'")
      .bind(input.status, actor.name, now, input.reason, input.id, team),
  ];
  if (input.status === "rejected") {
    const previous = await db.prepare("SELECT title,detail FROM office_approval_requests WHERE id=? AND team=? AND status='pending'")
      .bind(input.id,team).first<{title:string;detail:string}>();
    if (previous) statements.push(insertTrash(db,[{
      ...trashRecordAt({kind:"task",team,title:previous.title,detail:"결재 거절\n" + previous.detail},now),requestId:input.id,
    }],"changes()=1"));
  }
  const results = await db.batch(statements) as { meta: { changes: number } }[];
  return results[3].meta.changes ? reply({ ok: true })
    : reply({ error: "이미 처리됐거나 찾을 수 없는 요청이에요. 목록을 새로 확인해 주세요." }, 409);
}

// The work identity and revision give both team views the same request, including on retry.
async function forwardPendingWork(db: Database, actor: { key: string; name: string }, team: "yt" | "kr", input: Record<string, unknown>) {
  const { kind, sourceId } = input;
  const version = typeof input.version === "number" ? input.version : 0;
  if (typeof sourceId !== "string") return invalid();
  if (kind === "card") {
    if (teamForPendingApprovalCard(sourceId) !== team) return denied();
  } else if (kind === "job") {
    if (!/^[a-f0-9-]{36}$/.test(sourceId) || !Number.isSafeInteger(version) || version < 1) return invalid();
    const owned = await db.prepare("SELECT 1 FROM office_job_log j JOIN office_bridge_jobs b ON b.job_id=j.id"
      + " WHERE j.team=? AND j.id=? AND b.owner=?").bind(team,sourceId,actor.key).first();
    if (!owned) return denied();
  } else return invalid();

  const identity = JSON.stringify(["approval-forward", team, kind, sourceId, kind === "job" ? version : null]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
  const hex = Array.from(new Uint8Array(digest).slice(0,16), byte => byte.toString(16).padStart(2,"0")).join("");
  const id = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-");
  const previous = () => db.prepare("SELECT requested_at AS requestedAt FROM office_approval_requests WHERE id=? AND team=? AND sender_role='human'")
    .bind(id,team).first<{requestedAt:number}>();
  const existing = await previous();
  if (existing) return reply(existing);

  let title: string;
  let detail: string;
  if (kind === "card") {
    const card = APPROVAL_DATA[team].find(item => item.id === sourceId && item.humanDecision);
    if (!card) return invalid();
    const approved = await db.prepare("SELECT id FROM office_card_approvals WHERE team=? AND id=?")
      .bind(team,sourceId).first();
    if (approved) return reply({error:"이미 승인된 업무예요."},409);
    title = card.title;
    detail = [
      "요청 당시 진행 상태 · 결재 대기",
      "담당 · " + card.who,
      card.sub,
      card.body,
      card.rec,
      "결정할 내용 · " + card.humanDecision,
      card.warn,
      card.memo,
    ].filter(Boolean).join("\n");
  } else {
    const job = await db.prepare("SELECT j.agent_name AS agentName,j.prompt,a.result,a.review FROM office_job_log j"
      + " JOIN office_agent_runs a ON a.job_id=j.id"
      + " WHERE j.team=? AND j.id=? AND j.version=? AND j.status='awaiting_approval' AND a.result<>'' AND a.review<>''")
      .bind(team,sourceId,version).first<{agentName:string;prompt:string;result:string;review:string}>();
    if (!job) return reply({error:"결재 대기 상태가 변경됐어요. 최신 업무를 확인해 주세요."},409);
    title = job.prompt.slice(0,160);
    detail = ["요청 당시 진행 상태 · 결재 대기", "담당 에이전트 · " + job.agentName, job.prompt.slice(0,4000),
      "팀장 검토 · " + job.review.slice(0,4500), "결과물 · " + job.result.slice(0,14500)].join("\n");
  }
  const inserted = await db.prepare("INSERT INTO office_approval_requests"
    + " (id,team,title,detail,sender,sender_role,submitter,submitted_by,requested_at)"
    + " VALUES(?,?,?,?,?,'human',?,?,?) ON CONFLICT(id) DO NOTHING RETURNING requested_at AS requestedAt")
    .bind(id,team,title,detail,actor.name,actor.key,actor.name,Date.now()).first<{requestedAt:number}>();
  if (inserted) return reply(inserted,201);
  const concurrent = await previous();
  return concurrent ? reply(concurrent) : reply({error:"승인 요청을 저장하지 못했어요."},409);
}
