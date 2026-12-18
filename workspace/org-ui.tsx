"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { STATUS_LABEL, type AgentStatus } from "./org";

const TONE: Record<AgentStatus, string> = { wait: "neutral", sched: "plan", run: "work", review: "review", approval: "warn", blocked: "bad" };

export function StatusChip({ status }: { status: AgentStatus }) {
  return <span className={`badge tone-${TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** 상단 페이지 경로 — 마지막 항목은 지금 페이지(링크 아님) */
export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="crumbs" aria-label="페이지 경로">
      {items.map((it, i) => (
        <span key={`${it.label}-${i}`} className="crumb">
          {i > 0 && <span className="crumb-sep" aria-hidden="true">/</span>}
          {it.href && i < items.length - 1 ? <Link href={it.href}>{it.label}</Link> : <b aria-current="page">{it.label}</b>}
        </span>
      ))}
    </nav>
  );
}

/** 자동화 단계 표시: 끝난 단계 · 지금 단계 · 막힌 단계 */
export function Steps({ steps, step, blocked }: { steps: string[]; step: number; blocked?: boolean }) {
  return (
    <ol className="steps" aria-label="진행 단계">
      {steps.map((s, i) => {
        const cls = i < step ? "done" : i === step ? (blocked ? "bad" : "now") : "";
        return (
          <li key={s} className={cls}>
            {s}
            {i < step ? " ✓" : ""}
          </li>
        );
      })}
    </ol>
  );
}

/** 더보기(⋯) 메뉴 — 자주 안 쓰는 동작을 숨겨 둬요 */
export function More({ label = "더보기", children }: { label?: string; children: ReactNode }) {
  return (
    <details className="more">
      <summary className="btn-s" aria-label={label}>
        {label === "⋯" ? "⋯" : `${label} ⋯`}
      </summary>
      <div className="more-pop">{children}</div>
    </details>
  );
}

type Kpi = {
  label: string;
  value: number | string;
  tone?: string;
  action?: { onClick: () => void; expanded: boolean; controls: string };
};

export function Kpis({ items }: { items: Kpi[] }) {
  return (
    <div className="kpis">
      {items.map(({ label, value, tone, action }) => {
        const className = tone ? `kpi kpi-${tone}` : "kpi";
        const content = <><span>{label}</span><b>{value}</b></>;
        return action
          ? <button type="button" key={label} className={`${className} kpi-toggle`}
              onClick={action.onClick} aria-expanded={action.expanded} aria-controls={action.controls}>{content}</button>
          : <div key={label} className={className}>{content}</div>;
      })}
    </div>
  );
}
