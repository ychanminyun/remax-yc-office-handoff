import {advance,newJob,type BridgeJob} from "../workspace/bridge-jobs";
import type {Database} from "./team-registry";
import {readOfficeStaff} from "./office-staff";
import {recordFirstJobStart} from "./office-job-starts";

export async function bridgeJobs(db:Database,team:string,actor:{key:string;name:string;admin?:boolean},data:Record<string,unknown>){
  const send=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
  const source="SELECT j.id,j.team,j.agent,j.agent_name AS agentName,j.actor,j.prompt,j.assignment,j.status,j.assigned_at AS assignedAt,j.closed_at AS closedAt,j.version,a.result,a.lead,a.review,a.issue,s.started_at AS startedAt FROM office_job_log j JOIN office_bridge_jobs b ON b.job_id=j.id JOIN office_agent_runs a ON j.id=a.job_id LEFT JOIN office_job_starts s ON s.job_id=j.id WHERE j.team=?";
  if(data.step==="list"){
    const rows=await db.prepare(source+" AND b.owner=? ORDER BY CASE WHEN j.status IN ('completed','canceled','human_approved') THEN 1 ELSE 0 END,j.assigned_at DESC LIMIT 100").bind(team,actor.key).all<BridgeJob>();
    return send(rows.results.map(row=>({...row,bridge:true})));
  }
  if(data.step==="create"){
    const staff=await readOfficeStaff(db,team);
    const agent=staff?.departments.filter(d=>!d.hidden).flatMap(d=>d.agents).find(a=>a.id===data.agent);
    if(!agent)return send({error:"직원을 확인하세요."},400);
    let job;
    try{job=newJob(team,agent,actor.name,data.prompt)}catch{return send({error:"지시문을 확인하세요."},400)}
    await db.batch([
      db.prepare("INSERT INTO office_job_log VALUES(?,?,?,?,?,?,?,?,?,NULL,1)").bind(job.id,team,agent.id,agent.name,actor.name,job.prompt,job.assignment,job.status,job.assignedAt),
      db.prepare("INSERT INTO office_bridge_jobs(job_id,owner) VALUES(?,?)").bind(job.id,actor.key),
      db.prepare("INSERT INTO office_agent_runs(job_id) VALUES(?)").bind(job.id)
    ]);
    return send(job,201);
  }
  if(typeof data.id!=="string")return send({error:"업무를 확인하세요."},400);
  const adminReview = actor.admin && (data.step==="approve" || data.step==="reject");
  const reviewScope = adminReview
    ? " AND (b.owner=? OR j.status='awaiting_approval')"
    : " AND b.owner=?";
  const job=await db.prepare(source+reviewScope+" AND j.id=?")
    .bind(team,actor.key,data.id).first<BridgeJob>();
  if(!job)return send({error:"업무를 찾을 수 없습니다."},404);
  let next;
  try{next=advance({...job,bridge:true},data)}catch{return send({error:"업무 상태가 바뀌었거나 결과가 올바르지 않습니다."},409)}
  const updates=await db.batch([
    db.prepare("UPDATE office_job_log SET status=?,prompt=?,version=version+1,closed_at=NULLIF(?,0) WHERE team=? AND id=? AND version=? AND status=?")
      .bind(next.status,next.prompt,next.closedAt??0,team,job.id,job.version,job.status),
    db.prepare("UPDATE office_agent_runs SET result=?,lead=?,review=?,issue=? WHERE job_id=? AND changes()=1")
      .bind(next.result||"",next.lead||"",next.review||"",next.issue||"",job.id),
    ...(data.step==="start" && next.startedAt!=null ? [recordFirstJobStart(db,job.id,next.startedAt)] : [])
  ]) as Array<{meta:{changes:number}}>;
  return updates[0].meta.changes>0?send(next):send({error:"업무가 이미 변경됐습니다."},409);
}
