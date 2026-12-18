import {managementApi} from "./use-office-management";
import {needsSearch,type Access} from "./agent-access";

export async function accessMessage(e:MessageEvent,team:string,agent:string,child:Window){
 if(e.data?.type!=="yc-access")return;
 const policy=await managementApi<Access>("office-access",{team,agent}).catch(()=>null);
 const web=policy?.grants.includes("web")===true;
 const ask=!!policy&&!web&&!policy.grants.includes("denyWeb");
 child.postMessage({type:"yc-policy",nonce:e.data.nonce,web,ask,search:needsSearch(String(e.data.task||""))},e.origin);
}

export function askOnce(names:string[],task:string){
 return new Promise<boolean>(resolve=>{
   const dialog=document.createElement("dialog");
   dialog.style.cssText="margin:auto;inset:0;position:fixed;background:white;color:#28252d;width:min(440px,90vw);padding:22px;border:none;border-radius:16px;box-shadow:0 8px 50px #0003;line-height:1.6";
   const heading=document.createElement("strong"),body=document.createElement("p"),note=document.createElement("p");
   heading.textContent=names.join(", ")+" · 공개 웹 검색 승인 요청";
   body.textContent=task;
   body.style.cssText="max-height:28vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere";
   note.textContent="이번 업무에만 웹·유튜브 검색을 허용할까요? 검색어가 외부로 전송되며 담당자별 초안과 검토에 개인 Codex 구독을 사용합니다.";
   heading.style.cssText="font-size:18px;display:block;margin-bottom:14px";
   body.style.cssText+=";padding:12px;background:#f6f4f2;border-radius:8px";
   note.style.cssText="font-size:14px;margin:14px 0 20px;color:#555";
   const ok=document.createElement("button"),cancel=document.createElement("button");
   ok.className="btn-s primary";ok.textContent="이번만 승인하고 실행";
   cancel.className="btn-s";cancel.textContent="거절";cancel.style.cssText="margin-right:10px;padding:10px 16px;border:1px solid #ddd;border-radius:8px";
   ok.style.cssText="padding:10px 16px;background:#292530;color:white;border-radius:8px";
   ok.onclick=()=>dialog.close("yes");cancel.onclick=()=>dialog.close("no");
   dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==="yes")};
   dialog.append(heading,body,note,cancel,ok);document.body.append(dialog);dialog.showModal();
 });
}
