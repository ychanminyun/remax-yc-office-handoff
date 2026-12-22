"use client";
import { agentAttendance, type WorkTimerCommand } from "./attendance";
import { AttendanceDialog, type AttendanceSubject } from "./attendance-dialog";
import { useAttendance } from "./use-attendance";
import { contentOfficeNames } from "./team-directory";


// 팀 사무실 · 라이브
// 1) 평면도: 12칸 격자 위의 방들. 맨 위 관리자실 · 회의실, 그 아래 부서들이 나란히.
//    - '배치 편집'을 누르면 바닥 격자가 보이고, 방을 끌어 옮기거나 오른쪽 아래 모서리로 크기를 바꿔요 (자석처럼 칸에 붙음).
//    - 희미한 '셀 추가' 칸으로 새 공간, 방의 − 로 삭제, 연필로 방 안(데스크 · 에이전트) 수정.
//    - 바꾼 배치와 내용은 이 브라우저에 팀별로 저장돼요. '기본 배치로'로 되돌려요.
// 2) 부서 조직도 + 3) 데스크 목록: 고른 방의 책상마다 이름 · 역할 · 지금 하는 일 · 실행 시각 · 상태.

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  floorChanged as EVT, subscribeToFloorLayout as subscribe, readFloorLayout as readRaw, roomsFromLayout,
  floorRecord, layoutEdit, layoutKey, restoreLayout, writeFloorRecord, type LayoutHistory,
} from "./floor-layout-store";
import { waitForFloor, fetchFloor, floorPublishing, floorReady, localOnlyFloor, observeFloor, publishFloor } from "./publish-floor";
import { officeLayout, sharedFloor, withLocalFloorContext } from "./office-floor-snapshot";
import { officeInfo, teamRecord } from "./team-directory";
import { bindFloorZoom } from "./floor-zoom.mjs";
import type { OfficeApprovalSummary } from "./office-approval-summary";
import { ApprovalBox, useApprovalItems, type ApprovalItem } from "./approvals";
import { removedFloorItems } from "./office-trash";
import { archiveLocalItem } from "./office-trash-client";
import { Panel } from "./ui";
import { useManagementData } from "./use-office-management";
import type { OfficeJobSummary } from "./office-management";
import type { OfficeJobCount } from "./work-calendar";
import type { OfficeWindowKind } from "./office-windows";
import { AgentLayer, buildScripts, planRoom, RoomFurniture, type RoomPlan } from "./floor-art";
import { HALL_TILE, looksFor, tileFor } from "./office-art";
import { AgentCharacterPicker, AgentPortrait } from "./agent-portrait";
import { randomAgentLook } from "./office-character";
import { insertRoom, placement, resetPositions } from "./floor-placement";
import { firstFree, type Box } from "./block-grid";
import type { TeamId } from "./org";
import {
  AGENT_COLORS,
  loungeRoom,
  DESK_LABEL,
  FLOOR_COLORS,
  idleOf,
  isRoomIcon,
  ROOM_ICON_GROUPS,
  roomStatus,
  TEAM_FLOOR,
  withScheduleRoom,
  type DeskStatus,
  type FloorAgent,
  type Room,
  type RoomKind,
  type RoomIconName,
  type RoomIconGroup,
} from "./team-floor";

const DOT: Record<DeskStatus, string> = {
  run: "#22c55e",
  approval: "#ef4444",
  idle: "#9ca3af",
  setup: "#4b5563",
};
const COLS = 12;
const ROW = 28;
const GAP = 48; // 방 사이 복도 폭
const PAD = 56; // 바깥 복도 폭

// ── 저장 (팀별) ─────────────────────────────────────────
function templateRooms(team: TeamId) {
  return TEAM_FLOOR[team === "hq" || team === "kr" || team === "yt" ? team : teamRecord(team)?.template ?? "yt"];
}

function latestRooms(team: TeamId) {
  return withScheduleRoom(roomsFromLayout(readRaw(team), templateRooms(team)));
}

export function useFloorRooms(team: TeamId) {
  const raw = useSyncExternalStore(subscribe, () => readRaw(team), () => null);
  const record = useMemo(() => floorRecord(raw), [raw]);
  const rooms = useMemo(()=>withScheduleRoom(record.rooms ?? templateRooms(team)),[record.rooms,team]);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  async function sync() {
    if (localOnlyFloor() || floorPublishing(team)) return;
    const before = readRaw(team);
    try {
      const floor = await fetchFloor(team);
      if (floorPublishing(team) || before !== readRaw(team)) return;
      const current = floorRecord(before);
      if ((!floor.legacy || !current.rooms) && JSON.stringify(officeLayout(current.rooms ?? [])) !== JSON.stringify(officeLayout(withLocalFloorContext(floor.rooms,current.rooms ?? [])))) {
        writeFloorRecord(team, withLocalFloorContext(floor.rooms, current.rooms ?? []), current.history);
        window.dispatchEvent(new Event(EVT));
      }
      observeFloor(team, floor.revision);
      setReady(true);
    } catch (cause) {
      if (!floorReady(team)) setError(cause instanceof Error ? cause.message : "사무실을 불러오지 못했어요.");
    }
  }
  useEffect(() => {
    if (localOnlyFloor()) return;
    void sync();
    const timer = window.setInterval(sync, 12000);
    window.addEventListener("focus", sync);
    window.addEventListener("yc-office-updated:office-layout", sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      window.removeEventListener("yc-office-updated:office-layout", sync);
    };
    // Synchronization uses the current saved state and team, not the render's snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team]);

  const saveError = (error: string) => {
    setError(error);
    return { error };
  };
  const beginSave = (next: Room[] | null, history?: LayoutHistory) => {
    if (!floorReady(team)) return saveError("사무실을 불러오는 중이에요.");
    const previous = floorRecord(readRaw(team));
    try {
      if (localOnlyFloor()) {
        for (const item of removedFloorItems(team, previous.rooms ?? templateRooms(team), next ?? templateRooms(team))) archiveLocalItem(item);
      }
      writeFloorRecord(team, next, history ?? previous.history);
    } catch {
      return saveError("사무실을 저장할 수 없어요. 브라우저 저장 공간을 확인해 주세요.");
    }
    setError("");
    window.dispatchEvent(new Event(EVT));
    const optimistic = readRaw(team);
    const confirmation = publishFloor(team, next ?? templateRooms(team)).then(() => null, async cause => {
      if (readRaw(team) === optimistic) {
        try {
          writeFloorRecord(team, previous.rooms, previous.history);
          window.dispatchEvent(new Event(EVT));
        } catch { /* Show the original save error and reload the server state when available. */ }
      }
      const message = cause instanceof Error ? cause.message : "사무실을 저장하지 못했어요.";
      setError(message);
      await sync();
      return message;
    });
    return { confirmation };
  };
  const save = (next: Room[] | null, history?: LayoutHistory) => "confirmation" in beginSave(next, history);
  return [rooms, save, record.history, { ready: localOnlyFloor() || ready, error, beginSave }] as const;
}

// ── 방 안 그림 (위에서 내려다본 픽셀 사무실) ──────────────
const DEFAULT_ROOM_ICON: Record<RoomKind, RoomIconName> = {
  meeting: "crown", conference: "people", lounge: "sofa", shared: "grid", desks: "monitor",
};
const DEPARTMENT_ICONS: Partial<Record<string, RoomIconName>> = {
  chief: "chip", yt: "megaphone", kr: "headset", content: "clipboard", market: "calendar", check: "house",
  shorts: "camera", long: "film", subs: "image", upload: "calendar", broll: "folder", plan: "search",
  thumb: "image", card: "grid", brand: "shield", print: "file", assets: "folder", brief: "search",
};

function roomIcon(room: Room) {
  return isRoomIcon(room.icon) ? room.icon : DEPARTMENT_ICONS[room.id] ?? DEFAULT_ROOM_ICON[room.kind];
}

const ROOM_GLYPHS: Record<RoomIconName, string> = {
  crown: "M3 8l4 4 5-7 5 7 4-4-2 11H5Z",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-3-12a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  sofa: "M4 12V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4M4 18v2m16-2v2M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z",
  grid: "M4 4h16v16H4ZM4 12h16M12 4v16",
  monitor: "M4.5 4h15A1.5 1.5 0 0 1 21 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4ZM8 20h8m-4-4v4",
  chip: "M6 6h12v12H6Zm4 4h4v4h-4ZM8 3v3m4-3v3m4-3v3M8 18v3m4-3v3m4-3v3M3 8h3m-3 4h3m-3 4h3m12-8h3m-3 4h3m-3 4h3",
  megaphone: "M3 10v4h4l10 4V6L7 10Zm4 4 2 6m12-11 1-1m-1 4h2m-2 3 1 1",
  film: "M3 5h18v14H3Zm4 0v14M17 5v14M3 10h4m-4 4h4m10-4h4m-4 4h4",
  camera: "M3 7h4l2-3h6l2 3h4v13H3Zm13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  image: "M3 4h18v16H3ZM3 17l6-6 5 5 3-3 4 4M17 8h.01",
  headset: "M3 14v-2a9 9 0 0 1 18 0v2m-18 0h4v6H5a2 2 0 0 1-2-2Zm18 0h-4v6h2a2 2 0 0 0 2-2Zm-4 6a3 3 0 0 1-3 2h-2",
  clipboard: "M8 5H5v16h14V5h-3m-8-2h8v4H8Zm1 9h6m-6 4h6",
  calendar: "M3 5h18v16H3Zm4-2v4m10-4v4M3 10h18",
  house: "M2 11l10-8 10 8M5 9v12h14V9m-9 12v-6h4v6",
  folder: "M3 7V5h6l2 2h10v12H3Z",
  chat: "M21 11a8 8 0 0 1-8 8H9l-5 3v-6a8 8 0 0 1 7-13h2a8 8 0 0 1 8 8Z",
  chart: "M4 3v17h17M9 16v-4m5 4V8m5 8V5",
  door: "M5 21h14M7 21V4h10v17m-3-8h.01",
  key: "M14 8a5 5 0 1 1 10 0 5 5 0 0 1-9 3l-9 9H2v-4l3-3h3v-3l4-4",
  building: "M3 21h18M6 21V3h12v18M9 7h.01M15 7h.01M9 11h.01M15 11h.01M10 21v-5h4v5",
  scissors: "M8 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm0 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-1-9 13 11M7 15 20 4",
  headphones: "M3 15v-3a9 9 0 0 1 18 0v3M3 14h4v6H5a2 2 0 0 1-2-2Zm18 0h-4v6h2a2 2 0 0 0 2-2Z",
  microphone: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0Zm-4 7a7 7 0 0 0 14 0m-7 7v3m-3 0h6",
  pen: "m4 16 12-12a2.5 2.5 0 0 1 4 4L8 20l-5 1Zm10-10 4 4",
  checklist: "m3 5 2 2 3-4m-5 9 2 2 3-4m-5 9 2 2 3-4M11 6h10m-10 7h10m-10 7h10",
  target: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-4 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-5 0h.01",
  lightbulb: "M8 16c0-2-3-3-3-7a7 7 0 1 1 14 0c0 4-3 5-3 7Zm1 3h6m-5 3h4",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  flag: "M5 21V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0",
  route: "M7 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm14 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM7 5h8a4 4 0 0 1 0 8H9a3 3 0 1 0 0 6h8",
  mail: "M3 5h18v14H3Zm1 1 8 7 8-7",
  phone: "M7 3H4a1 1 0 0 0-1 1c0 9 8 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a14 14 0 0 1-7-7l2-2Z",
  handshake: "m2 9 4-4 4 1 3-1 4 1 5 5-4 4-5-5-3 2-3-2 4-4m-9 3 4 7 4 3 3-1 5-3M8 16l3 2m1-4 3 3",
  heart: "M20.8 4.7a5.4 5.4 0 0 0-7.6 0L12 6l-1.2-1.3a5.4 5.4 0 0 0-7.6 7.6l1.2 1.2L12 21l7.6-7.5 1.2-1.2a5.4 5.4 0 0 0 0-7.6Z",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z",
  database: "M20 5a8 3 0 1 1-16 0 8 3 0 0 1 16 0ZM4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-1.5 4.5L21 21",
  archive: "M3 4h18v5H3Zm2 5v11h14V9m-9 4h4",
  file: "M6 3h7l5 5v13H6Zm7 0v5h5m-9 5h6m-6 4h6",
  bars: "M3 21h18M5 21v-8h4v8m1 0V3h4v18m1 0V8h4v13",
  pie: "M11 3a9 9 0 1 0 10 10H11Zm4 0v6h6a8 8 0 0 0-6-6Z",
  code: "m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18",
  settings: "m10 3-1 3-3 1-3 2 2 3-1 3 2 3 3-1 3 4 3-4 3 1 2-3-1-3 2-3-3-2-3-1-1-3Zm5 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  shield: "M12 2 4 6v6c0 5 4 8 8 10 4-2 8-5 8-10V6Zm-4 10 3 3 5-6",
  cloud: "M6 19a4 4 0 0 1-1-8 6 6 0 0 1 11-3 5.5 5.5 0 1 1 2 11Z",
  link: "m10 13 4-4m1 1 3-3a3 3 0 0 0-4-4l-4 4m-1 7-3 3a3 3 0 0 0 4 4l4-4",
  server: "M3 4h18v7H3Zm0 9h18v7H3ZM7 7h.01M7 16h.01M10 7h7m-7 9h7",
  automation: "m13 2-8 12h6l-1 8 9-12h-7Z",
  mapPin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  map: "m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3Zm7-3v15m6-12v15",
  briefcase: "M3 7h18v13H3Zm5 0V4h8v3M3 12h18m-11 0v3h4v-3",
  construction: "M3 17h18v3H3Zm2 0V9a7 7 0 0 1 14 0v8M10 4v7m4-7v7",
  ruler: "m3 16 13-13 5 5L8 21Zm9-9 2 2m-6 2 2 2m6-10 2 2",
  car: "M5 16v3m14-3v3M5 10l2-5h10l2 5m-16 1h18v6H3Zm4 3h.01m10 0h.01",
  signpost: "M12 2v20M4 6h13l4 3-4 3H4Zm16 7H7l-4 3 4 3h13Z",
};

const roomIconGroups = Object.keys(ROOM_ICON_GROUPS) as RoomIconGroup[];

function RoomIconPicker({ value, fallback, onPick }: {
  value?: RoomIconName; fallback: RoomIconName; onPick: (icon?: RoomIconName) => void;
}) {
  const [group, setGroup] = useState<RoomIconGroup>(() =>
    roomIconGroups.find(name => value && Object.hasOwn(ROOM_ICON_GROUPS[name], value)) ?? roomIconGroups[0]);
  const icons = Object.entries(ROOM_ICON_GROUPS[group]) as [RoomIconName, string][];
  return <fieldset className="fp-room-icon-picker">
    <legend>공간 아이콘</legend>
    <div className="fp-icon-groups" role="group" aria-label="아이콘 카테고리">
      {roomIconGroups.map(name => <button type="button" className="btn-s" key={name}
        aria-pressed={group === name} onClick={() => setGroup(name)}>{name}</button>)}
    </div>
    <div role="group" aria-label={group + " 아이콘"}>
      <button type="button" className="btn-s" aria-pressed={!isRoomIcon(value)} onClick={() => onPick()}>
        <RoomIcon name={fallback}/><span>기본</span>
      </button>
      {icons.map(([icon, label]) => <button type="button" className="btn-s" key={icon}
        aria-pressed={value === icon} onClick={() => onPick(icon)}>
        <RoomIcon name={icon}/><span>{label}</span>
      </button>)}
    </div>
  </fieldset>;
}

function RoomIcon({ name }: { name: RoomIconName }) {
  return <svg data-room-icon={name} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ROOM_GLYPHS[name]} />
  </svg>;
}

const Pencil = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);
const Minus = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M5 12h14" />
  </svg>
);

// ── 복도 · 문 · 걷는 에이전트 ─────────────────────────────
// 문은 방 아래 벽 가운데. 길: 문 → 아래 복도 → (다른 줄이면 왼쪽 바깥 복도로 위아래) → 목적지 아래 복도 → 문
// ── 편집 가능한 평면도 ───────────────────────────────────
type Drag = {
  pointer: number;
  floor: HTMLElement;
  layout: string;
  id: string;
  mode: "move" | "size";
  sx: number;
  sy: number;
  start: Box;
  dx: number;
  dy: number;
  live: boolean;
};
const ADD_BOX = { w: 3, h: 6 };

const ROOM_PRESETS = {
  meeting: { name: "대표실", sub: "최종 결재", desc: "팀장이 결재가 필요한 업무를 올리는 곳이에요.", floor: "#f7c6d4" },
  conference: { name: "회의실", sub: "팀 회의", desc: "여러 팀이 함께 회의하는 공간이에요.", floor: "#c9b7e6" },
  lounge: { name: "라운지", sub: "휴식 공간", desc: "대기 중인 에이전트가 쉬는 공간이에요.", floor: "#a8e0cf" },
  shared: { name: "", sub: "", desc: "", floor: "#f7f5ee" },
  desks: { name: "새 부서", sub: "", desc: "", floor: "#f7f5ee" },
} satisfies Record<RoomKind, Pick<Room, "name" | "sub" | "desc" | "floor">>;

export function roomLooks(rooms: Room[]) {
  return rooms.flatMap(room => room.agents.map(agent => looksFor(agent.id, agent.look)));
}

function newRoomDraft(kind: RoomKind, rooms: Room[]): Room {
  const id = `cell-${crypto.randomUUID()}`;
  const preset = ROOM_PRESETS[kind];
  const slot = firstFree(rooms, ADD_BOX.w, ADD_BOX.h);
  if (kind !== "desks") return { ...preset, ...slot, kind, id, agents: [] };

  const used = new Set(rooms.map(room => room.floor));
  const floor = FLOOR_COLORS.find(color => !used.has(color)) ?? FLOOR_COLORS[rooms.length % FLOOR_COLORS.length];
  return {
    ...preset, ...slot, kind, id, floor,
    agents: [{
      id: `${id}-a1`, name: "새 에이전트", color: AGENT_COLORS[rooms.length % AGENT_COLORS.length],
      look: randomAgentLook(roomLooks(rooms)),
      role: "역할을 적어요", log: "아직 가동 전", status: "setup", last: "—", next: "설정 후",
    }],
  };
}

function RoomTypePicker({ existingBoss, onPick, onClose }: {
  existingBoss: boolean;
  onPick: (kind: RoomKind) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const sharedId = useId();
  const [showShared, setShowShared] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="fp-room-editor fp-room-type-picker" aria-labelledby={titleId} onClose={onClose}>
    <div className="fp-sheet">
      <header className="fp-sheet-head">
        <b id={titleId}>셀 추가</b>
        <button type="button" className="btn-s ghost" onClick={() => dialog.current?.close()}>닫기</button>
      </header>
      <div className="fp-room-type-grid" role="group" aria-label="셀 카테고리">
        <button type="button" onClick={() => onPick("meeting")}>
          <b>대표실</b>
          <span>{existingBoss ? "기존 대표실 설정 열기" : "업무 보고와 최종 결재"}</span>
        </button>
        <button type="button" aria-expanded={showShared} aria-controls={sharedId} onClick={() => setShowShared(open => !open)}>
          <b>공용 공간</b>
          <span>회의실 · 라운지 · 직접 만들기</span>
        </button>
        <button type="button" onClick={() => onPick("desks")}>
          <b>팀 전용 부서</b>
          <span>현재 사무실의 데스크와 에이전트</span>
        </button>
      </div>
      <div id={sharedId} hidden={!showShared}>
        <div className="fp-room-type-grid" role="group" aria-label="공용 공간 유형">
          <button type="button" onClick={() => onPick("conference")}><b>회의실</b><span>회의 테이블과 좌석</span></button>
          <button type="button" onClick={() => onPick("lounge")}><b>라운지</b><span>소파와 휴식 공간</span></button>
          <button type="button" onClick={() => onPick("shared")}><b>직접 만들기</b><span>이름과 용도를 직접 설정</span></button>
        </div>
      </div>
    </div>
  </dialog>;
}

export function RoomCreationDialog({ office, departmentOnly, onClose }: {
  office: Pick<TeamOffice, "rooms" | "changeLayout" | "saveRoomSettings" | "setSel">;
  departmentOnly: boolean;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Room | null>(() => departmentOnly ? newRoomDraft("desks", office.rooms) : null);
  const boss = office.rooms.find(room => room.kind === "meeting");
  if (!draft) return <RoomTypePicker existingBoss={Boolean(boss)} onClose={onClose}
    onPick={kind => setDraft(kind === "meeting" && boss ? boss : newRoomDraft(kind, office.rooms))}/>;

  const editingBoss = draft.id === boss?.id;
  return <RoomEditor key={draft.id} room={draft} creating={!editingBoss} onCancel={onClose}
    occupiedLooks={roomLooks(office.rooms.filter(room => room.id !== draft.id))}
    onBack={departmentOnly ? undefined : () => setDraft(null)}
    onSave={async room => {
      const error = editingBoss
        ? await office.saveRoomSettings(room)
        : await office.changeLayout([...office.rooms, { ...room, ...firstFree(office.rooms, room.w, room.h) }]);
      if (error) return error;
      office.setSel(room.id);
      onClose();
      return null;
    }}/>;
}

function LayoutHistoryButtons({ undo, redo, canUndo, canRedo }: {
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  return <span className="fp-history" role="group" aria-label="배치 기록">
    <button type="button" className="btn-s" aria-label="배치 실행 취소" title="배치 실행 취소" disabled={!canUndo} onClick={undo}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 5 5v2" /></svg>
    </button>
    <button type="button" className="btn-s" aria-label="배치 다시 실행" title="배치 다시 실행" disabled={!canRedo} onClick={redo}>
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 6 5 5-5 5m5-5H10a5 5 0 0 0-5 5v2" /></svg>
    </button>
  </span>;
}

function DeleteRoomDialog({ room, onCancel, onDelete }: {room:Room; onCancel:()=>void; onDelete:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => panel?.close();
  }, []);
  return <dialog ref={dialog} className="fp-delete-dialog" role="alertdialog"
    aria-label={room.name + " 지우기 확인"} aria-describedby="fp-delete-description"
    onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <h2>‘{room.name}’을 지울까요?</h2>
    <p id="fp-delete-description">
      {room.kind === "desks" && "이 부서의 데스크와 담당자도 함께 빠져요. "}
      삭제한 뒤에는 배치 실행 취소로 복구할 수 있어요.
    </p>
    <div className="fp-delete-actions">
      <button type="button" className="btn-s" autoFocus onClick={onCancel}>취소</button>
      <button type="button" className="btn-s danger" onClick={onDelete}>지우기</button>
    </div>
  </dialog>;
}

export function FloorPlan({
  rooms,
  onChange,
  sel,
  onPick,
  replay,
  teamLabel,
  jobSummary,
  activeWork,
  office,
  onOpen,
  onAgent,
  onAddRoom,
}: {
  rooms: Room[];
  onChange: (rooms: Room[] | null) => void;
  sel: string | null;
  onPick: (id: string) => void;
  replay: number;
  teamLabel: string;
  jobSummary?: OfficeJobSummary[];
  activeWork?: ReadonlyMap<string, string>;
  /** 출근 · 퇴사 · 채용 상태 (없으면 예전처럼 항상 출근한 상태) */
  office?: Pick<TeamOffice, "team" | "layoutHistory" | "saveRoomSettings" | "changeLayout" | "undoLayout" | "redoLayout" | "layoutError" | "clockedIn" | "allClockedIn" | "roomAttendance" | "setRoomAttendance" | "attendance" | "attendanceControls" | "clockIn" | "clockOut" | "changeWorkTimer" | "leaving" | "fresh">;
  /** 더보기 메뉴 → 직원 관리 · 부서 관리 · 캘린더 · 결과물 창 */
  onOpen?: (w: OfficeWindowKind) => void;
  /** 걸어 다니는 직원을 누르면 그 직원과 1:1 대화 */
  onAgent?: (agentId: string) => void;
  onAddRoom: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const camera = useRef<ReturnType<typeof bindFloorZoom> | null>(null);
  const [zoom, setZoom] = useState(1);
  const [avail, setAvail] = useState(0);
  const [editing, setEditing] = useState(false);
  const activeDrag = useRef<Drag | null>(null);
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [animationPaused, setAnimationPaused] = useState(false);
  const timer = office?.attendanceControls.timer;
  const paused = office ? Boolean(timer && timer.startedAt === null && office.attendance.all) : animationPaused;
  const [schedule, setSchedule] = useState<AttendanceSubject | "picker" | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    const control = bindFloorZoom(el, setZoom);
    camera.current = control;
    return () => { ro.disconnect(); control.dispose(); camera.current = null; };
  }, []);

  // 칸이 디자인 폭(1800px)보다 좁으면 방을 다시 배치하지 않고 평면도를 통째로 줄여요 (그림이 깨지지 않게)
  const DESIGN = 1800;
  const narrow = avail > 0 && avail < 640;
  const width =
    avail <= 0 ? 0 : narrow ? avail - 8 : Math.max(avail - 8, DESIGN);
  const scale = avail <= 0 || narrow ? 1 : Math.min(1, (avail - 8) / width);
  const edit = editing && !narrow;
  const colW = width > 0 ? (width - PAD * 2 - GAP * (COLS - 1)) / COLS : 0;
  const stepX = colW + GAP;
  const stepY = ROW + GAP;
  const px = (b: Box): CSSProperties => ({
    left: PAD + b.x * stepX,
    top: PAD + b.y * stepY,
    width: b.w * colW + (b.w - 1) * GAP,
    height: b.h * ROW + (b.h - 1) * GAP,
  });

  // 좁은 화면: 위에서 아래로 한 줄씩
  const base = useMemo<Room[]>(() => {
    const visible = rooms.filter((r) => !r.hidden);
    if (!narrow) return visible;
    let y = 0;
    return visible
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((r) => {
        const out = { ...r, x: 0, w: COLS, y, h: 6 };
        y += 6;
        return out;
      });
  }, [rooms, narrow]);

  // Keep camera bounds and furniture stable while neighboring rooms slide.
  const activeId = drag?.live && edit ? drag.id : null;
  const preview = activeId && drag
    ? placement(drag.start,drag.mode,drag.dx/stepX,drag.dy/stepY)
    : null;
  const {x,y,w,h} = preview ?? {};
  const shown = useMemo(() => {
    if (!activeId || x === undefined || y === undefined || w === undefined || h === undefined) return base;
    return insertRoom(base,activeId,{x,y,w,h});
  }, [base,activeId,x,y,w,h]);
  const addSlot = narrow
    ? { x: 0, y: Math.max(0, ...base.map((r) => r.y + r.h)), w: COLS, h: 3 }
    : firstFree(rooms, ADD_BOX.w, ADD_BOX.h);
  const rows = Math.max(...base.map((r) => r.y + r.h), addSlot.y + addSlot.h);
  const height = PAD * 2 + rows * ROW + (rows - 1) * GAP;

  // 방마다 가구 · 좌석 · 동선 계산 (저장된 방 데이터 기준) → 걷는 에이전트 대본
  const plans = useMemo(() => {
    const m = new Map<string, RoomPlan>();
    if (!colW) return m;
    for (const r of base) {
      const b = px(r);
      m.set(r.id, planRoom(r, b.width as number, b.height as number));
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, colW, rooms]);
  const scripts = useMemo(() => {
    if (!colW) return [];
    const boxes = new Map(base.map((r) => {
      const b = px(r);
      return [r.id, { left: b.left as number, top: b.top as number, width: b.width as number, height: b.height as number }] as const;
    }));
    return buildScripts(base, boxes, plans, { pad: PAD, gap: GAP, floorW: width, floorH: height }, `boss-${teamLabel}`, { leaving: office?.leaving, fresh: office?.fresh });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, plans, colW, width, height, teamLabel, office?.leaving, office?.fresh]);
  const clockedIn = office ? office.clockedIn : true;
  const attendance = office?.attendance;
  const visibleScripts = useMemo(() => {
    if (!attendance) return scripts;
    return scripts.filter(script => agentAttendance(attendance, script.roomId ?? "", script.id) === true);
  }, [attendance, scripts]);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreMenu = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !moreMenu.current?.contains(event.target)) setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMoreOpen(false);
      moreMenu.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [moreOpen]);

  function cancelDrag() {
    const d = activeDrag.current;
    activeDrag.current = null;
    setDrag(null);
    if (d?.floor.hasPointerCapture(d.pointer)) d.floor.releasePointerCapture(d.pointer);
  }
  const geometry = layoutKey(rooms);
  useLayoutEffect(() => {
    if (!edit || activeDrag.current?.layout !== geometry) cancelDrag();
  }, [edit, geometry]);
  useEffect(() => {
    function escape(e: KeyboardEvent) { if (e.key === "Escape") cancelDrag(); }
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  const onDown = (e: ReactPointerEvent, id: string, mode: Drag["mode"]) => {
    if (!edit || saving || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    const r = rooms.find(room => room.id === id);
    const floor = e.currentTarget.closest<HTMLElement>(".fp-floor");
    if (!r || !floor) return;
    e.preventDefault();
    cancelDrag();
    floor.setPointerCapture(e.pointerId);
    const rect = floor.getBoundingClientRect();
    const d = {
      id, mode, pointer:e.pointerId, floor, layout:geometry,
      sx:(e.clientX-rect.left)*floor.offsetWidth/rect.width,
      sy:(e.clientY-rect.top)*floor.offsetHeight/rect.height,
      start:{x:r.x,y:r.y,w:r.w,h:r.h}, dx:0,dy:0,live:false,
    };
    activeDrag.current = d;
    setDrag(d);
  };
  function track(e: ReactPointerEvent) {
    const d = activeDrag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const rect = d.floor.getBoundingClientRect();
    if (!edit || !rect.width || !rect.height || d.layout !== geometry ||
        (e.type === "pointermove" && !(e.buttons & 1))) {
      cancelDrag();
      return;
    }
    const dx = (e.clientX-rect.left)*d.floor.offsetWidth/rect.width-d.sx;
    const dy = (e.clientY-rect.top)*d.floor.offsetHeight/rect.height-d.sy;
    const live = d.live || Math.abs(dx)+Math.abs(dy)>4;
    if (e.type === "pointermove") {
      activeDrag.current = {...d,dx,dy,live};
      setDrag(activeDrag.current);
      return;
    }
    cancelDrag();
    if (!live || e.type !== "pointerup") return;
    const box = placement(d.start,d.mode,dx/stepX,dy/stepY);
    changeLayout(insertRoom(rooms,d.id,box));
  }
  const changeLayout = (next: Room[]) => office ? office.changeLayout(next) : onChange(next);
  const historyButtons = office && <LayoutHistoryButtons undo={office.undoLayout} redo={office.redoLayout}
    canUndo={office.layoutHistory.past.length > 0} canRedo={office.layoutHistory.future.length > 0} />;

  async function finish() {
    cancelDrag();
    setSaving(true);
    try {
      if (office) await waitForFloor(office.team);
      setEditing(false);
    } catch {
      // beginSave reports the error and restores the last confirmed layout.
    } finally { setSaving(false); }
  }

  const removeRoom = (id: string) => {
    changeLayout(rooms.filter((r) => r.id !== id));
    setConfirmDel(null);
  };

  const editRoom = rooms.find((r) => r.id === editId) ?? null;
  const roomToDelete = rooms.find((r) => r.id === confirmDel);
  const departments = rooms.filter(room => !room.hidden && room.kind === "desks");
  const staff = departments.flatMap(room => room.agents.map(agent => ({ agent, roomId: room.id })));
  const onDuty = staff.filter(({agent, roomId}) => !attendance || agentAttendance(attendance, roomId, agent.id) === true).length;
  const waitingForSetup = staff.filter(({agent}) => agent.status === "setup").length;
  const done = jobSummary?.filter(item => item.status === "completed" || item.status === "human_approved").reduce((sum,item) => sum + item.count,0) ?? 0;
  const running = jobSummary?.filter(item => item.status === "running" || item.status === "team_review").reduce((sum,item) => sum + item.count,0) ?? 0;
  const total = jobSummary?.filter(item => item.status !== "canceled").reduce((sum,item) => sum + item.count,0) ?? 0;
  const progress = total ? Math.round(done * 100 / total) : 0;
  const progressLabel = paused ? "일시정지" : !clockedIn ? "출근 대기" : total && done === total ? "오늘 업무 완료" : total ? "오늘 업무 진행" : "업무 대기";

  return (
    <div className={`fp-editor ${edit ? "editing" : ""}`}>
      <div className="fp-bar" role="toolbar" aria-label="라이브 사무실 조작">
        {edit ? (
          <>
            <span className="muted fp-hint">
              방을 옮기거나 오른쪽 아래 모서리를 끌어 넓히면 주변 방이 옆이나 아래로 이동해요.
            </span>
            {historyButtons}
            <button className="btn-s ghost" disabled={saving} onClick={() => {
              cancelDrag();
              if (office) office.changeLayout(null);
            }}>
              기본 배치로
            </button>
            <button className="btn-s primary" disabled={saving} onClick={finish}>
              {saving ? "저장 중…" : "완료"}
            </button>
          </>
        ) : (
          <>
            <div className="fp-day-bar">
            {office && (!office.allClockedIn || !timer) && (
              <button className="btn-s primary" disabled={!office.attendanceControls.ready || office.attendanceControls.busy}
                onClick={office.clockIn}>오늘 업무 시작하기</button>
            )}
            <button type="button" className="btn-s" aria-pressed={paused}
              disabled={office ? !timer || !office.attendance.all || office.attendanceControls.busy : !clockedIn}
              title={office ? "출근 타이머와 사무실 애니메이션 제어" : "사무실 애니메이션 재생 제어"}
              onClick={() => office ? void office.changeWorkTimer(paused ? "resume" : "pause") : setAnimationPaused(value => !value)}>
              {paused ? "재생" : "일시정지"}
            </button>
            {onOpen && (
              <span className="fp-more" ref={moreMenu}>
                <button className="btn-s" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                  더보기 <span aria-hidden="true">▾</span>
                </button>
                {moreOpen && (
                  <span className="fp-menu" role="menu">
                    {(
                      [
                        ["staff", "직원 관리"],
                        ["depts", "부서 관리"],
                        null,
                        ["ceo", "대표와의 대화"],
                        ...(loungeRoom(rooms) ? [["lounge", "AI 라운지"]] : []),
                        ["connect", "연결센터"],
                        null,
                        ["calendar", "캘린더"],
                        ["results", "결과물"],
                      ] as ([OfficeWindowKind, string] | null)[]
                    ).map((it, i) =>
                      it ? (
                        <button
                          key={it[0]}
                          role="menuitem"
                          onClick={() => {
                            onOpen(it[0]);
                            setMoreOpen(false);
                          }}
                        >
                          {it[1]}
                        </button>
                      ) : (
                        <hr key={`hr${i}`} />
                      ),
                    )}
                  </span>
                )}
              </span>
            )}
              <div className="fp-day-progress">
                <strong>{progressLabel} · {progress}%</strong>
                <progress aria-label="오늘 업무 진행률" max={100} value={progress}/>
              </div>
              <div className="fp-day-metrics muted">근무 {onDuty} · 완료 {done} · 진행 {running} · 연동 대기 {waitingForSetup}</div>
            </div>
            {office && clockedIn && (
              <button className="btn-s" disabled={!office.attendanceControls.ready || office.attendanceControls.busy} onClick={office.clockOut}>전체 퇴근</button>
            )}
            {office && departments.length > 0 && (
              <button type="button" className="btn-s" aria-haspopup="dialog"
                onClick={() => setSchedule("picker")}>부서·직원 출퇴근</button>
            )}
            {historyButtons}
            {!narrow && (
              <button className="btn-s" onClick={() => setEditing(true)}>
                배치 편집
              </button>
            )}
          </>
        )}
        <span className="fp-zoom" role="group" aria-label="평면도 확대·축소">
          <button type="button" className="btn-s sm" aria-label="축소" disabled={zoom<=0.5}
            onClick={() => camera.current?.change(-1)}>−</button>
          <button type="button" className="btn-s sm" title="화면에 맞추기" aria-label="화면에 맞추기"
            onClick={() => camera.current?.change(0)}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="btn-s sm" aria-label="확대" disabled={zoom>=4}
            onClick={() => camera.current?.change(1)}>＋</button>
        </span>
      </div>

      {office?.layoutError && <p role="alert">{office.layoutError}</p>}
      <div
        ref={wrap}
        className="fp-scale"
        style={{ height: (height + 8) * scale }}
      >
        <div
          className="fp-floor"
          style={
            {
              width: width + 8,
              "--hall-tile": `url(${HALL_TILE})`,
              transform: scale < 1 ? `scale(${scale})` : undefined,
              height,
              ["--col" as string]: `${colW}px`,
              ["--stepx" as string]: `${stepX}px`,
              ["--stepy" as string]: `${stepY}px`,
              ["--row" as string]: `${ROW}px`,
              ["--pad" as string]: `${PAD}px`,
              ["--inv" as string]: String(Math.min(2.4, 1 / scale)),
            } as CSSProperties
          }
          onPointerMove={track}
          onPointerUp={track}
          onPointerCancel={track}
          onLostPointerCapture={e => { if (activeDrag.current?.pointer === e.pointerId) cancelDrag(); }}
          onDragStart={e => { if (edit) e.preventDefault(); }}
        >
          {edit && <div className="fp-grid" aria-hidden="true" />}
          {preview && (
            <div className="fp-ghost" style={px(preview)} aria-hidden="true" />
          )}
          {width > 0 && (
            <div
              key={replay}
              data-reordering={activeId ? "" : undefined}
              className={replay ? "fp-rooms replay" : "fp-rooms"}
            >
              {shown.map((r) => {
                const isDrag = edit && drag?.id === r.id && drag.live;
                const style = {
                  ...px(isDrag ? drag!.start : r),
                  ["--floor" as string]: r.floor,
                  backgroundImage: `url(${tileFor(r.floor)})`,
                } as CSSProperties;
                if (isDrag && drag!.mode === "move")
                  style.transform = `translate(${drag!.dx}px, ${drag!.dy}px)`;
                if (isDrag && drag!.mode === "size") {
                  style.width = Math.min(
                    (COLS - drag!.start.x) * stepX - GAP,
                    Math.max(3 * stepX - GAP, (style.width as number) + drag!.dx),
                  );
                  style.height = Math.max(
                    3 * ROW + 2 * GAP,
                    (style.height as number) + drag!.dy,
                  );
                }
                const st = roomStatus(r, rooms);
                const alert = (r.approvals ?? 0) > 0;
                // Older HQ layouts may still have the original department badges.
                const legacyBadge = office?.team === "hq" && (
                  ((r.id === "yt" || r.id === "kr") && r.tag?.text === r.id.toUpperCase()) ||
                  (r.id === "market" && r.tag?.text === "막힘" && r.tag.tone === "dark")
                );
                // 이름표는 벽 장식 위, 자리에 앉은 직원(이름표 포함) 아래
                const labelZ = { zIndex: Math.round((style.top as number) + 100) };
                return (
                  <div
                    key={r.id}
                    data-floor-room={r.id}
                    className={`fp-room k-${r.kind} ${alert ? "alert" : ""} ${sel === r.id ? "on" : ""} ${isDrag ? "dragging" : ""}`}
                    style={style}
                    onPointerDown={(e) => onDown(e, r.id, "move")}
                  >
                    <button
                      type="button"
                      className="fp-hit"
                      onClick={() => !edit && onPick(r.id)}
                      aria-pressed={sel === r.id}
                      aria-label={`${r.name} — ${DESK_LABEL[st]}${alert ? ` · 결재 ${r.approvals}건` : ""}`}
                      tabIndex={edit ? -1 : 0}
                    />
                    <span className="fp-name" style={labelZ}>
                      <RoomIcon name={roomIcon(r)}/>
                      {r.name}
                      <i className="fp-dot" style={{ background: DOT[st] }} />
                    </span>
                    {alert && (
                      <span className="fp-kyul" style={labelZ}>결재 {r.approvals}</span>
                    )}
                    {r.tag && !legacyBadge && (
                      <span className={`fp-tag ${r.tag.tone}`}>
                        {r.tag.text}
                      </span>
                    )}
                    {plans.get(r.id) && <RoomFurniture plan={plans.get(r.id)!} top={px(r).top as number} />}
                    <span
                      className="fp-tools"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="fp-tool"
                        aria-label={`${r.name} 안쪽 수정`}
                        title={r.kind === "desks" ? "데스크 · 에이전트 수정" : "공간 설정"}
                        onClick={() => setEditId(r.id)}
                      >
                        <Pencil />
                      </button>
                      <button
                        type="button"
                        className="fp-tool"
                        aria-label={`${r.name} 지우기`}
                        title="셀 지우기"
                        onClick={() => setConfirmDel(r.id)}
                      >
                        <Minus />
                      </button>
                    </span>
                    {office && r.kind === "desks" && !edit && (
                      <div className="fp-attendance-row" onPointerDown={e => e.stopPropagation()}>
                        <button type="button" className="fp-attendance" aria-label={`${r.name} 출근 상태`}
                          disabled={!office.attendanceControls.ready || office.attendanceControls.busy}
                          aria-pressed={office.roomAttendance(r.id)}
                          title={office.roomAttendance(r.id) ? `${r.name} 퇴근시키기` : `${r.name} 출근시키기`}
                          onClick={() => void office.setRoomAttendance(r.id, !office.roomAttendance(r.id))}>
                          {office.roomAttendance(r.id) ? "출근 중" : "퇴근 상태"}
                        </button>
                        <button type="button" className="fp-attendance" aria-label={`${r.name} 출퇴근 예약`}
                          onClick={() => setSchedule({ scope: "room", id: r.id, name: r.name })}>출퇴근 예약</button>
                      </div>
                    )}
                    {edit && (
                      <span
                        className="fp-size"
                        role="presentation"
                        onPointerDown={(e) => onDown(e, r.id, "size")}
                      />
                    )}
                  </div>
                );
              })}
              {shown.map((r) => {
                const b = px(r);
                return (
                  <i
                    key={`door-${r.id}`}
                    className="fp-door"
                    style={{
                      left: (b.left as number) + (b.width as number) / 2 - 17,
                      top: (b.top as number) + (b.height as number) - 5,
                    }}
                    aria-hidden="true"
                  />
                );
              })}
              {visibleScripts.length > 0 && (
                <div className={edit || drag ? "oa-hide" : undefined}>
                  <AgentLayer key={replay} scripts={visibleScripts} activeWork={activeWork} paused={paused || edit} walkIn={replay > 0}
                    onPick={onAgent && !edit ? (id) => rooms.some((r) => r.agents.some((a) => a.id === id)) && onAgent(id) : undefined} />
                </div>
              )}
              <button
                type="button"
                className="fp-add"
                hidden={!!activeId}
                style={px(addSlot)}
                onClick={onAddRoom}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span aria-hidden="true">+</span>
                <span>셀 추가</span>
              </button>
            </div>
          )}
          <span className="fp-sign" aria-hidden="true">
            REMAX YC REALTY · {teamLabel}
          </span>
        </div>
      </div>

      {office?.attendanceControls.error && !schedule && <p role="alert">{office.attendanceControls.error}</p>}
      {schedule && office && <AttendanceDialog
        {...(schedule === "picker" ? { rooms: departments } : { subject: schedule })}
        controls={office.attendanceControls} onClose={() => setSchedule(null)}/>}
      {roomToDelete && <DeleteRoomDialog room={roomToDelete} onCancel={() => setConfirmDel(null)} onDelete={() => removeRoom(roomToDelete.id)} />}
      {editRoom && (
        <RoomEditor
          key={editRoom.id}
          room={editRoom}
          occupiedLooks={roomLooks(rooms.filter(room => room.id !== editRoom.id))}
          onCancel={() => setEditId(null)}
          onSave={async (next) => {
            if (office) {
              const error = await office.saveRoomSettings(next);
              if (error) return error;
            } else onChange(rooms.map(room => room.id === next.id ? next : room));
            setEditId(null);
            return null;
          }}
        />
      )}
    </div>
  );
}

// ── 연필: 방 안쪽 수정 ──────────────────────────────────
export function RoomEditor({
  room,
  onSave,
  onCancel,
  creating = false,
  onBack,
  occupiedLooks = [],
}: {
  room: Room;
  onSave: (r: Room) => void | Promise<string | null>;
  onCancel: () => void;
  creating?: boolean;
  onBack?: () => void;
  occupiedLooks?: number[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [d, setD] = useState<Room>(room);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isDepartment = d.kind === "desks";
  const createLabel = { meeting: "대표실", conference: "회의실", lounge: "라운지", shared: "공용 공간", desks: "팀 전용 부서" }[d.kind];
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const set = (p: Partial<Room>) => setD((x) => ({ ...x, ...p }));
  const setAgent = (i: number, p: Partial<FloorAgent>) =>
    setD((x) => ({
      ...x,
      agents: x.agents.map((a, n) => (n === i ? { ...a, ...p } : a)),
    }));
  const addAgent = () => {
    setD((x) => {
      const n = x.agents.length + 1;
      const id = `desk-${crypto.randomUUID()}`;
      return {
        ...x,
        agents: [
          ...x.agents,
          {
            id,
            name: `에이전트 ${n}`,
            color: AGENT_COLORS[n % AGENT_COLORS.length],
            look: randomAgentLook([...occupiedLooks, ...roomLooks([x])]),
            role: "역할",
            log: "아직 가동 전",
            status: "setup",
            last: "—",
            next: "설정 후",
          },
        ],
      };
    });
  };

  return (
    <dialog ref={dialog} className="fp-room-editor" aria-labelledby={titleId} onClose={onCancel}
      onCancel={event => { if (saving) event.preventDefault(); }}>
      <form
        className="fp-sheet"
        onSubmit={async (event) => {
          event.preventDefault();
          if (saving) return;
          const name = d.name.trim() || (creating ? "" : room.name);
          if (!name) return;
          setSaving(true);
          setError("");
          try {
            const message = await onSave({ ...d, name });
            if (message) setError(message);
          } catch {
            setError("셀을 저장하지 못했어요. 다시 시도해 주세요.");
          } finally {
            setSaving(false);
          }
        }}
      >
        <header className="fp-sheet-head">
          <b id={titleId}>{creating ? `${createLabel} 추가` : `${room.name} 수정`}</b>
          <button type="button" className="btn-s ghost" disabled={saving} onClick={() => dialog.current?.close()}>
            닫기
          </button>
        </header>
        <div className="fp-form2">
          <label className="field">
            <span>{isDepartment ? "부서 이름" : "공간 이름"}</span>
            <input
              autoFocus
              required={creating}
              maxLength={120}
              placeholder={d.kind === "shared" ? "예: 교육실" : undefined}
              value={d.name}
              onChange={(e) => set({ name: e.target.value })}
            />
          </label>
          <label className="field">
            <span>한 줄 설명</span>
            <input
              maxLength={500}
              value={d.sub}
              onChange={(e) => set({ sub: e.target.value })}
            />
          </label>
        </div>
        <label className="field">
          <span>{isDepartment ? "이 부서가 하는 일" : "공간 용도"}</span>
          <input
            maxLength={2000}
            value={d.desc}
            onChange={(e) => set({ desc: e.target.value })}
          />
        </label>
        <fieldset className="fp-colors">
          <legend>바닥색</legend>
          {FLOOR_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`바닥색 ${c}`}
              aria-pressed={d.floor === c}
              className={d.floor === c ? "on" : ""}
              style={{ background: c }}
              onClick={() => set({ floor: c })}
            />
          ))}
        </fieldset>

        <RoomIconPicker value={d.icon} fallback={roomIcon({ ...d, icon: undefined })} onPick={icon => set({ icon })}/>

        {isDepartment ? (
          <div className="stack" style={{ gap: 8 }}>
            <div className="fp-sheet-head">
              <b>데스크 · 에이전트 {d.agents.length}</b>
              <button type="button" className="btn-s" onClick={addAgent}>
                + 데스크 추가
              </button>
            </div>
            {d.agents.map((a, i) => (
              <div key={a.id} className="fp-agent-row">
                <span className="desk-no">DESK {i + 1}</span>
                <input
                  aria-label="에이전트 이름"
                  value={a.name}
                  onChange={(e) => setAgent(i, { name: e.target.value })}
                />
                <input
                  aria-label="주 역할"
                  value={a.role}
                  onChange={(e) => setAgent(i, { role: e.target.value })}
                />
                <input
                  aria-label="지금 하는 일"
                  value={a.log}
                  onChange={(e) => setAgent(i, { log: e.target.value })}
                />
                <select
                  aria-label="상태"
                  value={a.status}
                  onChange={(e) =>
                    setAgent(i, { status: e.target.value as DeskStatus })
                  }
                >
                  {(Object.keys(DESK_LABEL) as DeskStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {DESK_LABEL[s]}
                    </option>
                  ))}
                </select>
                <select className="fp-agent-color" aria-label="직원 색" value={AGENT_COLORS.includes(a.color) ? a.color : ""} onChange={e => setAgent(i, { color:e.target.value })}>
                  <option value="" disabled>기존 색</option>
                  {AGENT_COLORS.map(c => <option key={c} value={c}>{c.toUpperCase()}</option>)}
                </select>
                <label className="fp-lead">
                  <input
                    type="checkbox"
                    checked={!!a.lead}
                    onChange={(e) => setAgent(i, { lead: e.target.checked })}
                  />
                  팀장
                </label>
                <button
                  type="button"
                  className="fp-tool solid"
                  aria-label={`${a.name} 데스크 빼기`}
                  onClick={() =>
                    set({ agents: d.agents.filter((_, n) => n !== i) })
                  }
                >
                  <Minus />
                </button>
                <AgentCharacterPicker agent={a} occupiedLooks={[...occupiedLooks, ...roomLooks([d])]}
                  onChange={look => setAgent(i, { look })} disabled={saving}/>
              </div>
            ))}
            {d.agents.length === 0 && (
              <p className="muted" style={{ margin: 0 }}>
                데스크가 없어요. + 데스크 추가로 만들어요.
              </p>
            )}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {d.kind === "meeting"
              ? "각 부서가 올린 제안을 대표실 결재함에서 확인해요."
              : "공용 공간은 고정 데스크 없이 사용해요."}
          </p>
        )}

        {error && <p className="fp-room-save-error" role="alert">{error}</p>}
        <footer className="fp-sheet-foot">
          {onBack && <button type="button" className="btn-s ghost fp-room-back" disabled={saving} onClick={onBack}>유형 다시 선택</button>}
          <button type="button" className="btn-s ghost" disabled={saving} onClick={() => dialog.current?.close()}>
            취소
          </button>
          <button type="submit" className="btn-s primary" disabled={saving || (creating && !d.name.trim())}>
            {saving ? "저장 중" : "저장"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

// ── 부서 조직도 ───────────────────────────────────────
type AppearanceTarget = { roomId: string; agentId?: string };
type Appearance = { name: string; color: string | null; look?: number };

function EditAppearanceButton({ name, type, onClick }: { name: string; type: "부서" | "데스크"; onClick: () => void }) {
  const label = `${name} ${type} 편집`;
  return <button type="button" className="desk-edit-button" aria-label={label} title={label} onClick={onClick}><Pencil/></button>;
}

const ROOM_STATUS_ORDER = ["idle", "run", "approval", "approved"] as const;
type RoomStatus = (typeof ROOM_STATUS_ORDER)[number];
const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  idle: DESK_LABEL.idle, run: DESK_LABEL.run, approval: DESK_LABEL.approval, approved: "승인 완료",
};

function RoomStatusDot({ status }: { status: RoomStatus }) {
  return <span className="room-status-dot" data-status={status} aria-hidden="true"/>;
}

export function DepartmentStatusLegend() {
  return <ul className="department-status-legend" role="list" aria-label="작업 현황 범례">
    {ROOM_STATUS_ORDER.map(status => <li key={status}>
      <RoomStatusDot status={status}/>{ROOM_STATUS_LABEL[status]}
    </li>)}
  </ul>;
}

function RoomBubble({ room, selected, onPick, statuses }: {
  room: Room; selected: boolean; onPick: () => void; statuses?: RoomStatus[];
}) {
  const descriptionId = useId();
  return <button type="button" className="fp-room-node" aria-label={room.name}
    aria-describedby={statuses?.length ? descriptionId : undefined}
    aria-pressed={selected} onClick={onPick}
    style={{ "--room-tint": room.floor } as CSSProperties}>
    <span className="fp-room-node-title">
      <span className="fp-room-icon-tile"><RoomIcon name={roomIcon(room)}/></span>
      <b>{room.name}</b>
    </span>
    {statuses
      ? statuses.length > 0 && <>
        <span className="room-status-dots">
          {statuses.map(status => <RoomStatusDot status={status} key={status}/>)}
        </span>
        <span id={descriptionId} hidden>{statuses.map(status => ROOM_STATUS_LABEL[status]).join(", ")}</span>
      </>
      : room.sub && <small>{room.sub}</small>}
  </button>;
}

export function DepartmentHierarchy({ team, rooms, selected, onPick }: {
  team: TeamId; rooms: Room[]; selected: string | null; onPick: (id: string) => void;
}) {
  if (!rooms.length) return null;
  const byPosition = (a: Room, b: Room) => a.y - b.y || a.x - b.x;
  const ordered = [...rooms].sort(byPosition);
  const boss = ordered.find(room => room.kind === "meeting");
  const chief = team === "hq" ? ordered.find(room => room.kind === "desks" && room.id === "chief") : undefined;
  const departments = ordered.filter(room => room.kind === "desks" && room !== chief)
    .sort((a, b) => Number(Boolean(a.final)) - Number(Boolean(b.final)) || (a.stage ?? Infinity) - (b.stage ?? Infinity) || byPosition(a, b));
  const shared = ordered.filter(room => room.kind !== "desks" && room !== boss);
  const leadership = [boss, chief].filter((room): room is Room => Boolean(room));

  const node = (room: Room) => <RoomBubble key={room.id} room={room} selected={selected === room.id} onPick={() => onPick(room.id)}/>;
  const branchSize = 5;
  const rows = Array.from({ length: Math.ceil(departments.length / branchSize) },
    (_, index) => departments.slice(index * branchSize, (index + 1) * branchSize));
  const connected = leadership.length > 0;
  return (
    <section className="fp-depts" aria-label="부서 조직도">
      {connected && <div className="fp-room-leadership" role="group" aria-label="대표 및 총괄">
        {leadership.map((room, index) => <div className="fp-room-tier" key={room.id}>
          {index > 0 && <span className="fp-room-level-arrow" aria-hidden="true"/>}
          {node(room)}
        </div>)}
      </div>}
      {rows.length > 0 && <div className="fp-room-branches" role="group" aria-label="부서"
        data-connected={connected} data-wrap={rows.length > 1}>
        {connected && <span className="fp-room-trunk" aria-hidden="true"/>}
        {rows.map(row => <div className="fp-branch-row" key={row[0].id}
          style={{ "--branch-count": row.length } as CSSProperties}>
          {row.map(room => <div className="fp-branch-node" key={room.id}>{node(room)}</div>)}
        </div>)}
      </div>}
      {shared.length > 0 && <div className="fp-room-shared" role="group" aria-label="공용 공간">
        <span>공용 공간</span>
        <div className="fp-btns">{shared.map(node)}</div>
      </div>}
    </section>
  );
}

function AppearanceEditor({ room, agent, occupiedLooks, onClose, onSave }: {
  room: Room; agent?: FloorAgent; occupiedLooks: number[]; onClose: () => void; onSave: (appearance: Appearance) => Promise<string | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [name, setName] = useState(agent?.name ?? room.name);
  const [color, setColor] = useState(agent ? agent.deskColor ?? null : room.floor);
  const [look, setLook] = useState<number>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return <dialog className="desk-appearance-dialog" ref={dialog} aria-labelledby={titleId} onClose={onClose}
    onCancel={event => { if (saving) event.preventDefault(); }}>
    <form className="fp-sheet" onSubmit={async event => {
      event.preventDefault();
      if (!name.trim() || saving) return;
      setSaving(true);
      setError("");
      const failure = await onSave({ name: name.trim(), color, look });
      if (failure) {
        setError(failure);
        setSaving(false);
      } else dialog.current?.close();
    }}>
      <h3 id={titleId}>{agent ? "데스크 편집" : "부서 편집"}</h3>
      <label className="field">
        <span>{agent ? "에이전트 이름" : "부서 이름"}</span>
        <input autoFocus required maxLength={120} value={name} onChange={event => setName(event.target.value)} disabled={saving}/>
      </label>
      <div className="desk-appearance-color">
        <label className="field">
          <span>{agent ? "데스크 색상" : "부서 색상"}</span>
          <input type="color" value={color ?? room.floor} onChange={event => setColor(event.target.value)} disabled={saving}/>
        </label>
        {agent && <label className="desk-appearance-inherit">
          <input type="checkbox" checked={color === null} disabled={saving} onChange={event => setColor(event.target.checked ? null : room.floor)}/>
          부서 색 사용
        </label>}
      </div>
      {agent && <AgentCharacterPicker agent={{ ...agent, look: look ?? agent.look }}
        occupiedLooks={occupiedLooks} onChange={setLook} disabled={saving}/>}
      {error && <p className="err-text" role="alert">{error}</p>}
      <footer className="fp-sheet-foot">
        <button type="button" className="btn-s" onClick={() => dialog.current?.close()} disabled={saving}>취소</button>
        <button type="submit" className="btn-s primary" disabled={!name.trim() || saving}>{saving ? "저장 중…" : "저장"}</button>
      </footer>
    </form>
  </dialog>;
}

const JOB_DESK_STATUS = { queued: "idle", running: "run", team_review: "run", awaiting_approval: "approval", needs_input: "idle" } as const;

function roomBubbleStatuses(rooms: Room[], approvals: ApprovalItem[], room: Room, counts: OfficeJobCount[]): RoomStatus[] {
  if (room.kind === "lounge") return idleOf(rooms).length > 0 ? ["idle"] : [];
  if (room.kind === "conference" || room.kind === "shared") return [];
  const agents = room.kind === "desks" ? room.agents : [];
  const items = room.kind === "desks" ? approvals.filter(item => item.room === room.id) : approvals;
  const jobs = counts.filter(job => job.count > 0 && agents.some(agent => agent.id === job.agent));
  const present: Record<RoomStatus, boolean> = {
    idle: agents.some(agent => agent.status === "idle"),
    run: agents.some(agent => agent.status === "run"),
    approval: agents.some(agent => agent.status === "approval") || items.some(item => item.status === "pending"),
    approved: items.some(item => item.status === "approved"),
  };
  return ROOM_STATUS_ORDER.filter(status => present[status] || jobs.some(job => JOB_DESK_STATUS[job.status] === status));
}

export function DepartmentDesks({ office, roomChoices, onOpen, inboxId, onAddDepartment, hierarchy, detailsRef }: {
  office: TeamOffice;
  roomChoices: Room[];
  onOpen: (kind: OfficeWindowKind) => void;
  inboxId: string;
  onAddDepartment: () => void;
  hierarchy: ReactNode;
  detailsRef: (node: HTMLDivElement | null) => void;
}) {
  const [edit, setEdit] = useState<AppearanceTarget | null>(null);
  const approvals = useApprovalItems(office.team);
  const { data: jobCounts } = useManagementData<OfficeJobCount[]>("office-job-counts", { team: office.team });
  const editingRoom = office.visibleRooms.find(room => room.id === edit?.roomId);
  const editingAgent = editingRoom?.agents.find(agent => agent.id === edit?.agentId);

  return <div className="department-desks">
    <div className="department-overview">
      <Panel title="부서 · 데스크" className="department-desk-panel"
        action={<button type="button" className="btn-s" onClick={onAddDepartment}>+ 부서 추가</button>}>
        <DepartmentStatusLegend/>
        {roomChoices.length > 0 && <div className="department-desk-rooms" role="group" aria-label="데스크 방 선택">
          {roomChoices.map(room => <RoomBubble key={room.id} room={room}
            selected={office.sel === room.id} onPick={() => office.setSel(room.id)}
            statuses={roomBubbleStatuses(office.visibleRooms, approvals, room, jobCounts ?? [])}/>)}
        </div>}
        <div className="desks-actions">
          <a className="btn-s" href={`#${inboxId}`}>결재함으로 이동</a>
          <button type="button" className="btn-s" onClick={office.doReplay}>업무 재생</button>
        </div>
      </Panel>
      {hierarchy}
    </div>
    <div ref={detailsRef} tabIndex={-1} role="region" aria-label="부서 데스크 상세" className="desk-panel-target">
      <DeskBoard team={office.team} rooms={office.visibleRooms} sel={office.sel} jobCounts={jobCounts} onOpen={onOpen} onEdit={setEdit}/>
    </div>
    {edit && editingRoom && (!edit.agentId || editingAgent) && <AppearanceEditor room={editingRoom} agent={editingAgent} occupiedLooks={roomLooks(office.rooms)}
      onClose={() => setEdit(null)} onSave={appearance => office.saveAppearance(edit, appearance)}/>}
  </div>;
}

export function DepartmentApprovalInbox({ office, id, summary }: { office: TeamOffice; id: string; summary: OfficeApprovalSummary }) {
  const department = office.visibleRooms.find(room => room.id === office.sel && room.kind === "desks");
  return <div className="department-inbox-target" id={id} tabIndex={-1} role="region" aria-label="결재함">
    <Panel title={department ? `${department.name} 결재함` : "결재함"}>
      <ApprovalBox summary={summary} key={office.team} team={office.team} rooms={office.visibleRooms}
        room={department?.id ?? "all"} onRoom={room => {
          if (room !== "all") office.setSel(room);
          else if (department) office.setSel(null);
        }}/>
    </Panel>
  </div>;
}

// ── 데스크 목록 ────────────────────────────────────────
function DeskCard({
  a,
  n,
  tint,
  roomName,
  counts,
  onEdit,
  share,
}: {
  a: FloorAgent;
  n: number;
  tint: string;
  roomName?: string;
  counts: OfficeJobCount[];
  onEdit?: () => void;
  share?: {team:"yt"|"kr"; room:string};
}) {
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");
  const hasJobs = counts.some(job => job.count > 0);
  const sharesWaitingNote = a.status === "idle" && a.log.trim() && !hasJobs;
  const canShare = share && (hasJobs || a.status !== "setup" && a.log.trim());
  async function shareWork() {
    if (!share || sharing) return;
    setSharing(true);
    setShareError("");
    try {
      const response = await fetch("/api/teams/office-canvas?work=1", {
        method: "POST",
        headers: {"Content-Type":"application/json"},
        body: JSON.stringify({action:"create", side:share.team, desk:{room:share.room, agent:a.id}}),
      });
      const body = await response.json();
      if (!response.ok || !body.item?.id) throw Error(body.error || "캔버스에 추가하지 못했어요.");
      window.location.assign("/team/cowork?as=" + share.team + "#work-" + encodeURIComponent(body.item.id));
    } catch (error) {
      setShareError(error instanceof Error ? error.message : "캔버스에 추가하지 못했어요.");
    } finally {
      setSharing(false);
    }
  }
  return (
    <article className={`desk-card ${a.status === "setup" ? "setup" : ""}`} style={{ "--room-tint": a.deskColor ?? tint } as CSSProperties}>
      <div className="desk-card-header">
        <span className="desk-no">
          DESK {n}
          {roomName ? ` · ${roomName}` : ""}
        </span>
        {share && <button type="button" className="btn-s sm desk-canvas-share"
          title={canShare ? contentOfficeNames[share.team === "yt" ? "kr" : "yt"] + (sharesWaitingNote ? "와 대기 메모 공유" : "와 현재 업무 공유") : "공유할 업무나 대기 메모 없음"}
          aria-label={a.name + "의 현재 업무를 캔버스에 추가"} disabled={!canShare || sharing}
          onClick={() => void shareWork()}>{sharing ? "공유 중…" : "캔버스에 추가"}</button>}
        {onEdit && <EditAppearanceButton name={a.name} type="데스크" onClick={onEdit}/>}
      </div>
      {share && (!canShare || sharesWaitingNote) && <small className="muted">{sharesWaitingNote ? "대기 메모로 공유" : "공유할 업무나 대기 메모 없음"}</small>}
      {shareError && <p role="alert">{shareError}</p>}
      <div className="desk-head">
        <b className="desk-name">
          <AgentPortrait look={looksFor(a.id, a.look)}/>
          <span>{a.name}</span>
        </b>
        <span className={`desk-st ${a.status}`}>{DESK_LABEL[a.status]}</span>
      </div>
      {a.role && <span className="muted desk-role">{a.role}</span>}
      <span className="desk-current"><small>지금 하는 일</small><span className="desk-log">{a.log || "배정된 업무 없음"}</span></span>
      {counts.some(job => job.count > 0) && <span className="desk-work-counts" aria-label="업무 상태별 건수">
        {counts.filter(job => job.count > 0).map(job => (
          <span key={job.status} className={`desk-st ${JOB_DESK_STATUS[job.status]}`}>
            {DESK_LABEL[JOB_DESK_STATUS[job.status]]} {job.count}건
          </span>
        ))}
      </span>}
      <span className="desk-foot">
        마지막 실행 {a.last} · 다음 {a.next}
      </span>
    </article>
  );
}

function DeskBoard({
  team,
  rooms,
  sel,
  jobCounts,
  onOpen,
  onEdit,
}: {
  team: TeamId;
  rooms: Room[];
  sel: string | null;
  jobCounts?: OfficeJobCount[];
  onOpen?: (w: OfficeWindowKind) => void;
  onEdit: (target: AppearanceTarget) => void;
}) {
  const selected = rooms.find(room => room.id === sel);
  const displayed = selected ? [selected] : rooms.filter(room => room.kind === "desks");
  if (!displayed.length) return <p className="muted">부서가 없어요. 평면도에서 부서를 추가할 수 있어요.</p>;

  return <div className="desk-sections">{displayed.map(room => {
    const lounge = room.kind === "lounge";
    const executive = room.kind === "meeting";
    const executiveAgent: FloorAgent = {
      id: `boss-${officeInfo(team).label}`, name: "대표", color: room.floor,
      role: "업무 조율 · 최종 결재", status: roomStatus(room, rooms), log: "", last: "—", next: "—",
    };
    const desks = lounge ? idleOf(rooms) : (executive && room.agents.length === 0 ? [executiveAgent] : room.agents)
      .map(agent => ({ room, agent }));
    return (
      <section className="desks" aria-label={`${room.name} 데스크`} key={room.id}>
        <div className="desks-room">
          <h3>{room.name}</h3>
          <EditAppearanceButton name={room.name} type="부서" onClick={() => onEdit({ roomId: room.id })}/>
        </div>
        {selected && <p className="desks-desc">
          {room.desc}
          {lounge && onOpen && (
            <button type="button" className="px-btn gold" style={{ marginLeft: 10 }} onClick={() => onOpen("lounge")}>
              AI 라운지 열기
            </button>
          )}
        </p>}

        {room.kind === "shared" ? null : room.kind === "conference" ? (
          <p className="muted">예약된 회의가 없어요. 여러 방이 함께 정할 일이 생기면 여기서 회의가 열려요.</p>
        ) : desks.length ? (
          <div className="desk-grid">
            {desks.map(({ agent, room: department }, i) => (
              <DeskCard
                key={agent.id}
                a={agent}
                n={i + 1}
                tint={department.floor}
                roomName={lounge ? department.name : undefined}
                counts={(jobCounts ?? []).filter(job => job.agent === agent.id)}
                share={!lounge && !executive && (team === "yt" || team === "kr") ? {team, room:department.id} : undefined}
                onEdit={agent === executiveAgent ? (onOpen ? () => onOpen("ceo") : undefined)
                  : () => onEdit({ roomId: department.id, agentId: agent.id })}
              />
            ))}
          </div>
        ) : (
          <p className="muted">
            {lounge ? "라운지에서 쉬는 에이전트가 없어요." : "데스크가 없어요. 평면도에서 이 방의 데스크를 추가할 수 있어요."}
          </p>
        )}
      </section>
    );
  })}</div>;
}

// 평면도 + 버튼 + 데스크 + 직원 · 부서 관리 창을 한 곳에서 쓰는 상태
export function useTeamOffice(team: TeamId) {
  const [savedRooms, saveRooms, layoutHistory, connection] = useFloorRooms(team);
  const { data: waiting } = useManagementData<{ agents: string[] }>("office-jobs", { team, waiting: "1" });
  const rooms = useMemo(() => {
    if (!waiting?.agents.length) return savedRooms;
    const idle = new Set(waiting.agents);
    return savedRooms.map(room => ({ ...room, agents: room.agents.map(agent => idle.has(agent.id)
      ? { ...agent, status: "idle" as const, log: "", next: "새 업무 대기" }
      : agent) }));
  }, [savedRooms, waiting]);
  const [layoutError, setLayoutError] = useState("");

  function saveLayout(rooms: Room[] | null, history: LayoutHistory) {
    setLayoutError(saveRooms(rooms, history) ? "" : "배치 기록을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.");
  }
  function changeLayout(next: Room[] | null) {
    const latest = floorRecord(readRaw(team));
    const current = withScheduleRoom(latest.rooms ?? templateRooms(team));
    if (layoutKey(current) !== layoutKey(rooms)) {
      const message = "다른 탭에서 배치가 바뀌었어요. 새 배치에서 다시 시도해 주세요.";
      setLayoutError(message);
      return message;
    }
    const edit = layoutEdit(current, next ?? resetPositions(current, templateRooms(team)));
    if (!edit.before.length && !edit.after.length) return null;
    const updated = restoreLayout(current, edit.before, edit.after);
    const result = connection.beginSave(updated, { past: [...latest.history.past, edit], future: [] });
    setLayoutError("error" in result ? result.error : "");
    return "confirmation" in result ? result.confirmation : result.error;
  }
  function stepLayout(direction: "undo" | "redo") {
    const latest = floorRecord(readRaw(team));
    const current = latest.rooms ?? templateRooms(team);
    const { past, future } = latest.history;
    const undo = direction === "undo";
    const edit = (undo ? past : future).at(-1);
    if (!edit) return;
    const next = undo ? restoreLayout(current, edit.after, edit.before) : restoreLayout(current, edit.before, edit.after);
    saveLayout(next, undo
      ? { past: past.slice(0, -1), future: [...future, layoutEdit(next, current)] }
      : { past: [...past, layoutEdit(current, next)], future: future.slice(0, -1) });
  }
  const [pick, setSel] = useState<string | null>(null);
  const [replay, setReplay] = useState(0);
  const attendanceControls = useAttendance(team);
  const attendance = attendanceControls.state;
  const roomAttendance = (roomId: string) => (attendance.rooms[roomId] ?? attendance.all) === true;
  const departments = rooms.filter(room => !room.hidden && room.kind === "desks");
  const agentsOn = departments.flatMap(room => room.agents.map(agent => agentAttendance(attendance, room.id, agent.id) === true));
  const clockedIn = attendance.all === true || departments.some(room => roomAttendance(room.id)) || agentsOn.includes(true);
  const allClockedIn = attendance.all === true && departments.every(room => roomAttendance(room.id)) && agentsOn.every(Boolean);
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set());
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const visibleRooms = useMemo(() => rooms.filter((r) => !r.hidden), [rooms]);
  const sel = visibleRooms.some(room => room.id === pick) ? pick : null;

  const toggle = (set: (fn: (s: Set<string>) => Set<string>) => void, id: string, on: boolean) =>
    set((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const resignations = useRef(new Map<string, number>());
  const updateAgent = (id: string, patch: Partial<FloorAgent>) =>
    saveRooms(latestRooms(team).map((r) => ({ ...r, agents: r.agents.map((a) => (a.id === id ? { ...a, ...(patch.log !== undefined && patch.log !== a.log ? { taskTools: undefined } : {}), ...patch } : a)) })));
  const patchRoom = (id: string, patch: Partial<Room>) => saveRooms(latestRooms(team).map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const saveConfirmedRooms = (updated: Room[]) => {
    const result = connection.beginSave(updated);
    return "confirmation" in result ? result.confirmation : Promise.resolve(result.error);
  };
  const saveRoomSettings = (room: Room) => {
    const current = latestRooms(team);
    if (!current.some(item => item.id === room.id)) return Promise.resolve("공간을 찾을 수 없어요.");
    return saveConfirmedRooms(current.map(item => item.id === room.id ? { ...room, x: item.x, y: item.y, w: item.w, h: item.h, hidden: item.hidden } : item));
  };

  const saveAgentProfile = async (roomId: string, agentId: string, fields: Partial<Pick<FloorAgent, "name" | "role">>) => {
    const current = latestRooms(team);
    const room = current.find(item => item.id === roomId && !item.hidden);
    if (!room?.agents.some(agent => agent.id === agentId)) return "직원을 찾을 수 없어요.";
    if (!Object.keys(fields).length) return null;
    return saveConfirmedRooms(current.map(item => item.id === roomId
      ? { ...item, agents: item.agents.map(agent => agent.id === agentId ? { ...agent, ...fields } : agent) }
      : item));
  };

  const saveAppearance = async ({ roomId, agentId }: AppearanceTarget, { name, color, look }: Appearance) => {
    const current = latestRooms(team);
    const room = current.find(item => item.id === roomId && !item.hidden);
    if (!room || (agentId && !room.agents.some(agent => agent.id === agentId))) {
      return "부서 또는 데스크를 찾을 수 없어요.";
    }
    const updated = agentId
      ? { ...room, agents: room.agents.map(agent => agent.id === agentId
        ? { ...agent, name, deskColor: color ?? undefined, ...(look !== undefined ? { look } : {}) }
        : agent) }
      : { ...room, name, floor: color ?? room.floor };
    return saveConfirmedRooms(current.map(item => item.id === roomId ? updated : item));
  };

  return {
    team,
    rooms,
    visibleRooms,
    layoutHistory,
    layoutError: connection.error || layoutError,
    floorReady: connection.ready,
    changeLayout,
    undoLayout: () => stepLayout("undo"),
    redoLayout: () => stepLayout("redo"),
    removeRoom: (id: string) => changeLayout(latestRooms(team).filter((r) => r.id !== id)),
    saveRooms,
    saveRoomSettings,
    saveAppearance,
    saveAgentProfile,
    sel,
    setSel,
    replay,
    doReplay: () => setReplay((n) => n + 1),
    clockedIn,
    allClockedIn,
    attendance,
    roomAttendance,
    attendanceControls,
    setRoomAttendance: (id: string, on: boolean) => attendanceControls.change({ scope: "room", id, action: "manual", on }),
    changeWorkTimer: (command: WorkTimerCommand) => attendanceControls.change({ scope: "office", id: "", action: "timer", command }),
    clockIn: async () => {
      if (await attendanceControls.change({ scope: "office", id: "", action: "timer", command: "start" })) {
        setReplay((n) => n + 1);
      }
    },
    clockOut: () => attendanceControls.change({ scope: "office", id: "", action: "manual", on: false }),
    leaving,
    fresh,
    updateAgent,
    patchRoom,
    /** 쉬게 ↔ 일 시키기 (쉬면 라운지로) */
    rest: (id: string, on: boolean) => {
      updateAgent(id, { status: on ? "idle" : "run" });
      toggle(setFresh, id, true);
      window.setTimeout(() => toggle(setFresh, id, false), 30000);
    },
    /** 퇴사: 출입구로 걸어 나가는 동안(약 7초) 취소할 수 있어요 */
    fire: (id: string) => {
      if (resignations.current.has(id)) return;
      toggle(setLeaving, id, true);
      const timer = window.setTimeout(() => {
        resignations.current.delete(id);
        saveRooms(latestRooms(team).map(room => ({ ...room, agents: room.agents.filter(agent => agent.id !== id) })));
        toggle(setLeaving, id, false);
      }, 7000);
      resignations.current.set(id, timer);
    },
    cancelFire: (id: string) => {
      window.clearTimeout(resignations.current.get(id));
      resignations.current.delete(id);
      toggle(setLeaving, id, false);
      toggle(setFresh, id, true); // 다시 들어와서 자리로
      window.setTimeout(() => toggle(setFresh, id, false), 30000);
    },
    /** 채용: 그 부서 자리로 걸어 들어와요 */
    hire: (roomId: string, info: { name: string; role: string }) => {
      const id = `h-${crypto.randomUUID()}`;
      const current = latestRooms(team);
      const n = current.reduce((acc, r) => acc + r.agents.length, 0);
      const look = randomAgentLook(roomLooks(current));
      saveRooms(
        current.map((r) =>
          r.id === roomId
            ? { ...r, agents: [...r.agents, { id, name: info.name, color: AGENT_COLORS[n % AGENT_COLORS.length], look, role: info.role || "역할", log: "첫 업무 준비", status: "run", last: "—", next: "출근 후" }] }
            : r,
        ),
      );
      toggle(setFresh, id, true);
      window.setTimeout(() => toggle(setFresh, id, false), 30000);
    },
  };
}
export type TeamOffice = ReturnType<typeof useTeamOffice>;
