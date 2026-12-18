import type { OfficeJob } from "./office-management";

export type BridgeJob=OfficeJob & {bridge:true};
function readPrompt(prompt: unknown) {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000) throw Error("지시문은 1~12,000자로 입력하세요.");
  return prompt.trim();
}
export function newJob(team:string,agent:{id:string;name:string},actor:string,prompt:unknown):BridgeJob{
  return {bridge:true,id:crypto.randomUUID(),agent:agent.id,agentName:agent.name,actor,team,prompt:readPrompt(prompt),
    assignment:"개인 Codex · 초안 및 팀장 검토",assignedAt:Date.now(),closedAt:null,status:"queued",version:1};
}
export function advance(job:BridgeJob,data:Record<string,unknown>):BridgeJob {
  if(data.version!==job.version)throw Error("업무가 변경됐습니다. 새로고침하세요.");
  const next={...job,version:job.version+1};
  function field(key:string){
    const value=data[key];
    if(typeof value!=="string"||!value.trim()||value.length>50000)throw Error("결과가 없거나 너무 깁니다.");
    return value.trim();
  }
  switch(data.step){
    case "edit":
      if (job.status !== "queued") break;
      return {...next, prompt:readPrompt(data.prompt)};
    case "start":
      if(job.status!=="queued"||data.executionStarted!==true)break;
      return {...next,status:"running",startedAt:job.startedAt ?? Date.now(),issue:""};
    case "draft":
      if(job.status!=="running")break;
      return {...next,status:"team_review",result:field("result")};
    case "review":
      if(job.status!=="team_review"||!job.result||typeof data.pass!=="boolean")break;
      return {...next,lead:field("lead").slice(0,120),review:field("review"),
        status:data.pass?"awaiting_approval":"needs_input",closedAt:null,issue:data.pass?"":"팀장 의견에 따라 수정이 필요합니다."};
    case "approve":
    case "reject":
      if(!job.result||!job.review||!["awaiting_approval","needs_input"].includes(job.status))break;
      return {...next,status:data.step==="approve"?"human_approved":"canceled",closedAt:Date.now(),issue:data.step==="approve"?"":"사용자 반려"};
    case "fail":
      if(!["running","team_review"].includes(job.status))break;
      return {...next,status:"needs_input",issue:"실행 또는 검토가 중단되었습니다. 저장된 초안을 확인하세요."};
    case "cancel":
      if(!["queued","running","team_review","needs_input"].includes(job.status))break;
      return {...next,status:"canceled",closedAt:Date.now()};
  }
  throw Error("이미 처리되었거나 취소된 업무입니다.");
}
