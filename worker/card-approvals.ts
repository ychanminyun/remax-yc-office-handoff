import { approvalCardIds, teamForPendingApprovalCard } from "../workspace/approval-card-data";
import type { Database } from "./team-registry";

export const cardApprovalSchema = [
  "CREATE TABLE IF NOT EXISTS office_card_team_completions (team TEXT NOT NULL, id TEXT NOT NULL, completed_at INTEGER NOT NULL, lead TEXT NOT NULL, PRIMARY KEY(team,id))",
  "CREATE TABLE IF NOT EXISTS office_card_approvals (team TEXT NOT NULL, id TEXT NOT NULL, approved_at INTEGER NOT NULL, approved_by TEXT NOT NULL, PRIMARY KEY(team,id))",
];

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function officeCardApprovals(req: Request, db: Database, actor: { admin: boolean; name: string }, scope: string) {
  if (req.method === "GET") {
    const query = scope === "all" || scope === "hq"
      ? db.prepare("SELECT id FROM office_card_approvals ORDER BY id")
      : db.prepare("SELECT id FROM office_card_approvals WHERE team=? ORDER BY id").bind(scope);
    const { results } = await query.all<{ id: string }>();
    const internal = scope === "yt" || scope === "kr"
      ? await db.prepare("SELECT id FROM office_card_team_completions WHERE team=?").bind(scope).all<{id:string}>()
      : { results: [] };
    return reply({ ids: results.map(row => row.id), teamIds: internal.results.map(row => row.id) });
  }

  if (req.method !== "POST") return reply({ error: "지원하지 않는 요청이에요." }, 405);
  const body = await req.text();
  if (body.length > 1024) return reply({ error: "승인 요청이 너무 길어요." }, 413);
  let input: { id?: unknown; ids?: unknown; action?: unknown } | null;
  try { input = JSON.parse(body); } catch { return reply({ error: "승인할 카드를 확인해 주세요." }, 400); }

  if (input?.action !== undefined) return reply({ error: "팀장 검토는 자동으로 진행돼요." }, 400);
  if (!actor.admin) return reply({ error: "관리자만 승인할 수 있어요." }, 403);

  const requestedIds = input?.ids;
  const bulk = Array.isArray(requestedIds);
  const ids: unknown[] = bulk ? requestedIds : [input?.id];
  if (!ids.length || ids.length > approvalCardIds.length) {
    return reply({ error: "승인할 카드 목록을 확인해 주세요." }, 400);
  }
  const cards: { id: string; team: "yt" | "kr" }[] = [];
  for (const id of new Set(ids)) {
    const team = teamForPendingApprovalCard(id);
    if (typeof id !== "string" || !team || (scope !== "all" && scope !== "hq" && scope !== team)) {
      return reply({ error: "승인할 카드를 찾을 수 없어요." }, 404);
    }
    cards.push({ id, team });
  }
  const now = Date.now();
  await db.batch(cards.map(({ id, team }) =>
    db.prepare("INSERT INTO office_card_approvals (team,id,approved_at,approved_by) VALUES (?,?,?,?) ON CONFLICT(team,id) DO NOTHING")
      .bind(team, id, now, actor.name),
  ));
  return reply(bulk ? { items: cards } : cards[0]);
}
