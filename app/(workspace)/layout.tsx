import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import "../../workspace/workspace.css";
import "../../workspace/org.css";
import { OfficeProvider } from "../../workspace/store";
import { OrgProvider } from "../../workspace/org";
import { Shell } from "../../workspace/ui";

export const metadata: Metadata = {
  title: "YC Office — REMAX YC 마케팅 사무실",
  description: "REMAX YC REALTY 마케팅팀의 AI 에이전트 사무실 — 업무 요청부터 승인 · 연결 · 권한까지",
};

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <OfficeProvider>
      <OrgProvider>
        <Suspense fallback={<p role="status">사무실을 불러오는 중입니다.</p>}>
          <Shell>{children}</Shell>
        </Suspense>
      </OrgProvider>
    </OfficeProvider>
  );
}
