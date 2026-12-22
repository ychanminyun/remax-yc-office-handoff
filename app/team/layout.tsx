import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import "../../workspace/workspace.css";
import "../../workspace/org.css";
import "../../workspace/team-office.css";
import { OrgProvider } from "../../workspace/org";
import { TeamShell } from "../../workspace/team";

export const metadata: Metadata = {
  title: "YC Office — 팀 화면",
  description: "REMAX YC REALTY 마케팅팀 · 팀 계정 화면",
};

export default function TeamLayout({ children }: { children: ReactNode }) {
  return (
    <OrgProvider>
      <Suspense fallback={<p role="status">사무실을 불러오는 중입니다.</p>}>
        <TeamShell>{children}</TeamShell>
      </Suspense>
    </OrgProvider>
  );
}
