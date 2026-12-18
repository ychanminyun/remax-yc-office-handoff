import type { Database } from "./team-registry";

type ColumnType = "text" | "integer";
type Table = { key: number; columns: Record<string, ColumnType> };

// The allowlist contains settings only. Local connector registrations are tied to the
// original account and device and must be created again on the destination.
const tables: Record<string, Table> = {
  office_buildings: { key: 1, columns: { id: "text", name: "text", color: "text" } },
  office_teams: { key: 1, columns: { id: "text", name: "text", template: "text", config: "text", permissions: "text" } },
  office_occupancy: { key: 1, columns: { team: "text", building: "text" } },
  office_floor_snapshot: { key: 1, columns: { team: "text", rooms: "text", revision: "text" } },
  office_geometry: { key: 1, columns: { team: "text", rooms: "text" } },
  office_floor_display_names: { key: 1, columns: { team: "text", name: "text" } },
  office_staff_directory: { key: 1, columns: { team: "text", departments: "text" } },
  office_agent_roster: { key: 1, columns: { team: "text", agents: "text" } },
  office_agent_profiles: { key: 2, columns: { team: "text", agent: "text", profile: "text", version: "integer" } },
  office_access: { key: 2, columns: { team: "text", agent: "text", grants: "text", version: "integer" } },
};
const format = "yc-office-settings/v1";
const maxBytes = 2_000_000;
const headers = { "Cache-Control": "private, no-store" };

export async function officeHandoff(req: Request, db: Database, allowImport: boolean) {
  if (req.method === "GET") {
    const entries = Object.entries(tables);
    const snapshot = await db.batch(entries.map(([table, spec]) =>
      db.prepare(`SELECT ${Object.keys(spec.columns).join(",")} FROM ${table} ORDER BY ${Object.keys(spec.columns).slice(0, spec.key).join(",")}`),
    )) as { results: Record<string, unknown>[] }[];
    return Response.json({
      format,
      tables: Object.fromEntries(entries.map(([table], index) => [table, snapshot[index].results])),
    }, { headers: { ...headers, "Content-Disposition": 'attachment; filename="yc-office-settings.private.json"' } });
  }
  if (req.method !== "POST" || !allowImport) return new Response(null, { status: 405, headers });
  const contentLength = Number(req.headers.get("Content-Length") ?? 0);
  const invalid = () => Response.json({ error: "설정 백업 파일을 확인해 주세요." }, { status: 400, headers });
  if (contentLength > maxBytes || !req.body) return invalid();
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let data = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return invalid(); }
    data += decoder.decode(value, { stream: true });
  }
  data += decoder.decode();
  let imported: { format?: unknown; tables?: Record<string, unknown> } | null;
  try { imported = JSON.parse(data); }
  catch { return invalid(); }
  if (imported?.format !== format || !imported.tables ||
      Object.keys(imported.tables).length !== Object.keys(tables).length) return invalid();

  const writes = [];
  const counts: Record<string, number> = {};
  for (const [table, spec] of Object.entries(tables)) {
    const rows = imported.tables[table];
    if (!Array.isArray(rows) || rows.length > 1000) return invalid();
    const columns = Object.keys(spec.columns);
    const key = columns.slice(0, spec.key);
    const seen = new Set<string>();
    counts[table] = rows.length;
    const assignments = columns.slice(spec.key).map(column => `${column}=excluded.${column}`);
    const query = `INSERT INTO ${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})
      ON CONFLICT(${key.join(",")}) DO UPDATE SET ${assignments.join(",")}`;
    for (const row of rows) {
      if (!row || typeof row !== "object" || Object.keys(row).length !== columns.length ||
          !columns.every(column => Object.hasOwn(row, column) && (spec.columns[column] === "text"
            ? typeof row[column] === "string" && !row[column].includes("\u0000")
            : Number.isSafeInteger(row[column]) && row[column] > 0))) return invalid();
      const identity = JSON.stringify(key.map(column => row[column]));
      if (seen.has(identity)) return invalid();
      seen.add(identity);
      writes.push(db.prepare(query).bind(...columns.map(column => row[column])));
    }
  }
  if (!writes.length) return invalid();
  try { await db.batch(writes); }
  catch { return Response.json({ error: "설정 백업을 적용하지 못했어요." }, { status: 409, headers }); }
  return Response.json({ imported: counts }, { headers });
}
