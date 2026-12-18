"use client";

import { floorLogin, isContentTeam, isFloorId, TEAM_NEW_TASK, TEAM_PENDING_APPROVALS } from "../street/district";
import {useDistrict} from "../street/use-building-layout";
import { TeamLogin } from "./team-login";
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { safeInternalPath } from "./auth-client";
import "./login.css";

function LoginInner() {
  const params = useSearchParams();
  const id=params.get("floor");
  const district=useDistrict();
  const selectedFloor = district.flatMap(b=>b.floors).find(f=>f.id===id) ?? (isFloorId(id)?{id,name:"팀 사무실"}:null);
  const next = safeInternalPath(params.get("next"), "");
  const floors = district.flatMap(building => building.floors);
  const teamFloor = selectedFloor && isContentTeam(selectedFloor.id) ? selectedFloor.id : null;
  return (
    <main className="yc-auth yc-login">
      <section className="yc-card" aria-labelledby="login-title">
        <header className="yc-login-header">
          <span className="yc-logo">
            <span className="yc-wordmark" role="img" aria-label="REMAX YC Realty" />
          </span>
          {!teamFloor && <Link className="yc-small" href="/">거리 보기</Link>}
        </header>
        <h1 id="login-title">{selectedFloor ? selectedFloor.name+" 로그인" : "로그인"}</h1>
        <p className="sub">{selectedFloor ? selectedFloor.name+" 비밀번호를 입력하세요." : "사무실을 선택하고 비밀번호를 입력하세요."}</p>
        {teamFloor && next === TEAM_NEW_TASK && <p className="yc-small yc-login-intent">로그인하면 업무 요청 화면이 열려요.</p>}
        {teamFloor && next === TEAM_PENDING_APPROVALS && <p className="yc-small yc-login-intent">로그인하면 승인 대기 목록이 열려요.</p>}

        {params.get("expired") && <p role="status" className="yc-note err">사무실 세션이 종료됐습니다. 접근 권한을 확인하고 다시 로그인하세요.</p>}
        {params.get("bye") && <p className="yc-note ok">로그아웃했어요.</p>}

        {selectedFloor ? <TeamLogin key={selectedFloor.id} team={selectedFloor.id} next={next}/> :
          <div className="yc-floor-logins">
            {floors.map(floor => <section key={floor.id} aria-label={floor.name} className="yc-floor-login">
              <h3>{floor.name}</h3>
              <div className="yc-login-actions">
                <Link className="yc-btn" href={floorLogin(floor.id,next || undefined)}>{floor.id === "hq" ? "관리자 로그인" : "팀 로그인"}</Link>
              </div>
            </section>)}
          </div>}
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}
