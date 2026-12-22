"use client";

// 팀 사무실 평면도 아트 레이어
// 1) planRoom: 저장된 방 데이터(위치 · 크기 · 에이전트)를 보고 방 안 가구 · 좌석 · 동선을 계산 (방 기준 좌표)
//    - 좌석은 책상 '뒤'(북쪽). 앉으면 책상 상판 · 노트북이 앞 레이어로 하반신을 가려요.
//    - 방 동선: 문(아래 벽 가운데) → 아래 통로 → 왼쪽 통로 → 뒤쪽 통로(의자 위) → 자기 자리
// 2) AgentLayer: 출입구 → 복도 → 문 → 방 안 통로 → 좌석으로 걷고(방향별 걷기), 도착하면 앉아서 작업.
//    대기는 라운지에 서 있고, 결재를 올린 팀장은 대표실에 다녀와요. 일시정지 · 모션 감소 · 리플레이 지원.

import { memo, useEffect, useId, useRef } from "react";
import { cycleMs, FRAME, looksFor, rowOf, sheetUrl, SPRITES, spriteUrl, type ArtAction, type SpriteName } from "./office-art";
import { loungeRoom, type FloorAgent, type Room } from "./team-floor";

export const SPR = 0.9; // 가구 · 사람 크기 (키트 원본 대비)

export type Furn = { s: SpriteName; x: number; y: number; z: number; k?: number; dim?: boolean; key: string };
export type Seat = { agent: FloorAgent; x: number; y: number; laneY: number; k: number };
export type RoomPlan = { furn: Furn[]; seats: Seat[]; aisleX: number; bottomY: number; door: { x: number; y: number }; stands: { x: number; y: number }[]; boss?: { x: number; y: number } };

const FIRST_SEAT = 156;
const PITCH = 176;

export function planRoom(room: Room, w: number, h: number): RoomPlan {
  const furn: Furn[] = [];
  const seats: Seat[] = [];
  const bottomY = h - 30;
  const door = { x: w / 2, y: h };
  const add = (s: SpriteName, x: number, y: number, z: number, k = SPR, dim = false) => furn.push({ s, x, y, z, k, dim, key: `${s}-${furn.length}` });

  if (room.kind === "desks") {
    const n = room.agents.length;
    const left0 = 52;
    const usable = Math.max(120, w - left0 - 24);
    const preferredColumns = n < 4 ? n : Math.min(4, Math.ceil(Math.sqrt(n)));
    const rowsFit = Math.max(1, Math.floor((h - FIRST_SEAT - 70) / 100) + 1);
    const columns = Math.max(1, Math.ceil(n / rowsFit), Math.min(preferredColumns, Math.floor(usable / 112)));
    const rows = Math.max(1, Math.ceil(n / columns));
    const pitch = rows > 1 ? Math.min(PITCH, Math.max(80, (h - FIRST_SEAT - 70) / (rows - 1))) : PITCH;
    const span = Math.min(usable, columns * 196);
    const k = Math.min(1, span / (columns * 112), pitch / 125);
    room.agents.forEach((a, i) => {
      const r = Math.floor(i / columns);
      const c = i % columns;
      const x = left0 + (usable - span) / 2 + (c + 0.5) * span / columns;
      const y = Math.min(FIRST_SEAT, h - 66) + r * pitch;
      const setup = a.status === "setup";
      add("chair-navy", x, y + 4 * k, y - 1, SPR * k, setup);
      const deskZ = y + 46 * k;
      add(i % 2 ? "desk-walnut" : "desk-oak", x, y + 46 * k, deskZ, SPR * k);
      add(setup ? "laptop-silver-closed" : i % 3 === 2 ? "laptop-dark-open" : "laptop-silver-open", x - 14 * k, y + 8 * k, deskZ + 1, SPR * k);
      add("mug", x + 30 * k, y + 2 * k, deskZ + 1, SPR * k);
      seats.push({ agent: a, x, y, laneY: y - 50 * k, k });
    });
    add("plant-floor", w - 28, 96, 96);
    if (/자료|drive|아카이브/i.test(room.name + room.sub)) add("server-rack", w - 34, h - 16, h - 16);
    else add("cabinet", w - 34, h - 16, h - 16);
    add("wastebasket", w - 78, h - 14, h - 14);
    add("pinboard", Math.min(w - 90, w / 2 + 70), 46, 0);
  } else if (room.kind === "meeting") {
    add("bookshelf", 66, 92, 92);
    add("plant-floor", w - 28, 96, 96);
    add("chair-navy", w / 2, 92, 87);
    add("desk-reception", w / 2, 150, 150);
    add("laptop-silver-open", w / 2 - 30, 112, 151);
    add("sofa-burgundy", w - 62, h - 20, h - 20);
    add("clock", w / 2 + 90, 44, 0);
    const standY = Math.min(206, bottomY - 24);
    return { furn, seats, aisleX: 26, bottomY, door, boss: { x: w / 2, y: 88 }, stands: [-70, 70, -140, 140].map((dx) => ({ x: Math.max(40, Math.min(w - 40, w / 2 + dx)), y: standY })) };
  } else if (room.kind === "conference") {
    const k = Math.max(0.8, Math.min(2.2, (w - 140) / 182));
    const cy = Math.max(150, h / 2 + 40);
    add("whiteboard", w / 2 - 120, 76, 0);
    add("framed-landscape", w / 2 + 120, 50, 0);
    const n = Math.max(2, Math.floor((182 * k * SPR) / 60));
    for (let i = 0; i < n; i++) {
      const x = w / 2 - (182 * k * SPR) / 2 + ((i + 0.5) * (182 * k * SPR)) / n;
      add("chair-tan", x, cy - 94 * SPR * 0.55 + 6, cy - 60, SPR);
      add("chair-tan", x, cy + 52, cy + 52, SPR);
    }
    add("table-conference", w / 2, cy, cy, SPR * k);
    add("plant-floor", 32, 96, 96);
    add("plant-floor", w - 32, 96, 96);
  } else if (room.kind === "lounge") {
    add("sofa-burgundy", w * 0.3, 118, 118);
    add("table-coffee", w * 0.3, 160, 160);
    add("chair-lounge", Math.min(w - 120, w * 0.3 + 92), 156, 156);
    add("coffee-machine", w - 30, 92, 92);
    add("water-cooler", w - 74, 100, 100);
    add("plant-floor", 30, 100, 100);
    const stands: { x: number; y: number }[] = [];
    for (const y of [bottomY - 20, bottomY - 76]) for (let x = 60; x < w - 40; x += 120) stands.push({ x, y });
    return { furn, seats, aisleX: 26, bottomY, door, stands };
  } else if (room.kind === "shared") {
    add("pinboard", w / 2, 46, 0);
    add("plant-floor", w - 40, 100, 100);
    add("chair-lounge", w / 2 - 52, h / 2, h / 2);
    add("table-coffee", w / 2 + 36, h / 2 + 25, h / 2 + 25);
  }
  return { furn, seats, aisleX: 26, bottomY, door, stands: [] };
}

// ── 방 가구 그리기 (방 안 좌표) ───────────────────────────
export const RoomFurniture = memo(function RoomFurniture({ plan, top }: { plan: RoomPlan; top: number }) {
  return (
    <>
      {plan.furn.map((f) => {
        const sp = SPRITES[f.s];
        const k = f.k ?? SPR;
        return (
          // Use the original pixel sprite at its planned dimensions.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={f.key}
            className={`fa ${f.dim ? "dim" : ""}`}
            src={spriteUrl(f.s)}
            alt=""
            aria-hidden="true"
            draggable={false}
            loading="lazy"
            style={{ left: f.x - (sp.w * k) / 2, top: f.y - sp.h * k, width: sp.w * k, height: sp.h * k, zIndex: Math.round(top + f.z) }}
          />
        );
      })}
    </>
  );
});

// ── 걷는 에이전트 ────────────────────────────────────────
export type P = { x: number; y: number; k: number };
export type Leg = { path: P[]; pose: "sit" | "rest" | "stand" | "leave"; hold: number; destination?: string; note?: string };
/** force: 이 사람만 지금 걸어요 (새로 채용 · 퇴사로 나가는 중) */
export type Script = { id: string; roomId?: string; looks: number; name: string; lead?: boolean; first: Leg; loop: Leg[]; force?: boolean; setup?: boolean; work?: string; routes?:Record<string,Leg> };

type Live = { phase?:string; s: Script; legs: Leg[]; li: number; seg: number; pos: P; hold: number; action: ArtAction; mode: "wait" | "walk" | "pose" };

type LabelBox = { left: number; top: number; width: number; height: number };

function labelsOverlap(a: LabelBox, b: LabelBox) {
  const gap = 5;
  return a.left < b.left + b.width + gap && a.left + a.width + gap > b.left &&
    a.top < b.top + b.height + gap && a.top + a.height + gap > b.top;
}

function avatarBounds({ pos }: Live): LabelBox {
  const scale = pos.k * SPR;
  return {
    left: pos.x - FRAME.pivot[0] * scale, top: pos.y - FRAME.pivot[1] * scale,
    width: FRAME.w * scale, height: FRAME.h * scale,
  };
}

function bubbleSlot(avatar: LabelBox, width: number, height: number, bounds: LabelBox, occupied: LabelBox[], prior?: number) {
  const x = avatar.left + avatar.width / 2;
  const y = avatar.top + avatar.height / 2;
  const nearby = occupied.filter(box => labelsOverlap(bounds, box));
  const positions = [12, 44, 76, 108].flatMap(distance => [0, -36, 36, -72, 72].flatMap(offset => [
    { left: avatar.left + avatar.width + distance, top: y - height / 2 + offset, tail: "left" },
    { left: avatar.left - width - distance, top: y - height / 2 + offset, tail: "right" },
    { left: x - width / 2 + offset, top: avatar.top + avatar.height + distance, tail: "top" },
    { left: x - width / 2 + offset, top: avatar.top - height - distance, tail: "bottom" },
  ]));
  const ordered = prior === undefined ? positions.keys() : [prior, ...positions.keys()].filter((index, at) => index !== prior || at === 0);
  for (const index of ordered) {
    const { left, top, tail } = positions[index];
    const candidate = { left, top, width, height };
    if (left < bounds.left + 8 || top < bounds.top + 8
      || left + width > bounds.left + bounds.width - 8 || top + height > bounds.top + bounds.height - 8
      || nearby.some(box => labelsOverlap(candidate, box))) continue;
    return { candidate, index, tail };
  }
}

const SPEED = 170; // 설계 px / 초

function stepDir(a: P, b: P): ArtAction {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "walk-east" : "walk-west";
  return dy >= 0 ? "walk-south" : "walk-north";
}

function settleAt(l: Live, leg: Leg) {
  const end = leg.path[leg.path.length - 1];
  l.pos = { ...end };
  l.action = (leg.pose === "sit" || leg.pose === "rest") ? "work-seated-south" : "idle-front";
}

export const AgentLayer = memo(function AgentLayer({ scripts, activeWork, paused, walkIn, onPick }: {
  scripts: Script[]; activeWork?: ReadonlyMap<string, string>; paused: boolean; walkIn: boolean; onPick?: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const nameLayer = useRef<HTMLDivElement>(null);
  const statusId = useId();
  const workRef = useRef(activeWork);
  useEffect(() => { workRef.current = activeWork; }, [activeWork]);
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  // 처음 열 때(와 업무 재생으로 다시 마운트될 때)만 출입구에서 걸어 들어오고, 배치를 고친 뒤에는 바로 자리에
  const firstRun = useRef(true);
  const retained=useRef(new Map<string,Live>());

  useEffect(() => {
    const el = host.current;
    const overlay = nameLayer.current;
    if (!el || !overlay) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const nodes = new Map<string, HTMLElement>();
    el.querySelectorAll<HTMLElement>("[data-ag]").forEach((n) => nodes.set(n.dataset.ag!, n));

    const walkNow = walkIn && firstRun.current;
    firstRun.current = false;
    const lives: Live[] = scripts.map((s, i) => {
      const prior=retained.current.get(s.id);
      if(prior?.phase&&s.routes&&prior.s.first.path.at(-1)?.x===s.first.path.at(-1)?.x&&prior.s.first.path.at(-1)?.y===s.first.path.at(-1)?.y)return {...prior,s};
      const l: Live = { s, legs: [s.first, ...s.loop], li: 0, seg: 0, pos: { ...s.first.path[0] }, hold: s.force ? 0 : i * 0.45, action: "idle-front", mode: "wait" };
      if (!(walkNow || s.force) || reduce || s.first.path.length < 2) {
        settleAt(l, s.first);
        l.mode = "pose";
        l.hold = s.first.hold;
      }
      return l;
    });

    retained.current=new Map(lives.map(l=>[l.s.id,l]));
    const labels = new Map<string, HTMLElement>();
    overlay.querySelectorAll<HTMLElement>("[data-name-for]").forEach(label => {
      labels.set(label.dataset.nameFor!, label);
    });
    const bubbles = new Map<string, { node: HTMLElement; text: HTMLElement; width: number; height: number; slot?: number }>();
    overlay.querySelectorAll<HTMLElement>("[data-status-for]").forEach(node => {
      const text = node.firstElementChild as HTMLElement;
      bubbles.set(node.dataset.statusFor!, { node, text, width: 0, height: 0 });
    });
    let floorWidth = 0, floorHeight = 0;
    let layoutChanged = true;
    let previousPositions = "";
    let previousWork = workRef.current;
    let obstacles: LabelBox[] = [];
    const roomBounds = new Map<string, LabelBox>();
    const sizes = new Map<string, { width: number; height: number }>();
    function measureLabels() {
      if (!el) return;
      const map = el.getBoundingClientRect();
      floorWidth = el.clientWidth;
      floorHeight = el.clientHeight;
      const scale = map.width / floorWidth;
      if (!scale || !Number.isFinite(scale)) return;
      layoutChanged = true;
      const floor = el.closest(".fp-floor");
      const boundsOf = (node: Element): LabelBox => {
        const rect = node.getBoundingClientRect();
        return { left: (rect.left - map.left) / scale, top: (rect.top - map.top) / scale, width: rect.width / scale, height: rect.height / scale };
      };
      roomBounds.clear();
      floor?.querySelectorAll<HTMLElement>("[data-floor-room]").forEach(room => {
        roomBounds.set(room.dataset.floorRoom!, boundsOf(room));
      });
      obstacles = Array.from(floor?.querySelectorAll('.fp-name, .fp-kyul, .fp-tag, .fp-tools, .fp-attendance, .fp-sign, .fp-add span, .fa[src*="/desk-"]') ?? [], boundsOf)
        .filter(box => box.width > 0 && box.height > 0);
      for (const [id, label] of labels) sizes.set(id, { width: label.offsetWidth, height: label.offsetHeight });
      for (const bubble of bubbles.values()) {
        bubble.width = bubble.node.offsetWidth;
        bubble.height = bubble.node.offsetHeight;
      }
    }
    const observer = new ResizeObserver(measureLabels);
    observer.observe(el);
    for (const label of labels.values()) observer.observe(label);
    for (const bubble of bubbles.values()) observer.observe(bubble.node);
    measureLabels();

    function placeLabels() {
      const positions = lives.map(({pos,mode,li}) => `${pos.x},${pos.y},${pos.k},${mode},${li}`).join(";");
      if (!layoutChanged && positions === previousPositions && previousWork === workRef.current) return;
      previousPositions = positions;
      previousWork = workRef.current;
      layoutChanged = false;
      const avatars = lives.filter(live => live.mode !== "pose" || live.legs[live.li].pose !== "leave").map(avatarBounds);
      const occupied = [...obstacles, ...avatars];
      for (const live of lives) {
        const { id } = live.s;
        const label = labels.get(id);
        const size = sizes.get(id);
        if (!label || !size || !floorWidth) continue;
        if (live.mode === "pose" && live.legs[live.li].pose === "leave") {
          label.style.visibility = "hidden";
          continue;
        }
        const pose = live.mode === "pose" ? live.legs[live.li].pose : undefined;
        const assignedRoom = (pose === "sit" || pose === "rest") && live.s.roomId
          ? roomBounds.get(live.s.roomId) : undefined;
        const room = assignedRoom ?? (pose === "stand" ? [...roomBounds.values()].find(box =>
          live.pos.x >= box.left && live.pos.x <= box.left + box.width &&
          live.pos.y >= box.top && live.pos.y <= box.top + box.height) : undefined);
        const nearbyLeft = Math.max(0, live.pos.x - 240), nearbyTop = Math.max(0, live.pos.y - 165);
        const nearbyBounds = {
          left: nearbyLeft, top: nearbyTop,
          width: Math.min(floorWidth, live.pos.x + 240) - nearbyLeft,
          height: Math.min(floorHeight, live.pos.y + 165) - nearbyTop,
        };
        const avatarScale = live.pos.k * SPR;
        const topOfAvatar = live.pos.y - FRAME.pivot[1] * avatarScale;
        let labelScale = avatarScale;
        let slot: LabelBox | undefined;
        const options = (room ? [room, nearbyBounds] : [nearbyBounds]).flatMap(bounds =>
          [1, .88, .76].map(factor => ({ bounds, factor })));

        for (const { bounds, factor } of options) {
          const nearby = occupied.filter(box => labelsOverlap(bounds, box));
          labelScale = avatarScale * factor;
          const width = size.width * labelScale, height = size.height * labelScale;
          const minX = bounds.left + 8, minY = bounds.top + 9;
          const maxX = bounds.left + bounds.width - width - 8;
          const maxY = bounds.top + bounds.height - height - 8;
          if (maxX < minX || maxY < minY) continue;
          const idealX = live.pos.x - width / 2, idealY = topOfAvatar - height - 5;
          const left = Math.min(maxX, Math.max(minX, idealX));
          const top = Math.min(maxY, Math.max(minY, idealY));
          const best = { left, top, width, height };
          if (nearby.every(box => !labelsOverlap(best, box))) {
            slot = best;
            break;
          }
          // A nearby free space starts at a room edge or alongside an obstacle.
          const xs = [left, minX, maxX, ...nearby.flatMap(box => [box.left - width - 6, box.left + box.width + 6])];
          const ys = [top, minY, maxY, live.pos.y + 7, ...nearby.flatMap(box => [box.top - height - 6, box.top + box.height + 6])];
          let distance = Infinity;
          for (const x of new Set(xs.filter(value => value >= minX && value <= maxX))) {
            for (const y of new Set(ys.filter(value => value >= minY && value <= maxY))) {
              const score = Math.hypot((x - idealX) * 1.4, y - idealY);
              if (score >= distance) continue;
              const candidate = { left: x, top: y, width, height };
              if (nearby.some(box => labelsOverlap(candidate, box))) continue;
              distance = score;
              slot = candidate;
            }
          }
          if (slot) break;
        }

        label.style.visibility = slot ? "visible" : "hidden";
        if (!slot) continue;
        occupied.push(slot);
        label.style.transform = `translate3d(${slot.left}px, ${slot.top}px, 0) scale(${labelScale})`;
      }

      for (const live of lives) {
        const bubble = bubbles.get(live.s.id);
        if (!bubble || !floorWidth) continue;
        const leg = live.legs[live.li];
        const moving = live.mode === "walk" && Boolean(leg.destination);
        const seatedWork = leg.pose === "sit" ? live.s.work : undefined;
        const status = moving ? `${leg.destination} 이동 중`
          : live.mode === "pose" && leg.pose !== "leave"
            ? leg.note ?? workRef.current?.get(live.s.id) ?? seatedWork ?? "" : "";
        if (bubble.text.textContent !== status) {
          bubble.text.textContent = status;
          bubble.width = bubble.node.offsetWidth;
          bubble.height = bubble.node.offsetHeight;
          bubble.slot = undefined;
        }
        if (!status) { bubble.node.style.visibility = "hidden"; continue; }
        const avatar = avatarBounds(live);
        const scale = Math.max(.72, live.pos.k * SPR);
        const { x, y } = live.pos;
        const left = Math.max(0, x - 260), top = Math.max(0, y - 184);
        const nearby = { left, top, width: Math.min(floorWidth, x + 260) - left, height: Math.min(floorHeight, y + 184) - top };
        const room = !moving && leg.pose === "sit" && live.s.roomId ? roomBounds.get(live.s.roomId) : undefined;
        const width = bubble.width * scale, height = bubble.height * scale;
        const slot = (room && bubbleSlot(avatar, width, height, room, occupied, bubble.slot))
          || bubbleSlot(avatar, width, height, nearby, occupied, bubble.slot);
        bubble.node.style.visibility = slot ? "visible" : "hidden";
        if (!slot) continue;
        bubble.slot = slot.index;
        bubble.node.dataset.tone = moving ? "travel" : "work";
        bubble.node.dataset.tail = slot.tail;
        const { candidate } = slot;
        occupied.push(candidate);
        bubble.node.style.transform = `translate3d(${candidate.left}px, ${candidate.top}px, 0) scale(${scale})`;
      }
    }

    const paint = (l: Live) => {
      const n = nodes.get(l.s.id);
      if (!n) return;
      n.dataset.phase=l.phase||"";
      const k = l.pos.k;
      // 퇴사: 출입구에 닿으면 사라져요
      n.style.opacity = l.mode === "pose" && l.legs[l.li].pose === "leave" ? "0" : "";
      n.style.transform = `translate3d(${l.pos.x - FRAME.pivot[0] * SPR * k}px, ${l.pos.y - FRAME.pivot[1] * SPR * k}px, 0) scale(${SPR * k})`;
      n.style.zIndex = String(Math.round(l.pos.y));
      if (n.dataset.action !== l.action) {
        n.dataset.action = l.action;
        n.style.setProperty("--row", String(rowOf(l.action)));
        const ms = cycleMs(l.action);
        n.style.setProperty("--cycle", `${ms}ms`);
      }
      const pose = l.mode === "pose" ? l.legs[l.li].pose : undefined;
      if (pose) n.dataset.pose = pose;
      else delete n.dataset.pose;
      n.classList.toggle("still", cycleMs(l.action) === 0 || reduce || (!!l.s.setup&&!l.phase) || pose === "rest");
    };

    let last = performance.now();
    let raf = 0;
    let priorWork:typeof activeWork;
    const tick = (now: number) => {
      if(priorWork!==workRef.current){
        priorWork=workRef.current;
        for(const l of lives){
          const label=priorWork?.get(l.s.id)??"";
          const phase=label.startsWith("작성 중 ·")?"desk":label.startsWith("검토 요청 ·")?"handoff":label.startsWith("팀장 검토 ·")?"review":/^(업무 완료|업무 취소|결재 대기|실행 대기|수정 필요) ·/.test(label)?"rest":"";
          if(!l.s.routes||phase===(l.phase||"")||l.s.force)continue;
          const target=l.s.routes[phase]??l.s.first;
          const old=l.legs[l.li];
          // Follow the old aisle back to the corridor, then enter the destination through its door.
          const path=[{...l.pos}];
          if(l.phase&&l.s.routes[l.phase]&&l.mode==="pose"){
            const reverse=[...l.s.routes[l.phase].path].reverse();
            path.push(...reverse.slice(1));
          }else if(l.mode==="pose"&&old.path.length>1)path.push(...old.path.slice(0,-1).reverse());
          const last=path[path.length-1], start=target.path[0];
          if(Math.abs(last.y-start.y)>1)path.push(pt(10,last.y),pt(10,start.y));
          path.push(...target.path);
          l.phase=phase;l.legs=[{...target,path,note:undefined}];l.li=0;l.seg=0;l.hold=0;l.mode="walk";
          if(reduce){settleAt(l,target);l.mode="pose"}
          layoutChanged=true;
        }
      }
      const dt = Math.min(0.5, (now - last) / 1000); // 탭이 느려져도 걷는 속도는 같게 (너무 큰 점프만 막음)
      last = now;
      if (!pausedRef.current && !reduce) {
        for (const l of lives) {
          if (l.mode === "wait") {
            l.hold -= dt;
            if (l.hold <= 0) l.mode = "walk";
            continue;
          }
          if (l.mode === "pose") {
            if (l.legs.length === 1) continue; // 자리에 계속 있음
            l.hold -= dt;
            if (l.hold > 0) continue;
            l.li = l.li + 1 >= l.legs.length ? 1 : l.li + 1;
            l.seg = 0;
            l.mode = "walk";
          }
          const leg = l.legs[l.li];
          let move = (l.phase?Math.max(SPEED, floorWidth*0.65):SPEED) * dt;
          while (move > 0 && l.seg < leg.path.length - 1) {
            const a = l.pos;
            const b = leg.path[l.seg + 1];
            const d = Math.hypot(b.x - a.x, b.y - a.y);
            if (d > 0.01) l.action = stepDir(a, b);
            if (d <= move) {
              l.pos = { ...b };
              l.seg += 1;
              move -= d;
            } else {
              const t = move / d;
              l.pos = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, k: a.k + (b.k - a.k) * t };
              move = 0;
            }
          }
          if (l.seg >= leg.path.length - 1) {
            settleAt(l, leg);
            l.mode = "pose";
            l.hold = leg.hold;
          }
        }
      }
      lives.forEach(paint);
      placeLabels();
      raf = requestAnimationFrame(tick);
    };
    lives.forEach(paint);
    placeLabels();
    raf = requestAnimationFrame(tick);
    return () => { observer.disconnect(); cancelAnimationFrame(raf); };
  }, [scripts, walkIn]);

  return (
    <>
      <div ref={host} className={`oa-layer ${paused ? "paused" : ""}`} aria-hidden="true">
        {scripts.map((s) => (
          <div key={s.id} data-ag={s.id} className={`oa ${onPick ? "pick" : ""}`}
            style={{ backgroundImage: `url(${sheetUrl(s.looks)})` }}
            title={s.setup ? `${s.name} · 설정 전` : onPick ? `${s.name}와 대화하기` : s.name}
            onClick={onPick ? () => onPick(s.id) : undefined}
          />
        ))}
      </div>
      <div ref={nameLayer} className="oa-name-layer">
        {scripts.map((s) => {
          const name = <>{s.name}{s.lead && !s.name.endsWith("팀장") && <em>팀장</em>}</>;
          const descriptionId = s.id.startsWith("boss-") ? undefined : `${statusId}-${s.id}`;
          return onPick && !s.id.startsWith("boss-")
            ? <button key={s.id} type="button" className="oa-tag" data-name-for={s.id} aria-describedby={descriptionId} aria-label={`${s.name}와 대화하기`} onClick={() => onPick(s.id)}>{name}</button>
            : <span key={s.id} className="oa-tag" data-name-for={s.id} aria-describedby={descriptionId}>{name}</span>;
        })}
        {scripts.filter(s => !s.id.startsWith("boss-")).map(s =>
          <div key={s.id} id={`${statusId}-${s.id}`} data-status-for={s.id} className="oa-work-bubble"><span/></div>)}
      </div>
    </>
  );
});

// ── 동선 만들기 ──────────────────────────────────────────
export type Geo = { pad: number; gap: number; floorW: number; floorH: number };
type Box = { left: number; top: number; width: number; height: number };

const pt = (x: number, y: number, k = 1): P => ({ x, y, k });

function corridor(a: P, b: P, g: Geo): P[] {
  if (Math.abs(a.y - b.y) < 1) return [a, b];
  return [a, pt(g.pad / 2, a.y), pt(g.pad / 2, b.y), b];
}

/** 방 문 바깥(복도) → 방 안 목적지 */
function inside(box: Box, plan: RoomPlan, target: { x: number; y: number; laneY?: number; k?: number }, g: Geo): P[] {
  const k = target.k ?? 1;
  const out = pt(box.left + plan.door.x, box.top + box.height + g.gap / 2);
  const doorIn = pt(box.left + plan.door.x, box.top + plan.bottomY, 1);
  const pts: P[] = [out, pt(out.x, box.top + box.height), doorIn];
  if (target.laneY != null) {
    pts.push(pt(box.left + plan.aisleX, doorIn.y), pt(box.left + plan.aisleX, box.top + target.laneY, k), pt(box.left + target.x, box.top + target.laneY, k));
  } else {
    pts.push(pt(box.left + target.x, doorIn.y));
  }
  pts.push(pt(box.left + target.x, box.top + target.y, k));
  return pts;
}

export function buildScripts(rooms: Room[], boxes: Map<string, Box>, plans: Map<string, RoomPlan>, g: Geo, bossId: string, opts: { leaving?: Set<string>; fresh?: Set<string> } = {}): Script[] {
  const entrance = pt(g.floorW / 2, g.floorH - g.pad / 2);
  const bossRoom = rooms.find((r) => r.kind === "meeting");
  const lounge = loungeRoom(rooms.filter(room => plans.has(room.id)));
  const scripts: Script[] = [];
  const fromEntrance = (box: Box, plan: RoomPlan, target: Parameters<typeof inside>[2]) => {
    const tail = inside(box, plan, target, g);
    return [entrance, ...corridor(entrance, tail[0], g).slice(1), ...tail.slice(1)];
  };
  const between = (b1: Box, p1: RoomPlan, t1: Parameters<typeof inside>[2], b2: Box, p2: RoomPlan, t2: Parameters<typeof inside>[2]) => {
    const out = inside(b1, p1, t1, g).reverse();
    const inn = inside(b2, p2, t2, g);
    return [...out, ...corridor(out[out.length - 1], inn[0], g).slice(1), ...inn.slice(1)];
  };

  // 대표: 대표실 자리에 앉아 있음
  if (bossRoom) {
    const b = boxes.get(bossRoom.id);
    const p = plans.get(bossRoom.id);
    if (b && p?.boss) {
      const seat = pt(b.left + p.boss.x, b.top + p.boss.y);
      scripts.push({ id: bossId, roomId: bossRoom.id, looks: looksFor(bossId), name: "대표", first: { path: [seat], pose: "sit", hold: 0 }, loop: [] });
    }
  }
  let standI = 0;
  let loungeI = 0;
  for (const r of rooms) {
    if (r.kind !== "desks") continue;
    const box = boxes.get(r.id);
    const plan = plans.get(r.id);
    if (!box || !plan) continue;
    for (const seat of plan.seats) {
      const a = seat.agent;
      const task = a.log.replace(/\s+/g, " ").trim().slice(0, 180);
      const work = a.status === "run" && task ? "작업 중 · " + task
        : a.status === "approval" && task ? "결재 대기 · " + task : undefined;
      const base = { id: a.id, roomId: r.id, looks: looksFor(a.id, a.look), name: a.name, lead: a.lead, work };
      if (a.status === "setup" && !opts.leaving?.has(a.id)) {
        const position = pt(box.left + seat.x, box.top + seat.y, seat.k);
        scripts.push({ ...base, setup: true, first: { path: [position], pose: "sit", hold: 0 }, loop: [] });
        continue;
      }
      if (a.status === "idle" && lounge) {
        const lb = boxes.get(lounge.id);
        const lp = plans.get(lounge.id);
        const spot = lp?.stands[loungeI++ % Math.max(1, lp.stands.length)];
        if (lb && lp && spot) {
          scripts.push({ ...base, first: { path: fromEntrance(lb, lp, spot), pose: "stand", hold: 0, destination: lounge.name }, loop: [] });
          continue;
        }
      }
      const seatT = { x: seat.x, y: seat.y, laneY: seat.laneY, k: seat.k };
      const first: Leg = { path: fromEntrance(box, plan, seatT), pose: a.status === "idle" ? "rest" : "sit", hold: 6 + (standI % 3) * 2, destination: r.name };
      const bb = bossRoom && boxes.get(bossRoom.id);
      const bp = bossRoom && plans.get(bossRoom.id);
      if (a.lead && a.status === "approval" && bossRoom && bb && bp && bp.stands.length) {
        const stand = bp.stands[standI++ % bp.stands.length];
        scripts.push({
          ...base,
          first,
          loop: [
            { path: between(box, plan, seatT, bb, bp, stand), pose: "stand", hold: 4, destination: bossRoom.name, note: "결재 전달 중" },
            { path: between(bb, bp, stand, box, plan, seatT), pose: "sit", hold: 7, destination: r.name },
          ],
        });
      } else scripts.push({ ...base, first: { ...first, hold: 0 }, loop: [] });
    }
  }
  const conference=rooms.find(r=>r.kind==="conference")??bossRoom;
  const station=(room:Room|undefined,offset:number,note:string):Leg|undefined=>{
    if(!room)return;
    const box=boxes.get(room.id),plan=plans.get(room.id);
    if(!box||!plan)return;
    const x=Math.max(35,Math.min(box.width-35,box.width/2+offset));
    return {path:inside(box,plan,{x,y:plan.bottomY-12},g),pose:"stand",hold:0,destination:room.name,note};
  };
  let count=0;
  for(const script of scripts){
    const room=rooms.find(r=>r.id===script.roomId);
    if(!room)continue;
    const box=boxes.get(room.id),plan=plans.get(room.id);
    const seat=plan?.seats.find(s=>s.agent.id===script.id);
    if(!box||!plan||!seat)continue;
    const desk:Leg={path:inside(box,plan,seat,g),pose:"sit",hold:0,destination:room.name};
    script.routes={desk,handoff:station(conference,-54,"")??desk,review:station(conference,54,"")??desk,
      rest:station(lounge,(count++%3-1)*78,"")??{...desk,pose:"rest"}};
  }
  // 퇴사 중: 자리(또는 라운지)에서 출입구로 걸어 나가요 · 새로 채용: 출입구에서 걸어 들어와요
  return scripts.map((sc) => {
    if (opts.leaving?.has(sc.id)) return { ...sc, first: { path: [...sc.first.path].reverse(), pose: "leave" as const, hold: 0, destination: "출입구" }, loop: [], force: true };
    if (opts.fresh?.has(sc.id)) return { ...sc, force: true };
    return sc;
  });
}
