import {readOfficeStaff} from "./office-staff";
import { collaborationAllowed } from "./execution-policy";
import type { Database } from "./team-registry";
import { insertTrash, trashRecordAt } from "./office-trash";
import {
  workSide,
  changeWork,
  workDetail,
  type Work,
  type Change,
  type SharedJob,
  type CanvasDeskJob,
} from "../workspace/canvas-work";
import type { Roster, Side } from "../workspace/canvas-types";
export const workSchema = [
  "CREATE TABLE IF NOT EXISTS canvas_work(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,body TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS canvas_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,body TEXT NOT NULL)",
];
const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const sourceJob = "SELECT j.id,j.agent,j.agent_name AS agentName,coalesce(d.title,substr(j.prompt,1,160)) AS title,substr(coalesce(nullif(j.assignment,''),j.prompt),1,4000) AS prompt,substr(coalesce(a.result,''),1,6000) AS result FROM office_job_log j LEFT JOIN office_job_deadlines d ON d.id=j.id LEFT JOIN office_agent_runs a ON a.job_id=j.id";
const activeJob = "j.status IN ('queued','running','team_review','awaiting_approval','needs_input')";
const visibleJob = "(?=1 OR NOT EXISTS (SELECT 1 FROM office_bridge_jobs b WHERE b.job_id=j.id AND b.owner<>?))";

export async function canvasWork(
  req: Request,
  db: Database,
  actor: { admin: boolean; team: string; name: string; key:string },
  members: () => Promise<Roster>,
) {
  if (req.method === "GET") {
    const params = new URL(req.url).searchParams;
    const scope = params.get("jobs");
    if (scope) {
      if ((scope !== "yt" && scope !== "kr") || (!actor.admin && scope !== actor.team))
        return reply({error:"본인 사무실의 업무 목록만 불러올 수 있어요."},403);
      const [rows, staff] = await Promise.all([
        db.prepare("SELECT j.id,j.agent,coalesce(d.title,substr(j.prompt,1,160)) AS title FROM office_job_log j LEFT JOIN office_job_deadlines d ON j.id=d.id WHERE j.team=? AND "
          + activeJob + " AND " + visibleJob + " ORDER BY j.assigned_at DESC,j.id DESC LIMIT 100")
          .bind(scope,Number(actor.admin),actor.key).all<Pick<SharedJob,"id"|"agent"|"title">>(),
        readOfficeStaff(db,scope),
      ]);
      const roster = new Map(staff?.departments.filter(room=>!room.hidden).flatMap(room=>
        room.agents.map(agent=>[agent.id,{room,agent}] as const)));
      const listed = new Set<string>();
      const jobs: CanvasDeskJob[] = rows.results.flatMap(job=>{
        const member=roster.get(job.agent);
        if (!member) return [];
        listed.add(job.agent);
        return [{id:job.id,title:job.title,department:member.room.name,agentName:member.agent.name,
          desk:{room:member.room.id,agent:job.agent,job:job.id}}];
      });
      if (params.get("desk") === "1") {
        for (const {room,agent} of roster.values()) {
          const currentWork = agent.currentWork.trim();
          if (listed.has(agent.id) || !currentWork || !agent.status || agent.status === "setup") continue;
          jobs.push({id:"desk:"+agent.id,title:currentWork.slice(0,160),department:room.name,agentName:agent.name,
            desk:{room:room.id,agent:agent.id,currentWork},waitingNote:agent.status==="idle"});
        }
      }
      return reply(jobs);
    }
    const last = await db
      .prepare("SELECT id FROM canvas_events ORDER BY seq DESC LIMIT 1")
      .first<{ id: string }>();
    const cursor = last?.id ?? "empty";
    if (new URL(req.url).searchParams.get("after") === cursor)
      return reply({ unchanged: true });
    const rows = await db
      .prepare(`SELECT w.body,substr(a.result,1,6000) AS latestResult
        FROM canvas_work w LEFT JOIN office_agent_runs a
          ON json_extract(w.body,'$.deskShare')=1
          AND a.job_id=json_extract(w.body,'$.sources.' || json_extract(w.body,'$.owner') || '.id')
        ORDER BY w.rowid DESC`)
      .all<{ body: string; latestResult: string | null }>();
    const logs = await db
      .prepare("SELECT body FROM canvas_events ORDER BY seq DESC LIMIT 10")
      .all<{ body: string }>();
    return reply({
      cursor,
      links: rows.results.map(row => {
        const item = JSON.parse(row.body) as Work;
        const source = item.sources?.[item.owner];
        if (source && row.latestResult) source.result = row.latestResult;
        return item;
      }),
      log: logs.results.map((r) => JSON.parse(r.body)),
      roster: await members(),
    });
  }
  if (
    req.method !== "POST" ||
    (!actor.admin && actor.team !== "yt" && actor.team !== "kr")
  )
    return reply({ error: "열람 전용입니다." }, 403);
  const input = (await req.json().catch(() => null)) as Change | null;
  if (!input || (input.action !== "create" && typeof input.id !== "string"))
    return reply({ error: "작업을 확인해 주세요." }, 400);
  const row =
    input.action === "create"
      ? null
      : await db
          .prepare("SELECT body FROM canvas_work WHERE id=?")
          .bind(input.id!)
          .first<{ body: string }>();
  const current: Work | undefined = row ? JSON.parse(row.body) : undefined;
  const sharedEdit = current?.deskShare && input.action === "edit";
  if (
    !actor.admin &&
    current &&
    (input.action === "review"
      ? current.owner === actor.team
      : !sharedEdit && input.action !== "done" && input.action !== "message" && current.owner !== actor.team)
  )
    return reply({ error: "권한이 없습니다." }, 403);
  if (input.action === "create" && input.request === true &&
      !await collaborationAllowed(db,actor,"requests"))
    return reply({error:"사무실 간 업무 요청이 현재 권한에서 제한되어 있어요."},403);
  if ((input.desk !== undefined || sharedEdit || input.action === "message") &&
      !await collaborationAllowed(db,actor,"requests"))
    return reply({error:"현재 사무실 권한에서는 캔버스에서 협업할 수 없어요."},403);
  if (input.action === "message" && input.kind === "report") {
    const run = await db.prepare("SELECT j.agent,j.agent_name AS agentName,a.result FROM office_job_log j JOIN office_agent_runs a ON a.job_id=j.id JOIN office_bridge_jobs b ON b.job_id=j.id WHERE j.id=? AND j.team=? AND b.owner=?")
      .bind(input.reportJob ?? "",actor.team,actor.key).first<{agent:string;agentName:string;result:string}>();
    if (!run?.result || (current?.deskShare && current.sources?.[actor.team as Side]?.agent !== run.agent))
      return reply({error:"이 작업에서 공유할 수 있는 AI 결과를 확인하지 못했어요."},403);
    input.message = (run.agentName + " · Codex\n" + run.result).slice(0,12000);
  }
  let next: Work | null;
  const roster =
    input.action === "review" ? await members() : { yt: [], kr: [] };
  const side = workSide(current, input, actor.team as Side, actor.admin);
  const author = (actor.admin ? "관리자 · " : "") + actor.name;
  let deskSource: SharedJob | undefined;
  let deskShareId: string | undefined;
  if (input.desk !== undefined) {
    const desk = input.desk;
    if (input.action !== "create" || input.request || !desk ||
        typeof desk.room !== "string" || typeof desk.agent !== "string" ||
        (desk.job !== undefined && (typeof desk.job !== "string" || !desk.job || desk.job.length > 120)) ||
        (desk.currentWork !== undefined && (typeof desk.currentWork !== "string" || desk.currentWork.length > 2000 || desk.job)))
      return reply({error:"공유할 데스크를 확인해 주세요."},400);
    const staff = await readOfficeStaff(db,side);
    const room = staff?.departments.find(department=>!department.hidden && department.id===input.desk?.room);
    const agent = room?.agents.find(member=>member.id===input.desk?.agent);
    if (!room || !agent) return reply({error:"공유할 데스크를 찾지 못했어요."},404);
    const job = await db.prepare(sourceJob + " WHERE j.team=? AND j.agent=? AND " + activeJob + " AND " + visibleJob
      + (desk.job ? " AND j.id=?" : "") + " ORDER BY (j.status='queued'),j.assigned_at DESC,j.id DESC LIMIT 1")
      .bind(side,agent.id,Number(actor.admin),actor.key,...(desk.job ? [desk.job] : [])).first<SharedJob>();
    const work = agent.currentWork.trim();
    if (desk.job && !job || desk.currentWork !== undefined && (work !== desk.currentWork || job))
      return reply({error:"업무가 바뀌었어요. 목록을 다시 불러온 뒤 공유해 주세요."},409);
    if (!job && (!work || !agent.status || agent.status === "setup"))
      return reply({error:"이 데스크에 공유할 업무나 대기 메모가 없어요."},409);
    const key = JSON.stringify([side, agent.id, job?.id ?? work]);
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
    deskShareId = "desk-" + Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2,"0")).join("");
    deskSource = {
      ...(job ?? {id:deskShareId,agent:agent.id,title:work.slice(0,160),prompt:work,result:""}),
      department:room.name,agentName:agent.name,
    };
    input.title = deskSource.title.trim().slice(0,160) || agent.name;
    input[side] = room.name + " · " + agent.name;
    input.rule = "공동 검토 · 수정 요청 · AI 보고";
  }
  try {
    next = changeWork(current, input, side, author, roster);
  } catch (e) {
    return reply({ error: (e as Error).message }, 400);
  }
  if (next && deskSource && deskShareId) {
    next.id = deskShareId;
    next.deskShare = true;
    next.sources = {[side]:deskSource};
  } else if (next && !sharedEdit && (input.action === "create" || input.action === "edit")) {
    const sources = {...next.sources};
    for (const [office,id] of [["yt",input.sourceYt],["kr",input.sourceKr]] as const) {
      if (id === undefined) continue;
      if (id === "") { delete sources[office]; continue; }
      if (typeof id !== "string" || id.length > 120) return reply({error:"공유할 업무를 확인해 주세요."},400);
      if (sources[office]?.id === id) continue;
      const own = actor.admin || actor.team === office;
      if (own) {
        const job = await db.prepare(sourceJob + " WHERE j.id=? AND j.team=? AND j.status<>'canceled'")
          .bind(id,office).first<SharedJob>();
        if (!job) return reply({error:"선택한 업무를 불러올 수 없어요."},404);
        const staff=await readOfficeStaff(db,office);
        const room=staff?.departments.find(department=>!department.hidden&&department.agents.some(agent=>agent.id===job.agent));
        sources[office] = {...job,department:room?.name,agentName:room?.agents.find(agent=>agent.id===job.agent)?.name??job.agentName};
      } else {
        const shared = await db.prepare("SELECT json_extract(body,?) AS item FROM canvas_work WHERE json_extract(body,?)=? ORDER BY rowid DESC LIMIT 1")
          .bind("$.sources."+office,"$.sources."+office+".id",id).first<{item:string}>();
        if (!shared) return reply({error:"다른 사무실에서 공유한 업무만 연결할 수 있어요."},403);
        sources[office] = JSON.parse(shared.item);
      }
    }
    next.sources = sources;
  }
  const eventId = crypto.randomUUID();
  const action = {
    create: "추가",
    edit: "수정",
    delete: "삭제",
    review: "요청 처리",
    done: "완료 상태 변경",
    message: "협업 메시지",
  }[input.action];
  const item = next ?? current!;
  const event = {
    id: eventId,
    at: Date.now(),
    text: author + " · " + item.title + " · " + action,
  };
  const condition =
    "EXISTS(SELECT 1 FROM canvas_work WHERE id=? AND revision=?)";
  const args = current ? [current.id, current.revision] : deskShareId ? [deskShareId] : [];
  const statements = [
    db
      .prepare(
        "INSERT INTO canvas_events(id,body) SELECT ?,? WHERE " +
          (current ? condition : deskShareId ? "NOT EXISTS(SELECT 1 FROM canvas_work WHERE id=?)" : "1"),
      )
      .bind(eventId, JSON.stringify(event), ...args),
  ];
  if (!next && current) {
    const trash = trashRecordAt(
      {
        kind: "canvas",
        team: current.owner,
        title: current.title,
        detail: workDetail(current),
        recovery:{type:"canvas",id:current.id,revision:current.revision,body:current},
      },
      event.at,
    );
    statements.push(
      insertTrash(db, [trash], condition, args),
      db
        .prepare("DELETE FROM canvas_work WHERE id=? AND revision=?")
        .bind(...args),
    );
  } else if (next) {
    statements.push(
      current
        ? db
            .prepare(
              "UPDATE canvas_work SET revision=?,body=? WHERE id=? AND revision=?",
            )
            .bind(next.revision, JSON.stringify(next), ...args)
        : db
            .prepare(deskShareId ? "INSERT OR IGNORE INTO canvas_work VALUES(?,?,?)" : "INSERT INTO canvas_work VALUES(?,?,?)")
            .bind(next.id, next.revision, JSON.stringify(next)),
    );
  }
  await db.batch(statements);
  if (
    !(await db
      .prepare("SELECT id FROM canvas_events WHERE id=?")
      .bind(eventId)
      .first())
  ) {
    if (deskShareId) {
      const existing = await db.prepare("SELECT body FROM canvas_work WHERE id=?").bind(deskShareId).first<{body:string}>();
      if (existing) return reply({item:JSON.parse(existing.body)});
    }
    return reply({ error: "작업이 변경되었습니다." }, 409);
  }
  return reply({ item: next });
}
