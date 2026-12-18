"use client";

// 관리자 라이브 사무실의 기본 화면 — YT · KR 팀 사무실 라이브 + 채팅함 (팀 화면과 같은 보드)
import { officeTabLabel,officeId,useDirectory } from "../../workspace/team-directory";
import { useLegacyCardApprovalSync } from "../../workspace/use-legacy-card-approval-sync";
import { useSyncExternalStore } from "react";
import {useSearchParams} from "next/navigation";
import "../../workspace/workspace.css";
import "../../workspace/org.css";
import "../../workspace/team-office.css";
import { OrgProvider,  type TeamId } from "../../workspace/org";
import { OfficeProvider } from "../../workspace/store";
import { TeamOfficeBoard } from "../../workspace/team-board";

const subscribe = () => () => {};

export default function TeamLive({ theme }: { theme: string }) {
  const approvalSyncNotice = useLegacyCardApprovalSync();
  const initialTeam=useSearchParams().get("officeTeam");
  const directory=useDirectory();
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const team=officeId(initialTeam);
  if (!hydrated) return <p>사무실 여는 중…</p>;
  return (
    <OfficeProvider runMockWorker={false}>
      <OrgProvider>
        <div className="ws live-team" data-theme={theme}>
          <div className="page" style={{ maxWidth: "none", padding: "4px 0 40px" }}>
            {approvalSyncNotice && <div className="banner warn" role="status">{approvalSyncNotice}</div>}
            <TeamOfficeBoard
              admin
              key={team}
              team={team}
              head={
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div className="ap-status" role="tablist" aria-label="팀">
                    {(["hq","yt","kr",...directory.filter(t=>t.id.startsWith("team-")).map(t=>t.id)] as TeamId[]).map((t) => (
                      <button key={t} role="tab" aria-selected={team === t} className={team === t ? "on" : ""} onClick={() => {const url=new URL(window.location.href);for (const key of ["room","talk","publication"]) url.searchParams.delete(key);url.searchParams.set("officeTeam",t);window.history.pushState(window.history.state,"",url);}}>
                        {officeTabLabel(t)}
                      </button>
                    ))}
                  </div>
                </div>
              }
            />
          </div>
        </div>
      </OrgProvider>
    </OfficeProvider>
  );
}
