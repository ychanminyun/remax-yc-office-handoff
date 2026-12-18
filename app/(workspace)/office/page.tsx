"use client";

import Link from "next/link";
import {
  CHANNEL_META,
  ROLE_META,
  ROLES,
  formatDateTime,
  seatSummary,
  torontoDayKey,
  visibleTasks,
} from "../../../workspace/domain";
import { useOffice } from "../../../workspace/store";
import { ChannelTag, Empty, PageHead, Panel, StatusBadge, TaskRow, formatDue } from "../../../workspace/ui";

export default function OfficePage() {
  const { state, me, now } = useOffice();
  const isMgr = me.role === "manager";
  const tasks = visibleTasks(state, me.id);
  const reviewQ = state.tasks.filter((t) => t.status === "IN_REVIEW");
  const soon = tasks
    .filter((t) => !["APPROVED", "PLANNED", "PUBLISHED"].includes(t.status) && Date.parse(t.dueAt) - now < 3 * 86400000)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const mine = tasks.filter((t) => ["QUEUED", "DRAFTING", "IN_REVIEW"].includes(t.status)).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const changes = tasks.filter((t) => t.status === "CHANGES_REQUESTED");

  // 이번 주 (토론토 기준 오늘부터 7일)
  const days = Array.from({ length: 7 }, (_, i) => torontoDayKey(now + i * 86400000));
  const week = state.publications
    .filter((p) => !p.canceledAt && days.includes(torontoDayKey(p.publishedAt ?? p.plannedAt)))
    .filter((p) => tasks.some((t) => t.id === p.taskId))
    .sort((a, b) => (a.publishedAt ?? a.plannedAt).localeCompare(b.publishedAt ?? b.plannedAt));
  const dueThisWeek = tasks.filter((t) => days.includes(torontoDayKey(t.dueAt)) && t.status !== "PUBLISHED");
  const visibleIds = new Set(tasks.map((t) => t.id));
  const events = state.events.filter((e) => isMgr || e.targetType !== "task" || visibleIds.has(e.targetId)).slice(0, 10);

  const priority = isMgr ? (
    <div className="grid-2">
      <Panel title={`검토 대기 ${reviewQ.length}`} action={<Link href="/reviews" className="btn-s sm">승인함</Link>}>
        {reviewQ.length ? reviewQ.map((t) => <TaskRow key={t.id} task={t} />) : <Empty icon="✅" title="검토할 제출본이 없습니다" />}
      </Panel>
      <Panel title={`마감 임박 ${soon.length}`} action={<span className="faint small">3일 이내</span>}>
        {soon.length ? soon.map((t) => <TaskRow key={t.id} task={t} />) : <Empty icon="⏳" title="3일 안에 마감되는 작업이 없습니다" />}
      </Panel>
    </div>
  ) : (
    <div className="grid-2">
      <Panel title={`내 작업 ${mine.length}`} action={<Link href={`/office/${me.role}`} className="btn-s sm">작업함</Link>}>
        {mine.length ? mine.map((t) => <TaskRow key={t.id} task={t} />) : <Empty icon="☕" title="배정된 작업이 없습니다">매니저가 브리프를 확정하면 여기에 나타납니다.</Empty>}
      </Panel>
      <Panel title={`수정 요청 ${changes.length}`} className={changes.length ? "alert" : ""}>
        {changes.length ? changes.map((t) => <TaskRow key={t.id} task={t} />) : <Empty icon="👌" title="수정 요청이 없습니다" />}
      </Panel>
    </div>
  );

  return (
    <div className="page">
      <PageHead title={`안녕하세요, ${me.name.replace(/ \(.*\)/, "")}님`}>
        {!isMgr && <Link href={`/office/${me.role}`} className="btn-s primary">내 작업함 열기</Link>}
      </PageHead>

      {priority}

      <section aria-label="사무실 네 자리" className="seats">
        {ROLES.map((role) => {
          const s = seatSummary(state, role, now);
          const camp = s.current ? state.campaigns.find((c) => c.id === s.current!.campaignId) : null;
          return (
            <Link key={role} href={`/office/${role}`} className={`seat ${role}`}>
              <div className="seat-head">
                <span className="seat-icon" aria-hidden>{ROLE_META[role].label.slice(0, 1)}</span>
                <span>
                  <b>{ROLE_META[role].label}</b>
                  <small>{s.member?.name ?? "미배정"}{s.runningAi ? ` · AI 작업 ${s.runningAi}` : ""}</small>
                </span>
              </div>
              <dl>
                <div>
                  <dt>현재 작업</dt>
                  <dd>
                    {s.current ? (
                      <>
                        {camp?.name} · {role === "manager" ? CHANNEL_META[s.current.channel].label : s.current.format}
                      </>
                    ) : (
                      <span className="faint">없음</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>다음 마감</dt>
                  <dd>{s.nextDue ? `${formatDue(s.nextDue.dueAt)} · ${formatDateTime(s.nextDue.dueAt)}` : <span className="faint">—</span>}</dd>
                </div>
                <div>
                  <dt>막힌 이유</dt>
                  <dd className={s.blocked.length ? "seat-blocked" : "faint"}>{s.blocked.length ? s.blocked.join(" · ") : "없음"}</dd>
                </div>
              </dl>
              <div className="seat-foot">
                {s.current && <StatusBadge status={s.current.status} />}
                <span className="badge tone-neutral">진행 {s.counts.active}</span>
                {s.counts.review > 0 && <span className="badge tone-review">검토 {s.counts.review}</span>}
                {s.counts.changes > 0 && <span className="badge tone-warn">수정 {s.counts.changes}</span>}
              </div>
            </Link>
          );
        })}
      </section>

      <div className="grid-2">
        <Panel title="이번 주 일정" action={<Link href="/hq#publishing-calendar" className="btn-s sm">캘린더</Link>}>
          {week.length === 0 && dueThisWeek.length === 0 ? (
            <Empty icon="🗓️" title="이번 주 일정이 없습니다">승인된 결과물을 캘린더에 추가하면 여기에 보입니다.</Empty>
          ) : (
            <ul className="feed">
              {week.map((p) => {
                const t = state.tasks.find((x) => x.id === p.taskId)!;
                return (
                  <li key={p.id}>
                    <time>{formatDateTime(p.publishedAt ?? p.plannedAt)}</time>
                    <span className="row">
                      <ChannelTag channel={t.channel} />
                      <Link href={`/tasks/${t.id}`}>{state.campaigns.find((c) => c.id === t.campaignId)?.name}</Link>
                      <span className={`badge ${p.publishedAt ? "tone-done" : "tone-plan"}`}>{p.publishedAt ? "게시 기록 완료" : "게시 예정"}</span>
                    </span>
                  </li>
                );
              })}
              {dueThisWeek.map((t) => (
                <li key={`due-${t.id}`}>
                  <time>{formatDateTime(t.dueAt)}</time>
                  <span className="row">
                    <ChannelTag channel={t.channel} />
                    <Link href={`/tasks/${t.id}`}>{state.campaigns.find((c) => c.id === t.campaignId)?.name}</Link>
                    <span className="badge tone-neutral">내부 마감</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="최근 변경">
          {events.length ? (
            <ul className="feed">
              {events.map((e) => (
                <li key={e.id}>
                  <time>{formatDateTime(e.at)}</time>
                  <span>
                    <span className="faint">{e.actorKind === "human" ? state.members.find((m) => m.id === e.actorId)?.name ?? e.actorId : e.actorKind === "agent" ? "AI" : "시스템"} · </span>
                    {e.targetType === "task" && visibleIds.has(e.targetId) ? <Link href={`/tasks/${e.targetId}`}>{e.summary}</Link> : e.summary}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="아직 기록이 없습니다" />
          )}
        </Panel>
      </div>
    </div>
  );
}
