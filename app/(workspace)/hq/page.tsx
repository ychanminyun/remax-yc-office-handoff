"use client";

import { officeTabLabel,officeId,useDirectory } from "../../../workspace/team-directory";
import Link from "next/link";
import {useRouter,useSearchParams} from "next/navigation";
import { TeamOfficeBoard } from "../../../workspace/team-board";
import { type TeamId } from "../../../workspace/org";
import { useOrg } from "../../../workspace/org";
import { More } from "../../../workspace/org-ui";
import { useOffice } from "../../../workspace/store";
import { PageHead } from "../../../workspace/ui";

export default function AdminHome() {
  const { state: org } = useOrg();
  const params = useSearchParams();
  const router = useRouter();
  const directory=useDirectory();
  const team=officeId(params.get("officeTeam"));
  const { state } = useOffice();
  const reviews = state.tasks.filter((t) => t.status === "IN_REVIEW").length;
  const approvals = reviews + org.tasks.filter((t) => t.status === "approval" && !t.held).length;

  function openOffice(id: TeamId) {
    if (id === team) return;
    const query = new URLSearchParams(params.toString());
    query.set("officeTeam", id);
    for (const key of ["room","talk","publication"]) query.delete(key);
    router.replace(`/hq?${query}`, { scroll: false });
  }

  return (
    <div className="page">
      <section className="admin-office" aria-label="팀 사무실">
        <TeamOfficeBoard
          admin
          key={team}
          team={team}
          head={<>
            <PageHead title="사무실"/>
            <p className="muted">업무를 요청하고 결과를 최종 승인합니다.</p>
          </>}
          controls={<div className="tb-office-toolbar" role="group" aria-label="사무실 전환 및 업무">
            <div className="tb-office-toolbar-row">
              <div className="ap-status" role="tablist" aria-label="팀">
                {(["hq","yt","kr",...directory.filter(t=>t.id.startsWith("team-")).map(t=>t.id)] as TeamId[]).map((t) => (
                  <button key={t} role="tab" aria-selected={team === t} className={team === t ? "on" : ""} onClick={() => openOffice(t)}>
                    {officeTabLabel(t)}
                  </button>
                ))}
              </div>
              <Link className="btn-s" aria-label="새 팀 추가" href={"/teams?fromTeam="+team}>＋ 팀 추가</Link>
              <Link href="/queue?new=1" className="btn-s primary">+ 새 업무 요청</Link>
              <Link href="/reviews" className="btn-s">승인 대기 {approvals}</Link>
            </div>
            <More>
              <Link href="/settings#office-entry">사무실 접근 권한</Link>
              <Link href="/connections">연결 및 권한</Link>
              <Link href="/canvas">캔버스</Link>
              <Link href="/loading?to=%2Fteam%3Fas%3Dyt">팀 화면으로 보기 · YT</Link>
              <Link href="/loading?to=%2Fteam%3Fas%3Dkr">팀 화면으로 보기 · KR</Link>
            </More>
          </div>}
        />
      </section>
    </div>
  );
}
