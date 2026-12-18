"use client";

import { JobHistory } from "../../../workspace/job-history";
import { timeAgo, useOrg } from "../../../workspace/org";
import { Crumbs } from "../../../workspace/org-ui";
import { PageHead, Panel } from "../../../workspace/ui";

export default function ActivityPage() {
  const { state: org, reset } = useOrg();
  return (
    <div className="page">
      <Crumbs items={[{ label: "관리자 홈", href: "/hq" }, { label: "활동 기록" }]} />
      <PageHead title="활동 기록">
        <button
          className="btn-s ghost"
          onClick={() => {
            if (window.confirm("데모 데이터를 처음 상태로 되돌릴까요? 이름 · 권한 · 접근 설정 · 기록이 모두 초기화돼요.")) reset();
          }}
        >
          데모 초기화
        </button>
      </PageHead>
      <JobHistory admin/>
      <Panel title="이 브라우저의 기존 활동">
        {org.log.length ? (
          <ul className="log-list">
            {org.log.map((l) => (
              <li key={l.id}>
                <span>{timeAgo(l.at)}</span>
                <span>{l.who}</span>
                <span>{l.text}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">아직 기록이 없어요.</p>
        )}
      </Panel>
    </div>
  );
}
