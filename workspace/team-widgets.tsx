"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { officeLocal } from "../demo-view";
import "./team-widgets.css";

export const teamWidgetIds = ["create", "offices", "login", "permissions"] as const;
type WidgetId = typeof teamWidgetIds[number];
type Size = { width: number; height: number };
type Layout = { order: WidgetId[]; sizes: Partial<Record<WidgetId, Size>> };
const titles = { create: "새 팀 생성", offices: "팀별 사무실", login: "팀 로그인", permissions: "연동 권한" };
const storageKey = "yc-team-widget-layout";
const initial: Layout = { order: [...teamWidgetIds], sizes: {} };
const limit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function loadLayout(): Layout {
  try {
    const saved = JSON.parse(officeLocal.getItem(storageKey) || "{}") as Partial<Layout>;
    const order = [...new Set([...(saved.order ?? []), ...teamWidgetIds])].filter(id => teamWidgetIds.includes(id));
    const sizes: Layout["sizes"] = {};
    for (const id of teamWidgetIds) {
      const size = saved.sizes?.[id];
      if (size && Number.isFinite(size.width) && Number.isFinite(size.height)) {
        sizes[id] = { width: limit(size.width, 45, 100), height: limit(size.height, 140, 1200) };
      }
    }
    return { order, sizes };
  } catch { return initial; }
}

export function TeamWidgets({ widgets }: { widgets: Record<WidgetId, ReactNode> }) {
  const [layout, setLayout] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [dragged, setDragged] = useState<WidgetId>();
  const [over, setOver] = useState<WidgetId>();
  const [liveSize, setLiveSize] = useState<{ id: WidgetId; size: Size }>();
  const savedLayout = useRef(initial);
  const container = useRef<HTMLDivElement>(null);
  const touchDrag = useRef<{ id: WidgetId; over?: WidgetId }>(null);
  const gesture = useRef<{
    id: WidgetId; points: Map<number, { x: number; y: number }>;
    start: { x: number; y: number; distance: number };
    original: { width: number; height: number }; size?: Size;
  }>(null);
  useEffect(() => { savedLayout.current = loadLayout(); setLayout(savedLayout.current); }, []);

  useEffect(() => {
    const area = container.current;
    if (!editing || !area) return;
    function pinch(event: WheelEvent) {
      const grip = event.target instanceof Element && event.target.closest<HTMLButtonElement>(".team-widget-resize");
      if (!event.ctrlKey || !grip || !area) return;
      const id = grip.dataset.widget as WidgetId;
      event.preventDefault();
      const card = grip.closest("section")!.getBoundingClientRect();
      const scale = Math.exp(-limit(event.deltaY, -100, 100) / 220);
      const size = {
        width: limit(Math.round(card.width * scale / area.clientWidth * 100), 45, 100),
        height: limit(Math.round(card.height * scale), 140, 1200),
      };
      store({ ...savedLayout.current, sizes: { ...savedLayout.current.sizes, [id]: size } });
    }
    area.addEventListener("wheel", pinch, { passive: false });
    return () => area.removeEventListener("wheel", pinch);
  }, [editing]);

  function store(next: Layout) {
    savedLayout.current = next;
    setLayout(next);
    try { officeLocal.setItem(storageKey, JSON.stringify(next)); } catch {}
  }
  function move(id: WidgetId, index: number) {
    const current = savedLayout.current;
    const order = current.order.filter(item => item !== id);
    order.splice(index, 0, id);
    store({ ...current, order });
  }
  function stopEditing() {
    touchDrag.current = null;
    setEditing(false);
    setDragged(undefined);
    setOver(undefined);
  }
  function moveTouch(event: PointerEvent<HTMLButtonElement>, id: WidgetId) {
    if (event.pointerType !== "touch") return;
    if (event.type === "pointerdown") {
      event.currentTarget.setPointerCapture(event.pointerId);
      touchDrag.current = { id };
      setDragged(id);
      return;
    }
    const active = touchDrag.current;
    if (!active || active.id !== id) return;
    if (event.type === "pointermove") {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-team-widget]");
      active.over = target?.dataset.teamWidget as WidgetId | undefined;
      setOver(active.over);
      return;
    }
    if (event.type === "pointerup" && active.over && active.over !== id) {
      move(id, savedLayout.current.order.indexOf(active.over));
    }
    touchDrag.current = null;
    setDragged(undefined);
    setOver(undefined);
  }
  function measure(event: PointerEvent<HTMLButtonElement>, id: WidgetId) {
    if (event.type === "pointerdown") {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const card = event.currentTarget.closest("section")!.getBoundingClientRect();
      const active = gesture.current ?? { id, points: new Map(), start: { x: 0, y: 0, distance: 0 }, original: card };
      active.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const [first, second] = active.points.values();
      active.start = { ...first, distance: second ? Math.hypot(second.x - first.x, second.y - first.y) : 0 };
      active.original = card;
      gesture.current = active;
      return;
    }
    const active = gesture.current;
    if (!active || active.id !== id || !active.points.has(event.pointerId)) return;
    if (event.type !== "pointermove") {
      if (active.size) store({ ...savedLayout.current, sizes: { ...savedLayout.current.sizes, [id]: active.size } });
      gesture.current = null;
      setLiveSize(undefined);
      return;
    }
    active.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const [first, second] = active.points.values();
    const scale = second && active.start.distance
      ? Math.hypot(second.x - first.x, second.y - first.y) / active.start.distance : 1;
    const width = active.original.width * scale + (second ? 0 : first.x - active.start.x);
    const height = active.original.height * scale + (second ? 0 : first.y - active.start.y);
    const full = container.current?.clientWidth || active.original.width;
    const size = { width: limit(Math.round(width / full * 100), 45, 100), height: limit(Math.round(height), 140, 1200) };
    active.size = size;
    setLiveSize({ id, size });
  }

  return <div ref={container} className="team-widgets">
    <div className="team-widget-toolbar">
      {editing && <button type="button" className="btn-s" onClick={() => store(initial)}>기본 배치로 복원</button>}
      <button type="button" className="btn-s" aria-pressed={editing}
        onClick={() => editing ? stopEditing() : setEditing(true)}>{editing ? "배치 편집 완료" : "위젯 배치 편집"}</button>
    </div>
    {layout.order.map((id, index) => {
      const size = liveSize?.id === id ? liveSize.size : layout.sizes[id];
      return <section key={id} id={"team-widget-" + id} aria-label={titles[id]} className="team-widget panel"
        data-team-widget={id} data-drop={dragged !== id && over === id ? "true" : undefined}
        style={size ? { width: size.width + "%", height: size.height } : undefined}
        onDragOver={event => { if (editing && dragged) { event.preventDefault(); setOver(id); } }}
        onDrop={event => { event.preventDefault(); if (dragged) move(dragged, index); setDragged(undefined); setOver(undefined); }}>
        <header className="panel-head">
          <h2>{titles[id]}</h2>
          {editing && <div className="team-widget-handles">
            <button type="button" className="btn-s team-widget-drag" draggable aria-label={titles[id] + " 끌어서 이동"}
              onPointerDown={event => moveTouch(event, id)} onPointerMove={event => moveTouch(event, id)}
              onPointerUp={event => moveTouch(event, id)} onPointerCancel={event => moveTouch(event, id)}
              onDragStart={event => { if (touchDrag.current) { event.preventDefault(); return; } event.dataTransfer.setData("text/plain", id); event.dataTransfer.effectAllowed = "move"; setDragged(id); }}
              onDragEnd={() => { setDragged(undefined); setOver(undefined); }}>⠿</button>
            <button type="button" className="btn-s" aria-label={titles[id] + " 위로 이동"} disabled={!index} onClick={() => move(id, index - 1)}>↑</button>
            <button type="button" className="btn-s" aria-label={titles[id] + " 아래로 이동"} disabled={index === layout.order.length - 1}
              onClick={() => move(id, index + 1)}>↓</button>
          </div>}
        </header>
        <div className="panel-body team-widget-body">{widgets[id]}</div>
        {editing && <button type="button" className="team-widget-resize" data-widget={id} aria-label={titles[id] + " 크기 조절"}
          title="드래그하거나 손가락 두 개로 크기를 조절하세요"
          onPointerDown={event => measure(event, id)} onPointerMove={event => measure(event, id)}
          onPointerUp={event => measure(event, id)} onPointerCancel={event => measure(event, id)}
          onKeyDown={event => {
            const delta = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[event.key];
            if (!delta) return;
            event.preventDefault();
            const card = event.currentTarget.closest("section")!.getBoundingClientRect();
            const width = limit(Math.round(card.width / (container.current?.clientWidth || card.width) * 100) + delta[0], 45, 100);
            store({ ...layout, sizes: { ...layout.sizes, [id]: { width, height: limit(Math.round(card.height) + delta[1], 140, 1200) } } });
          }}>↘</button>}
      </section>;
    })}
  </div>;
}
