"use client";
import { officeSession } from "../demo-view";


// 뒤로 · 앞으로 + 지나온 길 — 어느 화면에서 왔는지 한 줄로 보여 줘요 (이 탭에서만 기억)
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

type Step = { href: string; label: string };
const KEY = "yc-trail-v1";
const EVT = "yc-trail-change";
const MAX = 6;

const LABELS: [string, string][] = [
  ["/team/approvals", "결재함"],
  ["/team/detail", "개요"],
  ["/team/tasks", "업무"],
  ["/team/schedule", "일정"],
  ["/team/log", "활동 기록"],
  ["/canvas", "캔버스"],
  ["/team/cowork", "캔버스"],
  ["/team/prompts", "프롬프트 모음함"],
  ["/prompts", "프롬프트 모음함"],
  ["/trash", "휴지통"],
  ["/team", "사무실"],
  ["/agents/", "사무실"],
  ["/teams","팀 추가"],
  ["/chief", "AI 총괄 실장"],
  ["/queue", "업무 · 실행 대기열"],
  ["/calendar", "캘린더"],
  ["/reviews", "승인함"],
  ["/connections", "연결 및 권한"],
  ["/access", "접근 설정"],
  ["/activity", "활동 기록"],
  ["/live", "라이브 사무실"],
  ["/assets", "자료실"],
  ["/settings", "설정"],
  ["/campaigns", "캠페인"],
  ["/tasks", "업무"],
];

function labelOf(path: string, search: string) {
  if (path === "/") return "거리 보기";
  if (new URLSearchParams(search).get("view") === "lounge"
    && (["/hq", "/team", "/live"].includes(path) || /^\/agents\/[^/]+$/.test(path))) return "AI 라운지";
  if (path === "/hq") return "관리자 홈";
  const section=path.match(/^\/(?:office\/pages|team\/office)\/([^/]+)$/)?.[1];
  const sections:Record<string,string>={staff:"직원 관리",depts:"부서 관리",calendar:"캘린더",results:"결과물",ceo:"대표와의 대화",lounge:"AI 라운지",connect:"연결센터",profile:"직원 프로필"};
  if(section && sections[section])return sections[section];
  const hit = LABELS.find(([p]) => (p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`)));
  let label = hit ? hit[1] : path;
  if (path.startsWith("/team")) {
    const as = new URLSearchParams(search).get("as");
    if (as) label += ` · ${as.toUpperCase()}`;
  }
  if (path.startsWith("/agents/")) label += path.includes("/detail") ? " · 상세" : "";
  return label;
}

function hierarchy(path:string, query:string):Step[] {
  const params=new URLSearchParams(query);
  const teamPage=path==="/team" || path.startsWith("/team/");
  const team=params.get("as");
  const teamQuery=team?"?as="+encodeURIComponent(team):"";
  const root:Step=teamPage?{href:"/team"+teamQuery,label:"팀 사무실"}:{href:"/hq",label:"관리자 홈"};
  const current={href:path+(query?"?"+query:""),label:labelOf(path,"")};
  if (labelOf(path, query) === "AI 라운지" && params.get("view") === "lounge") return [root, {...current,label:"AI 라운지"}];
  if(path==="/hq" || (path==="/team" && params.get("view")!=="dashboard")) return [root];
  if(path==="/team") current.label="대시보드";
  const officePath=teamPage?"/team/office/":"/office/pages/";
  if(path===officePath+"profile") {
    const fromDepartment=params.get("source")==="depts";
    const parent = new URLSearchParams(teamQuery);
    for (const key of ["from","view","staffView"]) {
      const value = params.get(key);
      if (value) parent.set(key,value);
    }
    return [root,{href:officePath+(fromDepartment?"depts":"staff")+(parent.size?"?"+parent:""),label:fromDepartment?"부서 관리":"직원 관리"},current];
  }
  if(path.startsWith("/tasks/")) return [root,{href:"/queue",label:"업무 · 실행 대기열"},{...current,label:"업무 상세"}];
  if(path.startsWith("/campaigns/")) return [root,{href:"/queue",label:"업무 · 실행 대기열"},{href:"/campaigns",label:"캠페인"},{...current,label:"캠페인 상세"}];
  if(path.startsWith("/agents/") && path.endsWith("/detail")) return [root,{href:path.slice(0,-7),label:"팀 사무실"},{...current,label:"에이전트 상세"}];
  if(path==="/access") return [root,{href:"/connections",label:"연결 및 권한"},current];
  if(path==="/connections" && params.get("tab")==="perms") return [root,{href:"/connections",label:"연결 및 권한"},{...current,label:"업무 권한 표"}];
  if(path==="/connections" && (params.get("tab")==="requests" || params.get("team"))) {
    return [root,{href:"/connections",label:"연결 및 권한"},{...current,label:params.get("tab")==="requests"?"연결 요청함":"사무실별 연결 및 권한"}];
  }
  return [root,current];
}

function read(key:string): Step[] {
  try {
    return JSON.parse(officeSession.getItem(key) ?? "[]") as Step[];
  } catch {
    return [];
  }
}
let cache = "[]";
const snap = (key:string) => {
  try {
    cache = officeSession.getItem(key) ?? "[]";
  } catch {
    /* 저장 못 하면 빈 길 */
  }
  return cache;
};
const sub = (cb: () => void) => {
  window.addEventListener(EVT, cb);
  return () => window.removeEventListener(EVT, cb);
};

export function NavTrail({ className = "", scope = "admin" }: { className?: string; scope?:string }) {
  const path = usePathname() ?? "/";
  const query=useSearchParams().toString();
  const parents=hierarchy(path,query);
  const key = KEY + ":" + scope;
  const raw = useSyncExternalStore(sub, () => snap(key), () => "[]");

  useEffect(() => {
    const search = query ? "?" + query : "";
    const href = path + search;
    const label = labelOf(path, search);
    const steps = read(key);
    const last = steps.length - 1;
    // 바로 앞 화면으로 돌아오면(뒤로) 마지막 칸을 빼고, 새 화면이면 끝에 붙여요 (같은 화면이 두 번 나오지 않게)
    const next =
      steps[last]?.href === href
        ? steps
        : steps[last - 1]?.href === href
          ? steps.slice(0, last)
          : [...steps.filter((s) => s.href !== href), { href, label }].slice(-MAX);
    try {
      officeSession.setItem(key, JSON.stringify(next));
    } catch {
      /* 저장 못 해도 화면은 그대로 */
    }
    window.dispatchEvent(new Event(EVT));
  }, [path,query,key]);

  const steps = (JSON.parse(raw) as Step[]).map(step => ({ ...step, label: labelOf(step.href.split("?")[0], step.href.split("?")[1] || "") }));
  return (
    <div className={`nav-trail ${className}`}>
      <nav className="nt-actions" aria-label="방문 기록 제어">
        <button type="button" className="nt-btn" onClick={() => window.history.back()} aria-label="뒤로" disabled={steps.length<2}>← 뒤로</button>
        {parents[0]?.href === "/hq" && <Link href="/hq" className="nt-btn" aria-label="관리자 홈" title="관리자 홈">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z"/><path d="M9 21v-7h6v7"/></svg>
        </Link>}
        <button type="button" className="nt-btn" onClick={() => window.history.forward()} aria-label="앞으로">앞으로 →</button>
        <a href="/api/auth/logout" className="nt-btn">로그아웃</a>
      </nav>
      <nav aria-label="현재 위치">
        <ol className="nt-path">
          {parents.map((step,index)=><li key={step.href}>
            {index===parents.length-1?<b aria-current="page">{step.label}</b>:<Link href={step.href}>{step.label}</Link>}
          </li>)}
        </ol>
      </nav>
      {steps.length>1&&<details className="nt-recent">
        <summary>최근 방문</summary>
        <ul>{steps.slice(0,-1).reverse().map(step=><li key={step.href}><Link href={step.href}>{step.label}</Link></li>)}</ul>
      </details>}
    </div>
  );
}
