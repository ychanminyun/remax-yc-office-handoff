// ============================================================
//  REMAX YC Realty Virtual Office — 업무 규칙 (순수 함수)
// ------------------------------------------------------------
//  상태 전이, 역할 검사, 버전 고정, 일정/게시 기록 규칙이 모두 여기 있습니다.
//  UI(store.tsx)와 테스트(tests/workspace-domain.test.mjs)가 같은 함수를 씁니다.
//  나중에 서버(Route Handler + PostgreSQL)로 옮길 때 이 파일을 그대로 서비스
//  모듈로 사용하면 됩니다. 이 파일은 다른 로컬 파일을 import 하지 않습니다.
// ============================================================

export type Role = "manager" | "instagram" | "youtube_long" | "youtube_shorts";
export type Channel = "instagram" | "youtube_long" | "youtube_shorts";
export type TaskStatus =
  | "QUEUED"
  | "DRAFTING"
  | "IN_REVIEW"
  | "CHANGES_REQUESTED"
  | "APPROVED"
  | "PLANNED"
  | "PUBLISHED"
  | "CANCELED";
export type RunStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELED";
export type CampaignType = "listing" | "neighborhood" | "market" | "company";
export type Lang = "EN" | "KO" | "BOTH";
export type FactStatus = "verified" | "needs_check";
export type Rights = "confirmed" | "unconfirmed";
export type MockMode = "normal" | "slow" | "fail_once" | "always_fail";

export const TIMEZONE = "America/Toronto";
export const CONTENT_SCHEMA_VERSION = 1;
export const LEASE_MS = 6000;
export const MAX_ATTEMPTS = 3;

// ---------- 메타 정보 ----------

export const ROLE_META: Record<Role, { label: string; icon: string; duty: string; outputs: string }> = {
  manager: {
    label: "헤드 매니저",
    icon: "🧭",
    duty: "브리프 작성, 채널 선택, 업무 배정, 마감 관리, 검토 및 승인",
    outputs: "캠페인 브리프, 검토 의견, 게시 계획",
  },
  instagram: {
    label: "인스타그램 담당",
    icon: "📸",
    duty: "피드·캐러셀·릴스 중 지정된 형식 기획",
    outputs: "훅, 캡션, 컷 또는 슬라이드 구성, CTA",
  },
  youtube_long: {
    label: "유튜브 롱폼 담당",
    icon: "🎥",
    duty: "매물 투어·동네 소개·시장 콘텐츠 기획",
    outputs: "제목 후보, 썸네일 문구, 챕터, 스크립트, 촬영 목록, 설명란",
  },
  youtube_shorts: {
    label: "유튜브 쇼츠 담당",
    icon: "⚡",
    duty: "단독 쇼츠 기획 또는 승인된 롱폼에서 파생 제작",
    outputs: "오프닝 훅, 세로 컷 구성, 화면 자막, 제목, 인·아웃 지점",
  },
};
export const ROLES: Role[] = ["manager", "instagram", "youtube_long", "youtube_shorts"];

export interface FieldDef {
  key: string;
  label: string;
  multiline?: boolean;
  required?: boolean;
  placeholder?: string;
}

export const CHANNEL_META: Record<
  Channel,
  { label: string; role: Role; formats: string[]; fields: FieldDef[]; domains: string[]; platform: string }
> = {
  instagram: {
    label: "Instagram",
    role: "instagram",
    platform: "Instagram",
    formats: ["피드", "캐러셀", "릴스"],
    domains: ["instagram.com"],
    fields: [
      { key: "hook", label: "훅", required: true, placeholder: "첫 줄/첫 컷에서 멈추게 할 문장" },
      { key: "caption", label: "캡션", multiline: true, required: true },
      { key: "structure", label: "컷 또는 슬라이드 구성", multiline: true, required: true, placeholder: "1. …\n2. …" },
      { key: "cta", label: "CTA", required: true },
    ],
  },
  youtube_long: {
    label: "YouTube Long",
    role: "youtube_long",
    platform: "YouTube",
    formats: ["매물 투어", "동네 소개", "시장 콘텐츠"],
    domains: ["youtube.com", "youtu.be"],
    fields: [
      { key: "titles", label: "제목 후보", multiline: true, required: true },
      { key: "thumbnail", label: "썸네일 문구", required: true },
      { key: "chapters", label: "챕터", multiline: true, required: true, placeholder: "00:00 인트로\n01:20 …" },
      { key: "script", label: "스크립트", multiline: true, required: true },
      { key: "shotlist", label: "촬영 목록", multiline: true, required: true },
      { key: "description", label: "설명란", multiline: true, required: true },
    ],
  },
  youtube_shorts: {
    label: "YouTube Shorts",
    role: "youtube_shorts",
    platform: "YouTube",
    formats: ["단독 쇼츠", "롱폼 파생"],
    domains: ["youtube.com", "youtu.be"],
    fields: [
      { key: "hook", label: "오프닝 훅", required: true },
      { key: "cuts", label: "세로 컷 구성", multiline: true, required: true },
      { key: "captions", label: "화면 자막", multiline: true, required: true },
      { key: "title", label: "제목", required: true },
      { key: "inout", label: "원본 인·아웃 지점 (타임코드가 있을 때)", placeholder: "03:12 → 03:41" },
    ],
  },
};
export const CHANNELS: Channel[] = ["instagram", "youtube_long", "youtube_shorts"];

export const STATUS_META: Record<TaskStatus, { label: string; tone: string }> = {
  QUEUED: { label: "대기", tone: "neutral" },
  DRAFTING: { label: "작성 중", tone: "work" },
  IN_REVIEW: { label: "검토 중", tone: "review" },
  CHANGES_REQUESTED: { label: "수정 요청", tone: "warn" },
  APPROVED: { label: "승인됨", tone: "ok" },
  PLANNED: { label: "게시 예정", tone: "plan" },
  PUBLISHED: { label: "게시 기록 완료", tone: "done" },
  CANCELED: { label: "취소", tone: "neutral" },
};
export const RUN_META: Record<RunStatus, { label: string; tone: string }> = {
  QUEUED: { label: "AI 대기", tone: "neutral" },
  RUNNING: { label: "AI 실행 중", tone: "work" },
  SUCCEEDED: { label: "AI 완료", tone: "ok" },
  FAILED: { label: "AI 실패", tone: "bad" },
  CANCELED: { label: "AI 취소", tone: "neutral" },
};
export const CAMPAIGN_TYPE_META: Record<CampaignType, string> = {
  listing: "매물 소개",
  neighborhood: "동네 소개",
  market: "시장 업데이트",
  company: "회사 소식",
};
export const LANG_META: Record<Lang, string> = { EN: "EN", KO: "KO", BOTH: "EN·KO" };

/** 승인 전에 매니저가 확인해야 하는 항목 (회사 내부 정책에 맞춰 수정) */
export const REVIEW_CHECKLIST: { key: string; label: string }[] = [
  { key: "sources", label: "출처·확인일이 있는 팩트만 사용" },
  { key: "rights", label: "사진·영상 공개 권한 확인" },
  { key: "ad_copy", label: "광고 문구 체크 항목 (과장·보장 표현 없음)" },
  { key: "freshness", label: "매물 정보 최신성 확인" },
  { key: "contact_cta", label: "연락처와 CTA 확인" },
];

export const UNVERIFIED_MARK = "[확인 필요";

// ---------- 데이터 타입 ----------

export interface Workspace {
  id: string;
  name: string;
  timezone: string;
  defaultLang: Lang;
}
export interface Member {
  id: string;
  workspaceId: string;
  name: string;
  role: Role;
  active: boolean;
}
export interface AgentProfile {
  id: string;
  workspaceId: string;
  role: Role;
  instructionVersion: number;
  instructions: string;
  active: boolean;
}
export interface Fact {
  key: string;
  label: string;
  value: string;
  source: string;
  checkedAt: string | null;
  status: FactStatus;
  /** 공개 문안에 쓸 수 있는 팩트인지 (연락처·미공개 거래 자료는 false → 모델 입력에서도 제외) */
  public: boolean;
}
export interface BriefVersion {
  id: string;
  workspaceId: string;
  campaignId: string;
  version: number;
  goal: string;
  target: string;
  language: Lang;
  cta: string;
  references: string;
  channels: Channel[];
  facts: Fact[];
  createdBy: string;
  createdAt: string;
}
export interface Campaign {
  id: string;
  workspaceId: string;
  type: CampaignType;
  name: string;
  dueAt: string;
  managerId: string;
  currentBriefVersionId: string;
  confirmedBriefVersionId: string | null;
  createdAt: string;
}
export interface Task {
  id: string;
  workspaceId: string;
  campaignId: string;
  title?: string;
  channel: Channel;
  format: string;
  assigneeRole: Role;
  assigneeId: string | null;
  dueAt: string;
  status: TaskStatus;
  currentVersionId: string | null;
  submittedVersionId: string | null;
  approvedVersionId: string | null;
  sourceTaskId: string | null;
  sourceVersionId: string | null;
  lockVersion: number;
  flags: string[];
  createdAt: string;
}
export type Author = { kind: "human"; id: string } | { kind: "agent"; role: Role; appliedBy: string };
export interface DraftVersion {
  id: string;
  workspaceId: string;
  taskId: string;
  number: number;
  briefVersionId: string;
  channel: Channel;
  format: string;
  schemaVersion: number;
  content: Record<string, string>;
  assetIds: string[];
  author: Author;
  createdAt: string;
}
export type Decision = "CHANGES_REQUESTED" | "APPROVED" | "REVOKED";
export interface Review {
  id: string;
  workspaceId: string;
  taskId: string;
  versionId: string;
  reviewerId: string;
  decision: Decision;
  reason: string;
  checklist: Record<string, boolean>;
  decidedAt: string;
}
export interface Asset {
  id: string;
  workspaceId: string;
  kind: "image" | "video" | "doc" | "link";
  title: string;
  url: string;
  rights: Rights;
  reachable: boolean;
  note: string;
  campaignIds: string[];
  createdAt: string;
}
export interface Publication {
  id: string;
  workspaceId: string;
  taskId: string;
  versionId: string;
  platform: string;
  plannedAt: string;
  createdAt: string;
  canceledAt: string | null;
  cancelReason: string | null;
  publishedAt: string | null;
  recordedAt: string | null;
  url: string | null;
}
export type RunPurpose = "brief_summary" | "channel_draft";
export interface AgentRun {
  id: string;
  workspaceId: string;
  purpose: RunPurpose;
  role: Role;
  targetType: "campaign" | "task";
  targetId: string;
  inputBriefVersionId: string;
  inputDraftVersionId: string | null;
  inputLockVersion: number | null;
  idempotencyKey: string;
  requestedBy: string;
  status: RunStatus;
  attempts: number;
  attemptLog: { at: string; worker: string; outcome: string }[];
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  nextAttemptAt: string | null;
  resultSummary: string | null;
  error: string | null;
  createdAt: string;
}
export interface Candidate {
  id: string;
  workspaceId: string;
  runId: string;
  idempotencyKey: string;
  kind: RunPurpose;
  targetId: string;
  content: Record<string, string>;
  stale: boolean;
  staleReason: string | null;
  appliedAt: string | null;
  appliedBy: string | null;
  createdAt: string;
}
export interface ActivityEvent {
  id: string;
  workspaceId: string;
  actorKind: "human" | "agent" | "system";
  actorId: string;
  targetType: string;
  targetId: string;
  event: string;
  summary: string;
  at: string;
}
export interface State {
  schema: 1;
  seq: number;
  workspace: Workspace;
  members: Member[];
  agentProfiles: AgentProfile[];
  campaigns: Campaign[];
  briefVersions: BriefVersion[];
  tasks: Task[];
  drafts: DraftVersion[];
  reviews: Review[];
  assets: Asset[];
  publications: Publication[];
  runs: AgentRun[];
  candidates: Candidate[];
  events: ActivityEvent[];
  mockMode: MockMode;
}

export type Result<T = undefined> =
  | { ok: true; state: State; value: T }
  | { ok: false; code: 403 | 404 | 409 | 422; message: string };

// ---------- 내부 도우미 ----------

const fail = (code: 403 | 404 | 409 | 422, message: string): { ok: false; code: 403 | 404 | 409 | 422; message: string } => ({
  ok: false,
  code,
  message,
});
const done = <T>(state: State, value: T): Result<T> => ({ ok: true, state, value });
const clone = (s: State): State => JSON.parse(JSON.stringify(s)) as State;

function nextId(s: State, prefix: string): string {
  s.seq += 1;
  return `${prefix}_${s.seq.toString(36)}`;
}

function log(
  s: State,
  actor: { kind: ActivityEvent["actorKind"]; id: string },
  targetType: string,
  targetId: string,
  event: string,
  summary: string,
  now: string,
) {
  s.events.unshift({
    id: nextId(s, "ev"),
    workspaceId: s.workspace.id,
    actorKind: actor.kind,
    actorId: actor.id,
    targetType,
    targetId,
    event,
    summary,
    at: now,
  });
  if (s.events.length > 400) s.events.length = 400;
}

/** 세션 사용자 확인 — 클라이언트가 보낸 역할이 아니라 멤버십 레코드로 판단 */
function actorOf(s: State, actorId: string): Member | null {
  const m = s.members.find((x) => x.id === actorId && x.workspaceId === s.workspace.id && x.active);
  return m ?? null;
}
function requireManager(s: State, actorId: string) {
  const m = actorOf(s, actorId);
  if (!m) return fail(403, "워크스페이스 멤버가 아닙니다. (AI 프로필은 결정할 수 없습니다)");
  if (m.role !== "manager") return fail(403, "매니저 권한이 필요합니다.");
  return m;
}

export const isManager = (s: State, actorId: string) => actorOf(s, actorId)?.role === "manager";

export function briefOf(s: State, id: string | null | undefined) {
  return s.briefVersions.find((b) => b.id === id) ?? null;
}
export function currentBrief(s: State, c: Campaign) {
  return briefOf(s, c.currentBriefVersionId);
}
export function draftOf(s: State, id: string | null | undefined) {
  return s.drafts.find((d) => d.id === id) ?? null;
}
export function versionsOf(s: State, taskId: string) {
  return s.drafts.filter((d) => d.taskId === taskId).sort((a, b) => b.number - a.number);
}
export function activePlan(s: State, taskId: string) {
  return s.publications.find((p) => p.taskId === taskId && !p.canceledAt) ?? null;
}

function cancelActivePlan(s: State, taskId: string, reason: string, now: string) {
  const plan = s.publications.find((p) => p.taskId === taskId && !p.canceledAt && !p.publishedAt);
  if (plan) {
    plan.canceledAt = now;
    plan.cancelReason = reason;
  }
  return plan ?? null;
}

const EDITABLE: TaskStatus[] = ["QUEUED", "DRAFTING", "CHANGES_REQUESTED"];
export const isEditableStatus = (st: TaskStatus) => EDITABLE.includes(st);

// ---------- 읽기 권한 ----------

/** 이 사용자가 볼 수 있는 작업 목록 (매니저 전체, 담당자는 자기 채널) */
export function visibleTasks(s: State, actorId: string): Task[] {
  const m = actorOf(s, actorId);
  if (!m) return [];
  const mine = s.tasks.filter((t) => t.workspaceId === s.workspace.id);
  if (m.role === "manager") return mine;
  return mine.filter((t) => t.assigneeRole === m.role);
}

/** 작업 열람 가능 여부. 쇼츠 담당은 연결된 원본 롱폼을 읽기 전용으로 볼 수 있다. */
export function canReadTask(s: State, actorId: string, taskId: string): "edit" | "read" | null {
  const m = actorOf(s, actorId);
  const t = s.tasks.find((x) => x.id === taskId && x.workspaceId === s.workspace.id);
  if (!m || !t) return null;
  if (m.role === "manager" || t.assigneeRole === m.role) return t.status === "CANCELED" ? "read" : "edit";
  const linked = s.tasks.some(
    (x) => x.sourceTaskId === t.id && x.assigneeRole === m.role && x.workspaceId === s.workspace.id,
  );
  return linked ? "read" : null;
}

export function canReadCampaign(s: State, actorId: string, campaignId: string) {
  const m = actorOf(s, actorId);
  if (!m) return false;
  if (m.role === "manager") return s.campaigns.some((c) => c.id === campaignId && c.workspaceId === s.workspace.id);
  return visibleTasks(s, actorId).some((t) => t.campaignId === campaignId);
}

// ---------- 캠페인 / 브리프 ----------

export interface BriefInput {
  goal: string;
  target: string;
  language: Lang;
  cta: string;
  references: string;
  channels: Channel[];
  facts: Fact[];
}

export function createCampaign(
  s0: State,
  actorId: string,
  input: { type: CampaignType; name: string; dueAt: string } & BriefInput,
  now: string,
): Result<string> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  if (!input.name.trim()) return fail(422, "캠페인 이름을 입력하세요.");
  if (!input.dueAt) return fail(422, "마감일을 입력하세요.");
  const s = clone(s0);
  const cid = nextId(s, "cmp");
  const bid = nextId(s, "brf");
  s.briefVersions.push({
    id: bid,
    workspaceId: s.workspace.id,
    campaignId: cid,
    version: 1,
    goal: input.goal,
    target: input.target,
    language: input.language,
    cta: input.cta,
    references: input.references,
    channels: input.channels,
    facts: input.facts,
    createdBy: actorId,
    createdAt: now,
  });
  s.campaigns.unshift({
    id: cid,
    workspaceId: s.workspace.id,
    type: input.type,
    name: input.name.trim(),
    dueAt: input.dueAt,
    managerId: actorId,
    currentBriefVersionId: bid,
    confirmedBriefVersionId: null,
    createdAt: now,
  });
  log(s, { kind: "human", id: actorId }, "campaign", cid, "campaign.created", `캠페인 ‘${input.name}’ 생성`, now);
  return done(s, cid);
}

const publicFactSig = (b: BriefVersion) =>
  JSON.stringify({
    facts: b.facts.filter((f) => f.public).map((f) => [f.key, f.value, f.status]),
    cta: b.cta,
    language: b.language,
  });

/** 브리프 새 버전 저장. 확정된 캠페인의 공개 팩트가 바뀌면 같은 처리에서 승인·일정을 되돌린다. */
export function saveBriefVersion(
  s0: State,
  actorId: string,
  campaignId: string,
  input: BriefInput,
  now: string,
): Result<{ briefVersionId: string; affected: string[] }> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const c0 = s0.campaigns.find((c) => c.id === campaignId && c.workspaceId === s0.workspace.id);
  if (!c0) return fail(404, "캠페인을 찾을 수 없습니다.");
  const s = clone(s0);
  const c = s.campaigns.find((x) => x.id === campaignId)!;
  const prev = currentBrief(s, c)!;
  const bid = nextId(s, "brf");
  const next: BriefVersion = {
    ...input,
    id: bid,
    workspaceId: s.workspace.id,
    campaignId,
    version: prev.version + 1,
    createdBy: actorId,
    createdAt: now,
  };
  s.briefVersions.push(next);
  c.currentBriefVersionId = bid;
  log(s, { kind: "human", id: actorId }, "campaign", c.id, "brief.versioned", `브리프 v${next.version} 저장`, now);

  const affected: string[] = [];
  if (c.confirmedBriefVersionId && publicFactSig(prev) !== publicFactSig(next)) {
    c.confirmedBriefVersionId = bid;
    for (const t of s.tasks.filter((x) => x.campaignId === c.id)) {
      if (t.status === "APPROVED" || t.status === "PLANNED" || t.status === "IN_REVIEW") {
        sendBackToReview(s, t, "브리프의 공개 팩트·CTA가 변경되어 재검토가 필요합니다.", now, { kind: "system", id: "brief" });
        affected.push(t.id);
      } else if (t.status === "PUBLISHED") {
        flag(t, "브리프 변경 — 이미 게시된 콘텐츠 확인 필요");
        affected.push(t.id);
      } else if (t.currentVersionId) {
        flag(t, `브리프 v${next.version} 반영 필요`);
      }
    }
  } else if (c.confirmedBriefVersionId) {
    c.confirmedBriefVersionId = bid;
  }
  return done(s, { briefVersionId: bid, affected });
}

function flag(t: Task, text: string) {
  if (!t.flags.includes(text)) t.flags.push(text);
}

/**
 * 승인본을 재검토 대상으로 돌린다 (활성 게시 계획 취소 포함).
 * 이 작업에서 파생된, 아직 게시 전인 쇼츠에도 같은 처리를 연쇄 적용한다.
 */
function sendBackToReview(
  s: State,
  t: Task,
  reason: string,
  now: string,
  actor: { kind: ActivityEvent["actorKind"]; id: string },
) {
  const plan = cancelActivePlan(s, t.id, reason, now);
  if (t.approvedVersionId) {
    s.reviews.push({
      id: nextId(s, "rev"),
      workspaceId: s.workspace.id,
      taskId: t.id,
      versionId: t.approvedVersionId,
      reviewerId: actor.id,
      decision: "REVOKED",
      reason,
      checklist: {},
      decidedAt: now,
    });
  }
  t.status = "CHANGES_REQUESTED";
  t.approvedVersionId = null;
  t.submittedVersionId = null;
  t.lockVersion += 1;
  flag(t, reason);
  log(
    s,
    actor,
    "task",
    t.id,
    "task.sent_back",
    `${CHANNEL_META[t.channel].label} 재검토로 전환${plan ? " · 게시 계획 취소" : ""} — ${reason}`,
    now,
  );
  for (const child of s.tasks.filter((x) => x.sourceTaskId === t.id && x.status !== "CANCELED")) {
    if (child.status === "PUBLISHED") {
      flag(child, "원본 롱폼 승인 변경 — 게시된 쇼츠 확인 필요");
    } else if (child.status !== "QUEUED" || child.currentVersionId) {
      sendBackToReview(s, child, "원본 롱폼이 재검토에 들어갔습니다.", now, { kind: "system", id: "cascade" });
    } else {
      flag(child, "원본 롱폼이 재검토에 들어갔습니다.");
    }
  }
}

/** 브리프 확정 → 선택한 채널마다 작업 생성. 재시도해도 같은 채널 작업은 중복 생성하지 않는다. */
export function confirmBrief(s0: State, actorId: string, campaignId: string, now: string): Result<string[]> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const c0 = s0.campaigns.find((c) => c.id === campaignId && c.workspaceId === s0.workspace.id);
  if (!c0) return fail(404, "캠페인을 찾을 수 없습니다.");
  const s = clone(s0);
  const c = s.campaigns.find((x) => x.id === campaignId)!;
  const brief = currentBrief(s, c)!;
  if (brief.channels.length === 0) return fail(422, "채널을 하나 이상 선택하세요.");
  c.confirmedBriefVersionId = brief.id;
  const created: string[] = [];
  for (const ch of brief.channels) {
    const id = ensureChannelTask(s, c, ch, now);
    if (id) created.push(id);
  }
  log(
    s,
    { kind: "human", id: actorId },
    "campaign",
    c.id,
    "brief.confirmed",
    `브리프 v${brief.version} 확정 · 새 작업 ${created.length}개`,
    now,
  );
  return done(s, created);
}

function ensureChannelTask(s: State, c: Campaign, ch: Channel, now: string): string | null {
  const exists = s.tasks.some((t) => t.campaignId === c.id && t.channel === ch && !t.sourceTaskId);
  if (exists) return null;
  const role = CHANNEL_META[ch].role;
  const assignee = s.members.find((m) => m.role === role && m.active && m.workspaceId === s.workspace.id);
  const due = new Date(new Date(c.dueAt).getTime() - (ch === "youtube_long" ? 2 : 1) * 86400000);
  const id = nextId(s, "tsk");
  s.tasks.push({
    id,
    workspaceId: s.workspace.id,
    campaignId: c.id,
    channel: ch,
    format: defaultFormat(c.type, ch),
    assigneeRole: role,
    assigneeId: assignee?.id ?? null,
    dueAt: due.toISOString(),
    status: "QUEUED",
    currentVersionId: null,
    submittedVersionId: null,
    approvedVersionId: null,
    sourceTaskId: null,
    sourceVersionId: null,
    lockVersion: 0,
    flags: [],
    createdAt: now,
  });
  return id;
}

function defaultFormat(type: CampaignType, ch: Channel) {
  if (ch === "instagram") return type === "listing" ? "캐러셀" : "릴스";
  if (ch === "youtube_long") return type === "listing" ? "매물 투어" : type === "neighborhood" ? "동네 소개" : "시장 콘텐츠";
  return "단독 쇼츠";
}

/** 확정 후 채널 작업을 추가 배정 (이미 있으면 그대로) */
export function addChannelTask(s0: State, actorId: string, campaignId: string, ch: Channel, now: string): Result<string | null> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const s = clone(s0);
  const c = s.campaigns.find((x) => x.id === campaignId && x.workspaceId === s.workspace.id);
  if (!c) return fail(404, "캠페인을 찾을 수 없습니다.");
  if (!c.confirmedBriefVersionId) return fail(422, "브리프를 먼저 확정하세요.");
  const id = ensureChannelTask(s, c, ch, now);
  if (id) log(s, { kind: "human", id: actorId }, "task", id, "task.assigned", `${CHANNEL_META[ch].label} 작업 배정`, now);
  return done(s, id);
}

/** 승인된 롱폼에서 쇼츠 파생 작업을 만든다. 원본 작업 ID와 승인 버전 ID를 보존한다. */
export function deriveShorts(s0: State, actorId: string, longTaskId: string, now: string): Result<string> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const src0 = s0.tasks.find((t) => t.id === longTaskId && t.workspaceId === s0.workspace.id);
  if (!src0) return fail(404, "작업을 찾을 수 없습니다.");
  if (src0.channel !== "youtube_long") return fail(422, "롱폼 작업에서만 쇼츠를 파생할 수 있습니다.");
  if (!src0.approvedVersionId) return fail(422, "승인된 롱폼 버전이 있어야 파생할 수 있습니다.");
  const s = clone(s0);
  const src = s.tasks.find((t) => t.id === longTaskId)!;
  const assignee = s.members.find((x) => x.role === "youtube_shorts" && x.active);
  const id = nextId(s, "tsk");
  const n = s.tasks.filter((t) => t.sourceTaskId === src.id).length + 1;
  s.tasks.push({
    id,
    workspaceId: s.workspace.id,
    campaignId: src.campaignId,
    channel: "youtube_shorts",
    format: `롱폼 파생 #${n}`,
    assigneeRole: "youtube_shorts",
    assigneeId: assignee?.id ?? null,
    dueAt: src.dueAt,
    status: "QUEUED",
    currentVersionId: null,
    submittedVersionId: null,
    approvedVersionId: null,
    sourceTaskId: src.id,
    sourceVersionId: src.approvedVersionId,
    lockVersion: 0,
    flags: [],
    createdAt: now,
  });
  const v = draftOf(s, src.approvedVersionId);
  log(s, { kind: "human", id: actorId }, "task", id, "task.derived", `롱폼 v${v?.number ?? "?"} 승인본에서 쇼츠 파생`, now);
  return done(s, id);
}

// ---------- 작업 편집 / 제출 ----------

function requireEditor(s: State, actorId: string, taskId: string) {
  const t = s.tasks.find((x) => x.id === taskId && x.workspaceId === s.workspace.id);
  const access = canReadTask(s, actorId, taskId);
  if (!t || !access) return fail(404, "작업을 찾을 수 없습니다.");
  if (access !== "edit") return fail(403, "읽기 전용 작업입니다.");
  return t;
}

export function validateContent(ch: Channel, content: Record<string, string>): string[] {
  return CHANNEL_META[ch].fields
    .filter((f) => f.required && !(content[f.key] ?? "").trim())
    .map((f) => `${f.label}이(가) 비어 있습니다.`);
}

export function saveDraft(
  s0: State,
  actorId: string,
  taskId: string,
  input: { expectedLock: number; content: Record<string, string>; assetIds: string[]; format: string },
  now: string,
): Result<string> {
  const t0 = requireEditor(s0, actorId, taskId);
  if ("ok" in t0) return t0;
  if (!isEditableStatus(t0.status)) return fail(409, `‘${STATUS_META[t0.status].label}’ 상태에서는 편집할 수 없습니다.`);
  if (t0.lockVersion !== input.expectedLock)
    return fail(409, "다른 곳에서 먼저 저장된 변경이 있습니다. 최신 버전을 확인한 뒤 다시 저장하세요.");
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === taskId)!;
  const c = s.campaigns.find((x) => x.id === t.campaignId)!;
  const prev = draftOf(s, t.currentVersionId);
  const id = nextId(s, "ver");
  const known: Record<string, string> = {};
  for (const f of CHANNEL_META[t.channel].fields) known[f.key] = input.content[f.key] ?? "";
  s.drafts.push({
    id,
    workspaceId: s.workspace.id,
    taskId,
    number: (prev?.number ?? 0) + 1,
    briefVersionId: c.currentBriefVersionId,
    channel: t.channel,
    format: input.format,
    schemaVersion: CONTENT_SCHEMA_VERSION,
    content: known,
    assetIds: input.assetIds,
    author: { kind: "human", id: actorId },
    createdAt: now,
  });
  t.format = input.format;
  t.currentVersionId = id;
  if (t.status === "QUEUED") t.status = "DRAFTING";
  t.lockVersion += 1;
  t.flags = t.flags.filter((f) => !f.startsWith("브리프 v"));
  log(s, { kind: "human", id: actorId }, "task", t.id, "draft.saved", `v${(prev?.number ?? 0) + 1} 저장`, now);
  return done(s, id);
}

export function submitForReview(
  s0: State,
  actorId: string,
  taskId: string,
  input: { expectedLock: number },
  now: string,
): Result<string> {
  const t0 = requireEditor(s0, actorId, taskId);
  if ("ok" in t0) return t0;
  if (t0.status !== "DRAFTING" && t0.status !== "CHANGES_REQUESTED")
    return fail(409, `‘${STATUS_META[t0.status].label}’ 상태에서는 제출할 수 없습니다.`);
  if (t0.lockVersion !== input.expectedLock) return fail(409, "작업이 그 사이 변경되었습니다. 최신 버전을 확인하세요.");
  const v = draftOf(s0, t0.currentVersionId);
  if (!v) return fail(422, "저장된 버전이 없습니다. 먼저 저장하세요.");
  const lastDecided = s0.reviews.filter((r) => r.taskId === taskId).at(-1);
  if (lastDecided && lastDecided.versionId === v.id && lastDecided.decision === "CHANGES_REQUESTED")
    return fail(422, "수정 요청을 받은 버전입니다. 수정한 새 버전을 저장한 뒤 제출하세요.");
  const errors = validateContent(t0.channel, v.content);
  if (errors.length) return fail(422, errors.join(" "));
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === taskId)!;
  const wasRevision = t.status === "CHANGES_REQUESTED";
  t.status = "IN_REVIEW";
  t.submittedVersionId = v.id;
  t.lockVersion += 1;
  log(s, { kind: "human", id: actorId }, "task", t.id, "task.submitted", `v${v.number} ${wasRevision ? "수정본 제출" : "검토 요청"}`, now);
  return done(s, v.id);
}

// ---------- 검토 / 승인 ----------

/** 승인을 막는 사유 (자료 권리 미확인, 확인 필요 팩트 사용 등) */
export function approvalBlockers(s: State, taskId: string, versionId: string): string[] {
  const t = s.tasks.find((x) => x.id === taskId);
  const v = draftOf(s, versionId);
  if (!t || !v) return ["버전을 찾을 수 없습니다."];
  const out: string[] = [];
  const text = Object.values(v.content).join("\n");
  if (text.includes(UNVERIFIED_MARK)) out.push("본문에 ‘확인 필요’ 표시가 남아 있습니다.");
  const c = s.campaigns.find((x) => x.id === t.campaignId);
  const brief = c ? currentBrief(s, c) : null;
  if (brief) {
    for (const f of brief.facts.filter((x) => x.public)) {
      if (!f.value.trim()) out.push(`매물 팩트 누락: ${f.label}`);
      else if (f.status !== "verified" && f.value && text.includes(f.value))
        out.push(`확인되지 않은 팩트를 사용: ${f.label}`);
    }
  }
  for (const aid of v.assetIds) {
    const a = s.assets.find((x) => x.id === aid);
    if (!a) out.push("첨부 자료가 없습니다.");
    else if (a.rights !== "confirmed") out.push(`자료 공개 권한 미확인: ${a.title}`);
    else if (!a.reachable) out.push(`원본 접근 불가: ${a.title}`);
  }
  if (t.sourceTaskId && !s.tasks.find((x) => x.id === t.sourceTaskId)?.approvedVersionId)
    out.push("원본 롱폼이 승인 상태가 아닙니다.");
  return out;
}

export function reviewTask(
  s0: State,
  actorId: string,
  taskId: string,
  input: { versionId: string; decision: "APPROVED" | "CHANGES_REQUESTED"; reason: string; checklist: Record<string, boolean> },
  now: string,
): Result<string> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const t0 = s0.tasks.find((x) => x.id === taskId && x.workspaceId === s0.workspace.id);
  if (!t0) return fail(404, "작업을 찾을 수 없습니다.");
  if (t0.status !== "IN_REVIEW") return fail(409, "검토 중인 작업이 아닙니다.");
  if (t0.submittedVersionId !== input.versionId) return fail(409, "제출된 버전이 바뀌었습니다. 최신 제출본을 다시 확인하세요.");
  if (s0.reviews.some((r) => r.versionId === input.versionId && r.decision !== "REVOKED"))
    return fail(409, "이 제출본에는 이미 결정이 있습니다.");
  if (input.decision === "CHANGES_REQUESTED" && !input.reason.trim()) return fail(422, "수정 요청 사유를 입력하세요.");
  if (input.decision === "APPROVED") {
    const missing = REVIEW_CHECKLIST.filter((c) => !input.checklist[c.key]);
    if (missing.length) return fail(422, `확인 항목이 남았습니다: ${missing.map((x) => x.label).join(", ")}`);
    const blockers = approvalBlockers(s0, taskId, input.versionId);
    if (blockers.length) return fail(422, blockers.join(" / "));
  }
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === taskId)!;
  const v = draftOf(s, input.versionId)!;
  s.reviews.push({
    id: nextId(s, "rev"),
    workspaceId: s.workspace.id,
    taskId,
    versionId: input.versionId,
    reviewerId: actorId,
    decision: input.decision,
    reason: input.reason.trim(),
    checklist: input.checklist,
    decidedAt: now,
  });
  t.lockVersion += 1;
  if (input.decision === "APPROVED") {
    t.status = "APPROVED";
    t.approvedVersionId = v.id;
    t.flags = [];
  } else {
    t.status = "CHANGES_REQUESTED";
  }
  t.submittedVersionId = null;
  log(
    s,
    { kind: "human", id: actorId },
    "task",
    t.id,
    input.decision === "APPROVED" ? "review.approved" : "review.changes_requested",
    input.decision === "APPROVED" ? `v${v.number} 승인` : `v${v.number} 수정 요청 — ${input.reason.trim()}`,
    now,
  );
  return done(s, v.id);
}

export function revokeApproval(s0: State, actorId: string, taskId: string, reason: string, now: string): Result {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const t0 = s0.tasks.find((x) => x.id === taskId && x.workspaceId === s0.workspace.id);
  if (!t0) return fail(404, "작업을 찾을 수 없습니다.");
  if (t0.status !== "APPROVED" && t0.status !== "PLANNED") return fail(409, "승인된(게시 전) 작업만 승인을 취소할 수 있습니다.");
  if (!reason.trim()) return fail(422, "승인 취소 사유를 입력하세요.");
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === taskId)!;
  sendBackToReview(s, t, `승인 취소: ${reason.trim()}`, now, { kind: "human", id: actorId });
  return done(s, undefined);
}

// ---------- 게시 계획 / 기록 ----------

export function taskDisplayTitle(s: State, task: Task) {
  return task.title ?? s.campaigns.find(campaign => campaign.id === task.campaignId)?.name ?? "캠페인 업무";
}

export function canChangeTaskSchedule(status: TaskStatus) {
  return isEditableStatus(status) || status === "IN_REVIEW";
}

export function changeTaskDeadline(s: State, actorId: string, taskId: string, version: number, dueAt: string, now: string): Result {
  return editScheduledTask(s, actorId, taskId, version, { dueAt }, now);
}

export function editScheduledTask(
  s0: State, actorId: string, taskId: string, version: number,
  update: { title?: string; dueAt: string }, now: string,
): Result {
  const manager = requireManager(s0, actorId);
  if ("ok" in manager) return manager;
  const task = s0.tasks.find(item => item.id === taskId && item.workspaceId === s0.workspace.id);
  if (!task) return fail(404,"작업을 찾을 수 없습니다.");
  if (task.lockVersion !== version || !canChangeTaskSchedule(task.status)) return fail(409,"작업 상태가 변경됐어요. 최신 일정을 확인해 주세요.");
  if (!Number.isFinite(Date.parse(update.dueAt))) return fail(422,"마감일을 확인해 주세요.");
  const title = update.title?.trim();
  if (title !== undefined && (!title || title.length > 160)) return fail(422,"업무 제목을 확인해 주세요.");
  const s = clone(s0);
  const updated = s.tasks.find(item => item.id === taskId)!;
  if (title !== undefined) updated.title = title;
  updated.dueAt = update.dueAt;
  updated.lockVersion++;
  log(s,{kind:"human",id:actorId},"task",taskId,"task.deadline.changed",title === undefined ? "업무 마감일 변경" : "업무 제목 및 일정 변경",now);
  return done(s,undefined);
}

export function cancelScheduledTask(s0: State, actorId: string, taskId: string, version: number, now: string, fromQueue = false): Result<Task> {
  const manager = requireManager(s0, actorId);
  if ("ok" in manager) return manager;
  const task = s0.tasks.find(item => item.id === taskId && item.workspaceId === s0.workspace.id);
  if (!task) return fail(404,"작업을 찾을 수 없습니다.");
  if (task.lockVersion !== version || (fromQueue ? task.status === "CANCELED" || task.status === "PUBLISHED" : !canChangeTaskSchedule(task.status))) {
    return fail(409,"작업 상태가 변경됐어요. 최신 일정을 확인해 주세요.");
  }
  const s = clone(s0);
  const updated = s.tasks.find(item => item.id === taskId)!;
  updated.status = "CANCELED";
  updated.lockVersion++;
  cancelActivePlan(s, taskId, "업무 취소", now);
  for (const run of s.runs) {
    if (run.targetType === "task" && run.targetId === taskId && (run.status === "QUEUED" || run.status === "RUNNING")) {
      run.status = "CANCELED";
      run.leaseOwner = null;
      run.leaseExpiresAt = null;
    }
  }
  log(s,{kind:"human",id:actorId},"task",taskId,"task.canceled","업무 취소",now);
  return done(s,task);
}

export function restoreScheduledTask(s0: State, actorId: string, id: string, version: number, status: TaskStatus, now: string): Result {
  const manager = requireManager(s0, actorId);
  if ("ok" in manager) return manager;
  const task = s0.tasks.find(item => item.id === id && item.workspaceId === s0.workspace.id);
  if (!task) return fail(404, "업무를 찾을 수 없어요.");
  if (task.status !== "CANCELED" || task.lockVersion !== version || status === "CANCELED" || status === "PUBLISHED") {
    return fail(409, "업무가 이미 변경됐어요. 새로고침해 주세요.");
  }
  const s = clone(s0);
  const restored = s.tasks.find(item => item.id === id)!;
  restored.status = status === "DRAFTING" ? "QUEUED" : status;
  if (status === "PLANNED") {
    const plan = s.publications.findLast(item => item.taskId === id && item.cancelReason === "업무 취소");
    if (!plan) return fail(409, "기존 게시 일정을 찾을 수 없어요.");
    plan.canceledAt = null;
    plan.cancelReason = null;
  }
  restored.lockVersion++;
  log(s, {kind:"human",id:actorId}, "task", id, "task.restored", "취소한 업무 복원", now);
  return done(s,undefined);
}

export function planPublication(
  s0: State,
  actorId: string,
  taskId: string,
  input: { versionId: string; plannedAt: string },
  now: string,
): Result<string> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const t0 = s0.tasks.find((x) => x.id === taskId && x.workspaceId === s0.workspace.id);
  if (!t0) return fail(404, "작업을 찾을 수 없습니다.");
  if (t0.status !== "APPROVED" && t0.status !== "PLANNED") return fail(409, "승인된 버전만 일정에 넣을 수 있습니다.");
  if (t0.approvedVersionId !== input.versionId) return fail(409, "현재 승인 버전과 계획 버전이 다릅니다.");
  if (!input.plannedAt || Number.isNaN(Date.parse(input.plannedAt))) return fail(422, "게시 예정 시각을 입력하세요.");
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === taskId)!;
  const replaced = cancelActivePlan(s, taskId, "일정 변경", now);
  const id = nextId(s, "pub");
  s.publications.push({
    id,
    workspaceId: s.workspace.id,
    taskId,
    versionId: input.versionId,
    platform: CHANNEL_META[t.channel].platform,
    plannedAt: input.plannedAt,
    createdAt: now,
    canceledAt: null,
    cancelReason: null,
    publishedAt: null,
    recordedAt: null,
    url: null,
  });
  t.status = "PLANNED";
  t.lockVersion += 1;
  log(s, { kind: "human", id: actorId }, "task", t.id, replaced ? "plan.rescheduled" : "plan.created", replaced ? "게시 일정 변경" : "캘린더에 게시 예정 등록", now);
  return done(s, id);
}

export function cancelPlan(s0: State, actorId: string, taskId: string, now: string): Result {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const t0 = s0.tasks.find((x) => x.id === taskId && x.workspaceId === s0.workspace.id);
  if (!t0) return fail(404, "작업을 찾을 수 없습니다.");
  if (t0.status !== "PLANNED") return fail(409, "게시 예정 상태가 아닙니다.");
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === taskId)!;
  cancelActivePlan(s, taskId, "매니저가 일정 취소", now);
  t.status = "APPROVED";
  t.lockVersion += 1;
  log(s, { kind: "human", id: actorId }, "task", t.id, "plan.canceled", "게시 일정 취소 (승인 유지)", now);
  return done(s, undefined);
}

export function restorePublication(s0: State, actorId: string, id: string, version: number, planId: string, now: string): Result {
  const manager = requireManager(s0, actorId);
  if ("ok" in manager) return manager;
  const s = clone(s0);
  const task = s.tasks.find(item => item.id === id && item.workspaceId === s.workspace.id);
  const plan = s.publications.find(item => item.id === planId && item.taskId === id);
  if (!task || task.lockVersion !== version || task.status !== "APPROVED" || !plan?.canceledAt || activePlan(s,id)) {
    return fail(409,"업무나 게시 일정이 이미 변경됐어요.");
  }
  task.status = "PLANNED";
  task.lockVersion++;
  plan.canceledAt = null;
  plan.cancelReason = null;
  log(s,{kind:"human",id:actorId},"task",id,"plan.restored","게시 일정 복구",now);
  return done(s,undefined);
}

export function checkPublicationUrl(ch: Channel, url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return "올바른 URL이 아닙니다.";
  }
  if (u.protocol !== "https:") return "https 주소만 기록할 수 있습니다.";
  const host = u.hostname.toLowerCase();
  const ok = CHANNEL_META[ch].domains.some((d) => host === d || host.endsWith(`.${d}`));
  if (!ok) return `${CHANNEL_META[ch].label} 게시 URL은 ${CHANNEL_META[ch].domains.join(", ")} 도메인이어야 합니다.`;
  return null;
}

/** 팀이 실제 플랫폼에 수동 게시한 사실을 기록 */
export function recordPublication(
  s0: State,
  actorId: string,
  input: { workspaceId: string; taskId: string; versionId: string; url: string; publishedAt: string },
  now: string,
): Result<string> {
  // 다른 워크스페이스 레코드는 존재 여부를 드러내지 않는다
  if (input.workspaceId !== s0.workspace.id) return fail(404, "작업을 찾을 수 없습니다.");
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const t0 = s0.tasks.find((x) => x.id === input.taskId && x.workspaceId === input.workspaceId);
  if (!t0) return fail(404, "작업을 찾을 수 없습니다.");
  if (t0.status !== "PLANNED" && t0.status !== "APPROVED") return fail(409, "승인된 작업만 게시 기록을 남길 수 있습니다.");
  if (!t0.approvedVersionId || t0.approvedVersionId !== input.versionId)
    return fail(409, "승인되지 않은 버전으로는 게시 기록을 만들 수 없습니다.");
  const urlErr = checkPublicationUrl(t0.channel, input.url);
  if (urlErr) return fail(422, urlErr);
  if (!input.publishedAt || Number.isNaN(Date.parse(input.publishedAt))) return fail(422, "게시 시각을 입력하세요.");
  const s = clone(s0);
  const t = s.tasks.find((x) => x.id === input.taskId)!;
  let plan = s.publications.find((p) => p.taskId === t.id && !p.canceledAt && !p.publishedAt);
  if (!plan) {
    plan = {
      id: nextId(s, "pub"),
      workspaceId: s.workspace.id,
      taskId: t.id,
      versionId: input.versionId,
      platform: CHANNEL_META[t.channel].platform,
      plannedAt: input.publishedAt,
      createdAt: now,
      canceledAt: null,
      cancelReason: null,
      publishedAt: null,
      recordedAt: null,
      url: null,
    };
    s.publications.push(plan);
  }
  plan.publishedAt = input.publishedAt;
  plan.recordedAt = now;
  plan.url = input.url.trim();
  t.status = "PUBLISHED";
  t.lockVersion += 1;
  log(s, { kind: "human", id: actorId }, "task", t.id, "publication.recorded", `게시 기록: ${plan.url}`, now);
  return done(s, plan.id);
}

// ---------- 자료 ----------

export function createAsset(
  s0: State,
  actorId: string,
  input: { kind: Asset["kind"]; title: string; url: string; note: string; campaignId: string | null },
  now: string,
): Result<string> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  if (!input.title.trim()) return fail(422, "자료 이름을 입력하세요.");
  try {
    const u = new URL(input.url);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
  } catch {
    return fail(422, "원본 링크는 http(s) 주소여야 합니다.");
  }
  const s = clone(s0);
  const id = nextId(s, "ast");
  s.assets.unshift({
    id,
    workspaceId: s.workspace.id,
    kind: input.kind,
    title: input.title.trim(),
    url: input.url.trim(),
    rights: "unconfirmed",
    reachable: true,
    note: input.note,
    campaignIds: input.campaignId ? [input.campaignId] : [],
    createdAt: now,
  });
  log(s, { kind: "human", id: actorId }, "asset", id, "asset.created", `자료 등록: ${input.title}`, now);
  return done(s, id);
}

/** 자료 권리/접근 상태 변경. 권리가 철회되면 그 자료를 쓰는 승인본을 재검토로 돌린다. */
export function updateAsset(
  s0: State,
  actorId: string,
  assetId: string,
  patch: Partial<Pick<Asset, "rights" | "reachable" | "campaignIds" | "note">>,
  now: string,
): Result<string[]> {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const s = clone(s0);
  const a = s.assets.find((x) => x.id === assetId && x.workspaceId === s.workspace.id);
  if (!a) return fail(404, "자료를 찾을 수 없습니다.");
  const wasOk = a.rights === "confirmed" && a.reachable;
  Object.assign(a, patch);
  const affected: string[] = [];
  if (wasOk && (a.rights !== "confirmed" || !a.reachable)) {
    for (const t of s.tasks) {
      const v = draftOf(s, t.approvedVersionId);
      if (v && v.assetIds.includes(a.id) && (t.status === "APPROVED" || t.status === "PLANNED")) {
        sendBackToReview(s, t, `승인본 첨부 ‘${a.title}’의 권리/접근 상태가 변경되었습니다.`, now, { kind: "human", id: actorId });
        affected.push(t.id);
      } else if (v && v.assetIds.includes(a.id) && t.status === "PUBLISHED") {
        flag(t, `게시된 첨부 ‘${a.title}’ 권리 확인 필요`);
      }
    }
  }
  log(s, { kind: "human", id: actorId }, "asset", a.id, "asset.updated", `자료 상태 변경: ${a.title}`, now);
  return done(s, affected);
}

// ---------- 설정 ----------

export function updateMember(s0: State, actorId: string, memberId: string, patch: Partial<Pick<Member, "role" | "active" | "name">>, now: string): Result {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const s = clone(s0);
  const target = s.members.find((x) => x.id === memberId && x.workspaceId === s.workspace.id);
  if (!target) return fail(404, "사용자를 찾을 수 없습니다.");
  const managersAfter = s.members.filter((x) => (x.id === memberId ? { ...x, ...patch } : x)).filter((x) => {
    const y = x.id === memberId ? { ...x, ...patch } : x;
    return y.role === "manager" && y.active;
  });
  if (managersAfter.length === 0) return fail(422, "활성 매니저가 최소 한 명은 있어야 합니다.");
  Object.assign(target, patch);
  log(s, { kind: "human", id: actorId }, "member", target.id, "member.updated", `권한 변경: ${target.name} → ${ROLE_META[target.role].label}${target.active ? "" : " (비활성)"}`, now);
  return done(s, undefined);
}

export function updateAgentProfile(s0: State, actorId: string, role: Role, patch: { active?: boolean; instructions?: string }, now: string): Result {
  const m = requireManager(s0, actorId);
  if ("ok" in m) return m;
  const s = clone(s0);
  const p = s.agentProfiles.find((x) => x.role === role && x.workspaceId === s.workspace.id);
  if (!p) return fail(404, "에이전트 설정을 찾을 수 없습니다.");
  if (patch.instructions !== undefined && patch.instructions !== p.instructions) {
    p.instructions = patch.instructions;
    p.instructionVersion += 1;
  }
  if (patch.active !== undefined) p.active = patch.active;
  log(s, { kind: "human", id: actorId }, "agent", p.id, "agent.updated", `${ROLE_META[role].label} 에이전트 설정 v${p.instructionVersion}`, now);
  return done(s, undefined);
}

// ---------- 에이전트 실행 (큐 + 워커) ----------

export function requestAgentRun(
  s0: State,
  actorId: string,
  input: { purpose: RunPurpose; targetId: string; idempotencyKey: string },
  now: string,
): Result<{ runId: string; deduped: boolean }> {
  const existing = s0.runs.find((r) => r.idempotencyKey === input.idempotencyKey && r.workspaceId === s0.workspace.id);
  if (existing) return done(s0, { runId: existing.id, deduped: true });
  const s = clone(s0);
  let run: AgentRun;
  const base = {
    workspaceId: s.workspace.id,
    idempotencyKey: input.idempotencyKey,
    requestedBy: actorId,
    status: "QUEUED" as RunStatus,
    attempts: 0,
    attemptLog: [],
    leaseOwner: null,
    leaseExpiresAt: null,
    nextAttemptAt: null,
    resultSummary: null,
    error: null,
    createdAt: now,
  };
  if (input.purpose === "brief_summary") {
    const m = requireManager(s, actorId);
    if ("ok" in m) return m;
    const c = s.campaigns.find((x) => x.id === input.targetId && x.workspaceId === s.workspace.id);
    if (!c) return fail(404, "캠페인을 찾을 수 없습니다.");
    const p = s.agentProfiles.find((x) => x.role === "manager");
    if (!p?.active) return fail(422, "헤드 매니저 에이전트가 비활성 상태입니다.");
    run = { ...base, id: nextId(s, "run"), purpose: "brief_summary", role: "manager", targetType: "campaign", targetId: c.id, inputBriefVersionId: c.currentBriefVersionId, inputDraftVersionId: null, inputLockVersion: null };
  } else {
    const t = requireEditor(s, actorId, input.targetId);
    if ("ok" in t) return t;
    if (!isEditableStatus(t.status)) return fail(409, "검토·승인 단계에서는 초안 생성을 요청할 수 없습니다.");
    const p = s.agentProfiles.find((x) => x.role === t.assigneeRole);
    if (!p?.active) return fail(422, `${ROLE_META[t.assigneeRole].label} 에이전트가 비활성 상태입니다.`);
    const c = s.campaigns.find((x) => x.id === t.campaignId)!;
    run = { ...base, id: nextId(s, "run"), purpose: "channel_draft", role: t.assigneeRole, targetType: "task", targetId: t.id, inputBriefVersionId: c.currentBriefVersionId, inputDraftVersionId: t.currentVersionId, inputLockVersion: t.lockVersion };
  }
  s.runs.unshift(run);
  log(s, { kind: "human", id: actorId }, run.targetType, run.targetId, "agent_run.queued", `${ROLE_META[run.role].label} AI ${run.purpose === "brief_summary" ? "브리프 요약·배정 제안" : "초안"} 요청`, now);
  return done(s, { runId: run.id, deduped: false });
}

export function cancelRun(s0: State, actorId: string, runId: string, now: string): Result {
  const s = clone(s0);
  const r = s.runs.find((x) => x.id === runId && x.workspaceId === s.workspace.id);
  if (!r) return fail(404, "실행을 찾을 수 없습니다.");
  if (r.requestedBy !== actorId && !isManager(s, actorId)) return fail(403, "요청자 또는 매니저만 취소할 수 있습니다.");
  if (r.status !== "QUEUED" && r.status !== "RUNNING") return fail(409, "이미 끝난 실행입니다.");
  r.status = "CANCELED";
  r.leaseOwner = null;
  log(s, { kind: "human", id: actorId }, r.targetType, r.targetId, "agent_run.canceled", "AI 실행 취소", now);
  return done(s, undefined);
}

/** 워커: 대기 중이거나 리스가 만료된 실행 하나를 원자적으로 선점 (서버에서는 FOR UPDATE SKIP LOCKED) */
export function claimRun(s0: State, workerId: string, nowMs: number): { state: State; run: AgentRun } | null {
  const ready = s0.runs
    .filter(
      (r) =>
        r.workspaceId === s0.workspace.id &&
        ((r.status === "QUEUED" && (!r.nextAttemptAt || Date.parse(r.nextAttemptAt) <= nowMs)) ||
          (r.status === "RUNNING" && r.leaseExpiresAt && Date.parse(r.leaseExpiresAt) <= nowMs)),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!ready) return null;
  const s = clone(s0);
  const r = s.runs.find((x) => x.id === ready.id)!;
  const now = new Date(nowMs).toISOString();
  if (r.status === "RUNNING") r.attemptLog.push({ at: now, worker: r.leaseOwner ?? "?", outcome: "리스 만료 — 회수" });
  r.status = "RUNNING";
  r.attempts += 1;
  r.leaseOwner = workerId;
  r.leaseExpiresAt = new Date(nowMs + LEASE_MS).toISOString();
  r.attemptLog.push({ at: now, worker: workerId, outcome: `시도 ${r.attempts} 시작` });
  return { state: s, run: JSON.parse(JSON.stringify(r)) as AgentRun };
}

/** 워커 결과 확정. 현재 리스를 가진 워커만, 같은 멱등 키로 한 번만 저장한다. */
export function completeRun(
  s0: State,
  workerId: string,
  runId: string,
  outcome: { ok: true; content: Record<string, string> } | { ok: false; error: string; transient: boolean },
  nowMs: number,
): Result<"stored" | "retry" | "failed"> {
  const r0 = s0.runs.find((x) => x.id === runId);
  if (!r0) return fail(404, "실행을 찾을 수 없습니다.");
  if (r0.status !== "RUNNING" || r0.leaseOwner !== workerId)
    return fail(409, "리스를 잃은 워커의 결과는 버립니다.");
  if (r0.leaseExpiresAt && Date.parse(r0.leaseExpiresAt) < nowMs) return fail(409, "리스가 만료된 뒤 도착한 결과입니다.");
  const s = clone(s0);
  const r = s.runs.find((x) => x.id === runId)!;
  const now = new Date(nowMs).toISOString();
  r.leaseOwner = null;
  r.leaseExpiresAt = null;
  if (!outcome.ok) {
    r.attemptLog.push({ at: now, worker: workerId, outcome: `실패: ${outcome.error}` });
    if (outcome.transient && r.attempts < MAX_ATTEMPTS) {
      r.status = "QUEUED";
      r.nextAttemptAt = new Date(nowMs + 1500 * r.attempts).toISOString();
      r.error = outcome.error;
      return done(s, "retry");
    }
    r.status = "FAILED";
    r.error = outcome.error;
    log(s, { kind: "agent", id: r.role }, r.targetType, r.targetId, "agent_run.failed", `AI 실행 실패 (${r.attempts}회 시도) — 초안과 승인 상태는 그대로입니다.`, now);
    return done(s, "failed");
  }
  r.attemptLog.push({ at: now, worker: workerId, outcome: "성공" });
  r.status = "SUCCEEDED";
  r.error = null;
  if (s.candidates.some((c) => c.idempotencyKey === r.idempotencyKey)) return done(s, "stored");
  let stale = false;
  let staleReason: string | null = null;
  if (r.targetType === "task") {
    const t = s.tasks.find((x) => x.id === r.targetId);
    const c = t ? s.campaigns.find((x) => x.id === t.campaignId) : null;
    if (!t || !c) {
      stale = true;
      staleReason = "대상 작업이 없습니다.";
    } else if (!isEditableStatus(t.status)) {
      stale = true;
      staleReason = "작업이 검토·승인 단계로 넘어갔습니다.";
    } else if (t.currentVersionId !== r.inputDraftVersionId || t.lockVersion !== r.inputLockVersion) {
      stale = true;
      staleReason = "요청 후 작업이 다시 저장되었습니다.";
    } else if (c.currentBriefVersionId !== r.inputBriefVersionId) {
      stale = true;
      staleReason = "요청 후 브리프가 바뀌었습니다.";
    }
  } else {
    const c = s.campaigns.find((x) => x.id === r.targetId);
    if (c && c.currentBriefVersionId !== r.inputBriefVersionId) {
      stale = true;
      staleReason = "요청 후 브리프가 바뀌었습니다.";
    }
  }
  s.candidates.unshift({
    id: nextId(s, "cnd"),
    workspaceId: s.workspace.id,
    runId: r.id,
    idempotencyKey: r.idempotencyKey,
    kind: r.purpose,
    targetId: r.targetId,
    content: outcome.content,
    stale,
    staleReason: stale ? `이전 자료 기준 — ${staleReason}` : null,
    appliedAt: null,
    appliedBy: null,
    createdAt: now,
  });
  r.resultSummary = stale ? "후보 저장 (이전 자료 기준)" : "후보 저장";
  log(s, { kind: "agent", id: r.role }, r.targetType, r.targetId, "agent_run.succeeded", `AI ${r.purpose === "brief_summary" ? "제안" : "초안 후보"} 도착${stale ? " (이전 자료 기준)" : ""}`, now);
  return done(s, "stored");
}

/** 사람이 AI 초안 후보를 새 버전으로 적용 (현재 문서를 자동으로 덮어쓰지 않는다) */
export function applyCandidate(s0: State, actorId: string, candidateId: string, expectedLock: number, now: string): Result<string> {
  const c0 = s0.candidates.find((x) => x.id === candidateId && x.workspaceId === s0.workspace.id);
  if (!c0) return fail(404, "후보를 찾을 수 없습니다.");
  if (c0.appliedAt) return fail(409, "이미 적용된 후보입니다.");
  if (c0.kind === "brief_summary") {
    const m = requireManager(s0, actorId);
    if ("ok" in m) return m;
    const s = clone(s0);
    const cand = s.candidates.find((x) => x.id === candidateId)!;
    const camp = s.campaigns.find((x) => x.id === cand.targetId);
    if (!camp) return fail(404, "캠페인을 찾을 수 없습니다.");
    // 배정 제안의 마감 오프셋만 적용 (게시 전 작업)
    for (const t of s.tasks.filter((x) => x.campaignId === camp.id && isEditableStatus(x.status))) {
      const off = Number(cand.content[`due_${t.channel}`]);
      if (Number.isFinite(off) && off > 0) {
        t.dueAt = new Date(new Date(camp.dueAt).getTime() - off * 86400000).toISOString();
        t.lockVersion += 1;
      }
    }
    cand.appliedAt = now;
    cand.appliedBy = actorId;
    log(s, { kind: "human", id: actorId }, "campaign", camp.id, "agent.applied", "AI 배정 제안 적용 (마감 조정)", now);
    return done(s, camp.id);
  }
  const t0 = requireEditor(s0, actorId, c0.targetId);
  if ("ok" in t0) return t0;
  const res = saveDraft(
    s0,
    actorId,
    t0.id,
    { expectedLock, content: c0.content, assetIds: draftOf(s0, t0.currentVersionId)?.assetIds ?? [], format: t0.format },
    now,
  );
  if (!res.ok) return res;
  const s = res.state;
  const v = s.drafts.find((d) => d.id === res.value)!;
  v.author = { kind: "agent", role: t0.assigneeRole, appliedBy: actorId };
  const cand = s.candidates.find((x) => x.id === candidateId)!;
  cand.appliedAt = now;
  cand.appliedBy = actorId;
  return done(s, v.id);
}

// ---------- Mock 모델 어댑터 ----------

/** 모델 입력: 공개 가능한 팩트와 업무 자료만. 연락처·미공개 거래 자료는 제외 */
export function buildModelInput(s: State, run: AgentRun) {
  const brief = briefOf(s, run.inputBriefVersionId);
  const camp = brief ? s.campaigns.find((c) => c.id === brief.campaignId) : null;
  const facts = (brief?.facts ?? []).filter((f) => f.public).map((f) => ({ label: f.label, value: f.value, verified: f.status === "verified" }));
  const task = run.targetType === "task" ? s.tasks.find((t) => t.id === run.targetId) ?? null : null;
  const source = task?.sourceVersionId ? draftOf(s, task.sourceVersionId) : null;
  return {
    campaign: camp ? { name: camp.name, type: camp.type } : null,
    goal: brief?.goal ?? "",
    target: brief?.target ?? "",
    language: brief?.language ?? "KO",
    cta: brief?.cta ?? "",
    facts,
    channel: task?.channel ?? null,
    format: task?.format ?? null,
    sourceScript: source?.content.script ?? null,
    sourceChapters: source?.content.chapters ?? null,
  };
}

/** 결정적인 Mock 어댑터 — 같은 입력이면 같은 출력. 실제 모델은 서버 측 어댑터로 교체. */
export function mockAdapter(input: ReturnType<typeof buildModelInput>, purpose: RunPurpose): Record<string, string> {
  const fact = (label: string) => {
    const f = input.facts.find((x) => x.label === label);
    if (!f || !f.value) return `[확인 필요: ${label}]`;
    return f.verified ? f.value : `[확인 필요: ${label}]`;
  };
  const name = input.campaign?.name ?? "캠페인";
  const verifiedList = input.facts.filter((f) => f.verified).map((f) => `${f.label} ${f.value}`);
  const pending = input.facts.filter((f) => !f.verified).map((f) => f.label);
  if (purpose === "brief_summary") {
    return {
      summary: `‘${name}’ — 목표: ${input.goal || "(미입력)"} / 타깃: ${input.target || "(미입력)"} / 언어: ${LANG_META[input.language]}. 확인된 팩트 ${verifiedList.length}개${pending.length ? `, 확인 필요 ${pending.length}개(${pending.join(", ")})` : ""}.`,
      assignment: "롱폼을 먼저 진행해 승인 후 쇼츠를 파생하고, 인스타그램은 같은 팩트로 병행합니다.",
      due_youtube_long: "3",
      due_instagram: "2",
      due_youtube_shorts: "1",
    };
  }
  const price = fact("가격");
  const area = fact("면적");
  const addr = fact("주소");
  const floor = fact("층수");
  const title = fact("매물명");
  const cta = input.cta || "[확인 필요: CTA]";
  if (input.channel === "instagram") {
    return {
      hook: `${title}, ${area}에 담긴 토론토 라이프`,
      caption: `${title}\n📍 ${addr}\n💰 ${price}\n📐 ${area} · ${floor}\n\n${input.goal}\n\n${cta}`,
      structure: `1. 외관 + 훅 문구\n2. 거실 채광\n3. 주방·수납\n4. 침실\n5. 위치 포인트 (${addr})\n6. 가격·면적 요약\n7. CTA: ${cta}`,
      cta,
    };
  }
  if (input.channel === "youtube_long") {
    return {
      titles: `1. ${title} 매물 투어 | ${area}\n2. ${addr} 콘도, 직접 걸어봤습니다\n3. ${price}에 이 구성? 솔직 리뷰`,
      thumbnail: `${price} · ${area}`,
      chapters: "00:00 인트로\n00:40 외관·로비\n02:10 거실\n04:00 주방\n05:30 침실·욕실\n07:20 동네·교통\n08:40 정리",
      script: `안녕하세요, REMAX YC Realty입니다. 오늘은 ${title}을(를) 함께 둘러봅니다. 주소는 ${addr}, 면적은 ${area}, 층수는 ${floor}입니다. 가격은 ${price}입니다. ${input.goal}`,
      shotlist: "- 외관 와이드 (낮)\n- 로비 짐벌 워크\n- 거실 창가 타임랩스\n- 주방 디테일 컷\n- 침실 와이드\n- 동네 B롤 (역·공원)",
      description: `${title} | ${addr}\n가격 ${price} · ${area}\n\n${cta}\n\n※ 매물 정보는 게시일 기준이며 변경될 수 있습니다.`,
    };
  }
  const fromLong = input.sourceScript ? "롱폼 승인본에서 발췌" : "단독 기획";
  return {
    hook: `${price}짜리 콘도, 30초 만에 보여드림`,
    cuts: `1. 현관 오픈 (0-3s)\n2. 거실 패닝 (3-10s)\n3. 주방·침실 점프컷 (10-22s)\n4. 가격·면적 자막 + CTA (22-30s)\n(${fromLong})`,
    captions: `${title}\n${area} · ${floor}\n${price}\n${cta}`,
    title: `${title} 30초 투어 #shorts`,
    inout: input.sourceChapters ? "02:10 → 02:40 (원본 거실 챕터)" : "",
  };
}

// ---------- 사무실 화면용 계산 ----------

export interface SeatSummary {
  role: Role;
  member: Member | null;
  current: Task | null;
  nextDue: Task | null;
  blocked: string[];
  counts: { active: number; review: number; changes: number };
  runningAi: number;
}

export function seatSummary(s: State, role: Role, nowMs: number): SeatSummary {
  const member = s.members.find((m) => m.role === role && m.active) ?? null;
  const tasks = role === "manager" ? s.tasks : s.tasks.filter((t) => t.assigneeRole === role);
  const open = tasks.filter((t) => t.status !== "PUBLISHED" && t.status !== "CANCELED").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const blocked: string[] = [];
  let current: Task | null = null;
  if (role === "manager") {
    const reviewQ = s.tasks.filter((t) => t.status === "IN_REVIEW");
    current = reviewQ[0] ?? s.tasks.find((t) => t.status === "APPROVED") ?? null;
    const unconfirmed = s.campaigns.filter((c) => !c.confirmedBriefVersionId).length;
    if (unconfirmed) blocked.push(`확정 전 브리프 ${unconfirmed}개`);
    const needCheck = s.campaigns.reduce((n, c) => n + (currentBrief(s, c)?.facts.filter((f) => f.public && f.status !== "verified").length ?? 0), 0);
    if (needCheck) blocked.push(`확인 필요 팩트 ${needCheck}개`);
  } else {
    current =
      open.find((t) => t.status === "CHANGES_REQUESTED") ??
      open.find((t) => t.status === "DRAFTING") ??
      open.find((t) => t.status === "QUEUED") ??
      open.find((t) => t.status === "IN_REVIEW") ??
      null;
    for (const t of open) {
      if (t.status === "CHANGES_REQUESTED") blocked.push("수정 요청 반영 필요");
      const failed = s.runs.find((r) => r.targetId === t.id && r.status === "FAILED");
      if (failed && isEditableStatus(t.status)) blocked.push("AI 초안 실패");
      if (t.sourceTaskId && !s.tasks.find((x) => x.id === t.sourceTaskId)?.approvedVersionId) blocked.push("원본 롱폼 승인 대기");
      const v = draftOf(s, t.currentVersionId);
      if (v?.assetIds.some((id) => { const a = s.assets.find((x) => x.id === id); return !a || a.rights !== "confirmed" || !a.reachable; }))
        blocked.push("첨부 자료 권리·접근 확인 필요");
      if (!t.assigneeId) blocked.push("담당자 미배정");
    }
  }
  const nextDue = open.filter((t) => isEditableStatus(t.status) || t.status === "IN_REVIEW").find((t) => Date.parse(t.dueAt) >= nowMs - 86400000) ?? null;
  return {
    role,
    member,
    current,
    nextDue,
    blocked: [...new Set(blocked)],
    counts: {
      active: open.length,
      review: tasks.filter((t) => t.status === "IN_REVIEW").length,
      changes: tasks.filter((t) => t.status === "CHANGES_REQUESTED").length,
    },
    runningAi: s.runs.filter((r) => r.role === role && (r.status === "QUEUED" || r.status === "RUNNING")).length,
  };
}

// ---------- 시드 ----------

export function seedState(nowMs: number): State {
  const iso = (deltaDays: number, hour = 17) => {
    const d = new Date(nowMs + deltaDays * 86400000);
    d.setUTCHours(hour + 5, 0, 0, 0); // 대략 토론토 기준 시각
    return d.toISOString();
  };
  const now = new Date(nowMs).toISOString();
  const ws = "ws_yc";
  const s: State = {
    schema: 1,
    seq: 100,
    workspace: { id: ws, name: "REMAX YC Realty", timezone: TIMEZONE, defaultLang: "BOTH" },
    members: [
      { id: "u_mgr", workspaceId: ws, name: "한민 (매니저)", role: "manager", active: true },
      { id: "u_ig", workspaceId: ws, name: "지수", role: "instagram", active: true },
      { id: "u_yl", workspaceId: ws, name: "도윤", role: "youtube_long", active: true },
      { id: "u_ys", workspaceId: ws, name: "서연", role: "youtube_shorts", active: true },
    ],
    agentProfiles: ROLES.map((r, i) => ({
      id: `ag_${i}`,
      workspaceId: ws,
      role: r,
      instructionVersion: 1,
      instructions:
        r === "manager"
          ? "브리프 요약, 작업 분배안, 검토 요약만 제안한다. 승인·게시 기록은 하지 않는다."
          : `${ROLE_META[r].outputs}를 채널 스키마에 맞춰 작성한다. 확인되지 않은 팩트는 [확인 필요]로 표시한다.`,
      active: true,
    })),
    campaigns: [],
    briefVersions: [],
    tasks: [],
    drafts: [],
    reviews: [],
    assets: [],
    publications: [],
    runs: [],
    candidates: [],
    events: [],
    mockMode: "normal",
  };
  const facts: Fact[] = [
    { key: "name", label: "매물명", value: "YC 데모 콘도 1203호", source: "리스팅 계약서 (가짜 데이터)", checkedAt: iso(-2), status: "verified", public: true },
    { key: "price", label: "가격", value: "$829,000", source: "리스팅 계약서 (가짜 데이터)", checkedAt: iso(-2), status: "verified", public: true },
    { key: "area", label: "면적", value: "812 sq ft", source: "평면도 PDF (가짜 데이터)", checkedAt: iso(-2), status: "verified", public: true },
    { key: "address", label: "주소", value: "123 Demo Street, North York", source: "리스팅 계약서 (가짜 데이터)", checkedAt: iso(-2), status: "verified", public: true },
    { key: "floor", label: "층수", value: "12층", source: "담당자 메모", checkedAt: null, status: "needs_check", public: true },
    { key: "seller", label: "판매자 연락처", value: "(비공개 — 모델 입력 제외)", source: "CRM", checkedAt: iso(-3), status: "verified", public: false },
  ];
  const r1 = createCampaign(
    s,
    "u_mgr",
    {
      type: "listing",
      name: "YC 데모 콘도",
      dueAt: iso(5),
      goal: "첫 주에 쇼잉 예약 10건 확보",
      target: "노스욕 지역 첫 집 구매자 (30대 맞벌이)",
      language: "BOTH",
      cta: "DM 또는 프로필 링크로 쇼잉 예약",
      references: "리스팅 계약서, 평면도 PDF, 외관 사진",
      channels: ["instagram", "youtube_long", "youtube_shorts"],
      facts,
    },
    iso(-3, 9),
  );
  if (!r1.ok) throw new Error(r1.message);
  let st = r1.state;
  const cid = r1.value;
  // 자료
  st.assets = [
    { id: "ast_ext", workspaceId: ws, kind: "image", title: "외관 사진 세트 (12장)", url: "https://example.com/demo/exterior", rights: "confirmed", reachable: true, note: "촬영 계약서상 SNS 사용 허용", campaignIds: [cid], createdAt: iso(-3) },
    { id: "ast_int", workspaceId: ws, kind: "video", title: "내부 워크스루 원본 영상", url: "https://example.com/demo/walkthrough.mp4", rights: "unconfirmed", reachable: true, note: "촬영자 사용 동의서 회신 대기", campaignIds: [cid], createdAt: iso(-3) },
    { id: "ast_plan", workspaceId: ws, kind: "doc", title: "평면도 PDF", url: "https://example.com/demo/floorplan.pdf", rights: "confirmed", reachable: true, note: "", campaignIds: [cid], createdAt: iso(-3) },
    { id: "ast_drive", workspaceId: ws, kind: "link", title: "동네 B롤 드라이브 폴더", url: "https://example.com/drive/broll", rights: "confirmed", reachable: false, note: "공유 권한 만료 — 원본 접근 불가", campaignIds: [], createdAt: iso(-6) },
  ];
  const r2 = confirmBrief(st, "u_mgr", cid, iso(-3, 10));
  if (!r2.ok) throw new Error(r2.message);
  st = r2.state;
  const byCh = (ch: Channel) => st.tasks.find((t) => t.campaignId === cid && t.channel === ch)!;
  // 롱폼: 작성 → 제출 → 승인
  const longInput = buildModelInput(st, { inputBriefVersionId: st.campaigns[0].currentBriefVersionId, targetType: "task", targetId: byCh("youtube_long").id } as AgentRun);
  const longContent = mockAdapter(longInput, "channel_draft");
  longContent.script = longContent.script.replace("층수는 [확인 필요: 층수]입니다. ", "");
  let r = saveDraft(st, "u_yl", byCh("youtube_long").id, { expectedLock: 0, content: longContent, assetIds: ["ast_ext", "ast_plan"], format: "매물 투어" }, iso(-2, 11));
  if (!r.ok) throw new Error(r.message);
  st = r.state;
  r = submitForReview(st, "u_yl", byCh("youtube_long").id, { expectedLock: byCh("youtube_long").lockVersion }, iso(-2, 12));
  if (!r.ok) throw new Error(r.message);
  st = r.state;
  const all = Object.fromEntries(REVIEW_CHECKLIST.map((c) => [c.key, true]));
  r = reviewTask(st, "u_mgr", byCh("youtube_long").id, { versionId: r.value, decision: "APPROVED", reason: "", checklist: all }, iso(-1, 9));
  if (!r.ok) throw new Error(r.message);
  st = r.state;
  // 인스타그램: 작성 중 v1
  r = saveDraft(
    st,
    "u_ig",
    byCh("instagram").id,
    {
      expectedLock: 0,
      content: {
        hook: "노스욕 812 sq ft, 첫 집으로 어때요?",
        caption: "YC 데모 콘도 1203호\n📍 123 Demo Street, North York\n💰 $829,000\n\n",
        structure: "1. 외관\n2. 거실\n3. 주방",
        cta: "",
      },
      assetIds: ["ast_ext"],
      format: "캐러셀",
    },
    iso(-1, 15),
  );
  if (!r.ok) throw new Error(r.message);
  st = r.state;
  // 두 번째 캠페인: 확정 전 브리프
  const r3 = createCampaign(
    st,
    "u_mgr",
    {
      type: "neighborhood",
      name: "노스욕 동네 가이드 — 겨울편",
      dueAt: iso(12),
      goal: "지역 전문성 인지도",
      target: "토론토 이주 예정 가족",
      language: "KO",
      cta: "상담 예약 링크",
      references: "",
      channels: ["instagram", "youtube_long"],
      facts: [{ key: "school", label: "학군 정보", value: "", source: "", checkedAt: null, status: "needs_check", public: true }],
    },
    iso(-1, 16),
  );
  if (!r3.ok) throw new Error(r3.message);
  st = r3.state;
  st.events = st.events.map((e) => ({ ...e }));
  void now;
  return st;
}

// ---------- 시간대 도우미 ----------

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions) {
  const k = JSON.stringify(opts);
  let f = fmtCache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat("ko-KR", { timeZone: TIMEZONE, ...opts });
    fmtCache.set(k, f);
  }
  return f;
}
export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return fmt({ month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return fmt({ month: "numeric", day: "numeric", weekday: "short" }).format(new Date(iso));
}
/** 토론토 기준 날짜 키 YYYY-MM-DD */
export function torontoDayKey(iso: string | number | Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}
function tzOffsetMs(utcMs: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TIMEZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(utcMs))
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - utcMs;
}
/** <input type="datetime-local"> 값(토론토 현지) → UTC ISO */
export function torontoLocalToIso(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) return "";
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let utc = guess - tzOffsetMs(guess);
  utc = guess - tzOffsetMs(utc);
  return new Date(utc).toISOString();
}
/** UTC ISO → datetime-local 입력값(토론토 현지) */
export function isoToTorontoLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  const d = new Date(ms + tzOffsetMs(ms));
  return d.toISOString().slice(0, 16);
}
