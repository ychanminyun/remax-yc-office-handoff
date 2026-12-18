import { parseLinkChange, type BoardLink } from "../workspace/board-links";
import type { Database } from "./team-registry";

export const boardLinkSchema = [
  "CREATE TABLE IF NOT EXISTS office_board_links(team TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, view TEXT NOT NULL, audience TEXT NOT NULL, version INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(team,id))",
  "CREATE INDEX IF NOT EXISTS office_board_links_scope ON office_board_links(team,created_at,id)",
];

type Actor = { key: string; admin: boolean };
type Record = Omit<BoardLink, "editable"> & { owner: string };
const columns = "id,owner,title,url,view,audience,version";
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

function visible({ owner, ...item }: Record, actor: Actor): BoardLink {
  return { ...item, editable: owner === actor.key };
}

export async function officeBoardLinks(req: Request, db: Database, actor: Actor, team: string) {
  if (team === "all") return reply({ error: "사무실을 선택해 주세요." }, 400);
  if (req.method === "GET") {
    const rows = await db.prepare(`SELECT ${columns} FROM office_board_links WHERE team=? AND
      (owner=? OR audience='office' OR (audience='admin' AND ?=1)) ORDER BY created_at,id`)
      .bind(team, actor.key, Number(actor.admin)).all<Record>();
    return reply(rows.results.map(row => visible(row, actor)));
  }
  if (req.method !== "POST") return reply({ error: "지원하지 않는 요청이에요." }, 405);
  const change = parseLinkChange(await req.json().catch(() => null));
  if (!change) return reply({ error: "링크 주소와 설정을 확인해 주세요." }, 400);
  const { id, version } = change;
  const conflict = () => reply({ error: "링크가 다른 화면에서 변경되었어요. 변경 사항을 취소하고 다시 편집해 주세요." }, 409);
  if (change.action === "delete") {
    const row = await db.prepare("DELETE FROM office_board_links WHERE team=? AND id=? AND owner=? AND version=? RETURNING id")
      .bind(team, id, actor.key, version).first();
    const remains = row ? null : await db.prepare("SELECT 1 FROM office_board_links WHERE team=? AND id=?").bind(team, id).first();
    return remains ? conflict() : reply(null);
  }

  const { title, url, view, audience } = change.settings;
  const row = version === 0
    ? await db.prepare(`INSERT INTO office_board_links(team,id,owner,title,url,view,audience,version,created_at)
        VALUES(?,?,?,?,?,?,?,1,?) ON CONFLICT(team,id) DO NOTHING RETURNING ${columns}`)
      .bind(team, id, actor.key, title, url, view, audience, Date.now()).first<Record>()
    : await db.prepare(`UPDATE office_board_links SET title=?,url=?,view=?,audience=?,version=version+1
        WHERE team=? AND id=? AND owner=? AND version=? RETURNING ${columns}`)
      .bind(title, url, view, audience, team, id, actor.key, version).first<Record>();
  if (row) return reply(visible(row, actor));
  const saved = await db.prepare(`SELECT ${columns} FROM office_board_links WHERE team=? AND id=? AND owner=? AND version=?
    AND title=? AND url=? AND view=? AND audience=?`).bind(team, id, actor.key, version + 1, title, url, view, audience).first<Record>();
  return saved ? reply(visible(saved, actor)) : conflict();
}
