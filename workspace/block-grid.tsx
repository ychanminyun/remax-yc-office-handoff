"use client";
import { officeLocal } from "../demo-view";
import { linkAudiences, linkViews, parseLinkChange, webLink, youtubeVideo, type BoardLink, type LinkAudience, type LinkChange, type LinkSettings, type LinkView } from "./board-links";
import { managementApi, useManagementData } from "./use-office-management";


// 블록 편집 (노션 · 대시보드처럼)
// - "편집"을 누르면 바닥에 12칸 격자가 보이고, 블록을 끌어 옮기거나 오른쪽 아래 모서리로 크기를 바꿔요.
// - 블록을 누르면 살짝 들려 떠 있는 것처럼 보여요 (얇은 테두리 + 그림자).
// - 놓으면 가장 가까운 칸에 자석처럼 붙고, 겹치는 블록은 아래로 밀려났다가 빈 칸 위로 당겨져요.
// - 배치, 메모, 체크리스트는 브라우저에 저장돼요. 링크는 사무실 열람 범위에 맞춰 저장돼요.
// - 키보드: 블록 선택 후 화살표 = 옮기기, Shift + 화살표 = 크기, Esc = 선택 해제.
// - 좁은 화면(모바일)에서는 위에서 아래로 차례대로 쌓아 보여주고, 편집은 넓은 화면에서만 해요.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

export const COLS = 12;
const ROW = 28; // 한 칸 높이(px)
const GAP = 12; // 칸 사이(px)
const MIN_W = 3;
const MIN_H = 3;

export type Box = { x: number; y: number; w: number; h: number };
export type BlockDef = { id: string; title: string; node: ReactNode; box: Box; auto?: boolean | "page"; removable?: boolean; beside?: string };
// removable: 편집에서 숨기고 + 블록 추가로 다시 넣을 수 있어요 · beside: 저장된 배치에 없으면 그 블록 폭을 줄이고 오른쪽에 넣어요 // auto: 내용이 길면 블록이 늘어나고 아래 블록을 밀어요
export type Item = Box & { id: string; fixedHeight?: boolean };
type CustomKind = "memo" | "check" | "link";
type Custom = { id: string; kind: CustomKind; title: string; text: string; items: { t: string; done: boolean }[]; url: string; embed?: boolean; view?: LinkView; audience?: LinkAudience };
type Saved = { layout: Item[]; custom: Custom[]; hidden?: string[]; home?: true; mobileLayout?: Item[] };

const KIND_LABEL: Record<CustomKind, string> = { memo: "메모", check: "체크리스트", link: "링크" };
const KIND_BOX: Record<CustomKind, Pick<Box, "w" | "h">> = { memo: { w: 4, h: 6 }, check: { w: 4, h: 7 }, link: { w: 4, h: 7 } };
const MEDIA_WIDTHS = Array.from({ length: COLS - MIN_W + 1 }, (_, index) => MIN_W + index);

function linkMedia(c: Custom) {
  const url = webLink(c.url);
  const video = youtubeVideo(url);
  const view: LinkView = c.view ?? (c.embed ? "embed" : video ? "thumbnail" : "text");
  const embed = view === "embed" && url && (video ? `https://www.youtube-nocookie.com/embed/${video}` : url.protocol === "https:" ? url.href : null);
  const poster = view === "thumbnail" ? video : null;
  return { url, video, view, embed, poster };
}
const linkBlock = (id: string, settings: Pick<LinkSettings, "title" | "url"> & Partial<LinkSettings>): Custom =>
  ({ id, kind: "link", text: "", items: [], ...settings });
const boardLinks = "office-board-links";

// ── 배치 계산 ─────────────────────────────────────────────
export const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const clampBox = (b: Box): Box => {
  const w = Math.max(MIN_W, Math.min(COLS, Math.round(b.w)));
  const h = Math.max(MIN_H, Math.round(b.h));
  return { w, h, x: Math.max(0, Math.min(COLS - w, Math.round(b.x))), y: Math.max(0, Math.round(b.y)) };
};
const byPos = (a: Item, b: Item) => a.y - b.y || a.x - b.x;

// 움직인 블록을 먼저 놓고 → 겹치는 블록은 아래로 → 모두 위쪽 빈 칸으로 당기기
export function settle<T extends Item>(items: T[], movedId?: string): T[] {
  const moved = items.find((i) => i.id === movedId);
  const placed: T[] = moved ? [moved] : [];
  for (const it of items.filter((i) => i.id !== movedId).sort(byPos)) {
    const n = { ...it };
    while (placed.some((p) => hit(p, n))) n.y += 1;
    placed.push(n);
  }
  const out: T[] = [];
  // 위에서부터 차례로 당겨야 겹치지 않아요 (같은 줄이면 움직인 블록 먼저)
  for (const it of [...placed].sort((a, b) => a.y - b.y || (a.id === movedId ? -1 : b.id === movedId ? 1 : a.x - b.x))) {
    const n = { ...it };
    while (n.y > 0 && !out.some((p) => hit(p, { ...n, y: n.y - 1 }))) n.y -= 1;
    out.push(n);
  }
  return out;
}

export function firstFree(items: Box[], w: number, h: number): Box {
  for (let y = 0; ; y++) for (let x = 0; x + w <= COLS; x++) if (!items.some((i) => hit(i, { x, y, w, h }))) return { x, y, w, h };
}

// ── 저장 ─────────────────────────────────────────────────
const KEY = (storeKey: string) => `yc-blocks-v1:${storeKey}`;
const EVT = "yc-blocks-change";
function readRaw(storeKey: string): string | null {
  try {
    return officeLocal.getItem(KEY(storeKey));
  } catch {
    return null;
  }
}
function save(storeKey: string, s: Saved) {
  try {
    officeLocal.setItem(KEY(storeKey), JSON.stringify(s));
  } catch {
    /* 저장 못 해도 화면은 그대로 */
  }
  window.dispatchEvent(new Event(EVT));
}
function subscribe(cb: () => void) {
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", cb);
  };
}
function useSaved(storeKey: string): [Saved | null, (s: Saved) => void] {
  const raw = useSyncExternalStore(subscribe, () => readRaw(storeKey), () => null);
  const saved = useMemo<Saved | null>(() => {
    try {
      return raw ? (JSON.parse(raw) as Saved) : null;
    } catch {
      return null;
    }
  }, [raw]);
  return [saved, (s) => save(storeKey, s)];
}

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

type Drag = { id: string; mode: "move" | "size"; sx: number; sy: number; top: number; start: Box; dx: number; dy: number; live: boolean };

export function BlockGrid({ storeKey, blocks, label = "이 페이지", home = false, team }: { storeKey: string; blocks: BlockDef[]; label?: string; home?: boolean; team?: string }) {
  const defaults = useMemo<Item[]>(() => settle(blocks.map((b) => ({ id: b.id, ...clampBox(b.box) }))), [blocks]);
  const [saved, persist] = useSaved(storeKey);
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [width, setWidth] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const compact = home && narrow;
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const links = useManagementData<BoardLink[]>(boardLinks, { team: team ?? "" }, Boolean(team));
  const [linkDrafts, setLinkDrafts] = useState<Record<string, LinkChange>>({});
  const [savingLinks, setSavingLinks] = useState(false);
  const [linkError, setLinkError] = useState("");

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [narrow]);

  const localCustom = useMemo(() => saved?.custom ?? [], [saved]);
  const custom = useMemo(() => {
    const visible = new Map(localCustom.map(c => [c.id, c]));
    for (const link of links.data ?? []) visible.set(link.id, linkBlock(link.id, link));
    for (const [id, draft] of Object.entries(linkDrafts)) {
      if (draft.action === "delete") visible.delete(id);
      else visible.set(id, linkBlock(id, draft.settings));
    }
    return [...visible.values()];
  }, [localCustom, links.data, linkDrafts]);
  // 저장된 배치 + 새로 생긴 기본 블록 + 지워진 블록 정리
  const hidden = useMemo(() => saved?.hidden ?? [], [saved]);
  const layout = useMemo<Item[]>(() => {
    const ids = new Set([...blocks.filter((b) => !hidden.includes(b.id)).map((b) => b.id), ...custom.map((c) => c.id)]);
    const previous = home && !saved?.home ? null : saved;
    const base = (compact ? previous?.mobileLayout ?? previous?.layout ?? defaults : previous?.layout ?? defaults)
      .filter((i) => ids.has(i.id));
    const missing = defaults.filter((d) => ids.has(d.id) && !base.some((b) => b.id === d.id));
    let out = [...base];
    for (const m of missing) {
      const beside = blocks.find((b) => b.id === m.id)?.beside;
      const t = beside ? out.find((o) => o.id === beside) : undefined;
      if (t && t.w - m.w >= MIN_W) {
        out = out.map((o) => (o.id === t.id ? { ...o, w: o.w - m.w } : o));
        out = settle([...out, { ...m, x: t.x + t.w - m.w, y: t.y }], m.id);
      } else out.push({ ...m, ...firstFree(out, m.w, m.h) });
    }
    for (const c of custom) if (!out.some((o) => o.id === c.id)) out.push({ id: c.id, ...firstFree(out, KIND_BOX[c.kind].w, KIND_BOX[c.kind].h) });
    out = out.map((i) => ({ ...i, ...clampBox(i) }));
    if (compact) return settle(out.map(i => ({ ...i, x: 0, w: COLS })));
    if (home) return settle(out);
    return out;
  }, [saved, defaults, blocks, custom, hidden, home, compact]);

  const commit = useCallback(
    (next: Partial<Saved>) => {
      const s: Saved = { layout: next.layout ?? layout, custom: next.custom ?? localCustom, hidden: next.hidden ?? hidden };
      if (home) {
        s.home = true;
        if (compact) {
          s.mobileLayout = s.layout;
          s.layout = saved?.home ? saved.layout : defaults;
        } else s.mobileLayout = next.mobileLayout ?? saved?.mobileLayout;
      }
      persist(s);
    },
    [layout, localCustom, hidden, persist, home, compact, saved, defaults],
  );

  const colW = width > 0 ? (width - GAP * (COLS - 1)) / COLS : 0;
  const stepX = colW + GAP;
  const stepY = ROW + GAP;
  const px = (b: Box): CSSProperties => ({ left: b.x * stepX, top: b.y * stepY, width: b.w * colW + (b.w - 1) * GAP, height: b.h * ROW + (b.h - 1) * GAP });

  const mediaIds = useMemo(() => new Set(custom.filter(c => {
    if (c.kind !== "link") return false;
    const { embed, poster } = linkMedia(c);
    return Boolean(embed || poster);
  }).map(c => c.id)), [custom]);
  const pageFlowIds = useMemo(() => new Set(blocks.filter(block => block.auto === "page").map(block => block.id)), [blocks]);
  // 끄는 동안의 '자석' 위치와 다른 블록 미리보기
  const target = useMemo<Box | null>(() => {
    if (!drag || !drag.live) return null;
    const s = drag.start;
    if (drag.mode === "move") return clampBox({ ...s, x: compact ? 0 : s.x + drag.dx / stepX, y: s.y + drag.dy / stepY });
    if (home && (mediaIds.has(drag.id) || pageFlowIds.has(drag.id))) return clampBox({ ...s, w: s.w + drag.dx / stepX });
    const w = compact ? COLS : Math.min(COLS - s.x, s.w + drag.dx / stepX);
    return clampBox({ ...s, w, h: s.h + drag.dy / stepY });
  }, [drag, stepX, stepY, compact, home, mediaIds, pageFlowIds]);
  // 내용 높이에 맞춰 늘어나는 블록 (auto): 보이는 높이만 늘리고 저장된 배치는 그대로
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const autoIds = useMemo(() => new Set(blocks.filter((b) => b.auto).map((b) => b.id)), [blocks]);
  const autoHeight = useCallback((item: Item) => ((home || !editing) && mediaIds.has(item.id)) ||
    pageFlowIds.has(item.id) || (!item.fixedHeight && autoIds.has(item.id)), [autoIds, editing, home, mediaIds, pageFlowIds]);
  const measureRef = useCallback((el: HTMLDivElement | null) => {
    const child = el?.firstElementChild as HTMLElement | null | undefined;
    const id = el?.dataset.id;
    if (!el || !child || !id) return;
    const measure = () => {
      const rows = Math.max(MIN_H, Math.ceil((child.offsetHeight + GAP) / (ROW + GAP)));
      setMeasured((m) => (m[id] === rows ? m : { ...m, [id]: rows }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(child);
    measure();
    return () => ro.disconnect();
  }, []);
  const grown = useMemo(() => {
    const fit = (i: Item) => autoHeight(i) && measured[i.id] != null && measured[i.id] !== i.h;
    if ((!home && editing) || !layout.some(fit)) return layout;
    // 내용 높이에 맞춘 뒤, 겹치는 아래 블록은 밀고 빈 곳은 당기기
    return settle(layout.map((i) => (fit(i) ? { ...i, h: measured[i.id] } : i)));
  }, [layout, measured, autoHeight, editing, home]);
  const positioned = home ? grown : layout;
  const shown = useMemo(() => {
    if (!drag || !target) return grown;
    const fixedSize = home && drag.mode === "size" && !mediaIds.has(drag.id) && !pageFlowIds.has(drag.id) && (target.h !== drag.start.h || target.w !== drag.start.w);
    return settle(positioned.map(i => i.id === drag.id
      ? { ...i, ...target, fixedHeight: fixedSize || i.fixedHeight } : i), drag.id);
  }, [positioned, grown, drag, target, home, mediaIds, pageFlowIds]);

  // Pointer capture stays with the same DOM node while visual positions are changing.
  const renderItems = home && drag
    ? positioned.map(item => shown.find(placed => placed.id === item.id) ?? item)
    : shown;
  const dragging = Boolean(drag?.live && editing);
  useEffect(() => {
    const scroller = wrap.current?.closest<HTMLElement>(".ws-content");
    if (!home || !dragging || !scroller) return;
    let frame = 0;
    function tick() {
      if (!pointer.current || !scroller) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      const y = pointer.current.y;
      const step = y > bottom - 56 ? Math.min(24, (y - bottom + 56) / 2)
        : y < top + 56 ? Math.max(-24, (y - top - 56) / 2) : 0;
      if (step) {
        const before = scroller.scrollTop;
        scroller.scrollTop += step;
        if (scroller.scrollTop !== before) {
          const top = wrap.current?.getBoundingClientRect().top ?? 0;
          setDrag(current => current?.live ? { ...current, dy: y - current.sy + current.top - top } : current);
        }
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [dragging, home]);

  const onDown = (e: ReactPointerEvent, id: string, mode: Drag["mode"]) => {
    if (!editing || e.button !== 0 || (compact && mode === "move" && !(e.target as Element).closest(".bg-move"))) return;
    e.stopPropagation();
    const it = positioned.find((i) => i.id === id);
    if (!it) return;
    setSel(id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointer.current = { x: e.clientX, y: e.clientY };
    setDrag({ id, mode, sx: e.clientX, sy: e.clientY, top: wrap.current?.getBoundingClientRect().top ?? 0,
      start: { x: it.x, y: it.y, w: it.w, h: it.h }, dx: 0, dy: 0, live: false });
  };
  const onMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.sx;
    const dy = e.clientY - drag.sy + (home ? drag.top - (wrap.current?.getBoundingClientRect().top ?? drag.top) : 0);
    pointer.current = { x: e.clientX, y: e.clientY };
    setDrag({ ...drag, dx, dy, live: drag.live || Math.abs(dx) + Math.abs(dy) > 4 });
  };
  const clearDrag = () => {
    pointer.current = null;
    setDrag(null);
  };
  const onUp = () => {
    if (drag && target) commit({ layout: shown });
    clearDrag();
  };

  const resizeMedia = (item: Item, w: number) => {
    const box = clampBox({ ...item, w });
    if (box.w === item.w) return;
    setSel(item.id);
    commit({ layout: settle(positioned.map(block => block.id === item.id ? { ...block, ...box } : block), item.id) });
  };

  const nudge = (e: KeyboardEvent, id: string) => {
    if (!editing || e.target !== e.currentTarget) return;
    const keys: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (e.key === "Escape") return setSel(null);
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return setSel(id);
    }
    const k = keys[e.key];
    if (!k) return;
    e.preventDefault();
    setSel(id);
    const it = positioned.find((i) => i.id === id)!;
    const dx = compact ? 0 : k[0];
    if (home && e.shiftKey && mediaIds.has(id)) {
      resizeMedia(it, it.w + dx);
      return;
    }
    const box = e.shiftKey ? clampBox({ ...it, w: Math.min(COLS - it.x, it.w + dx), h: it.h + (pageFlowIds.has(id) ? 0 : k[1]) }) : clampBox({ ...it, x: it.x + dx, y: it.y + k[1] });
    const fixedHeight = home && !pageFlowIds.has(id) && e.shiftKey && (box.h !== it.h || box.w !== it.w) ? true : it.fixedHeight;
    commit({ layout: settle(positioned.map(i => i.id === id ? { ...i, ...box, fixedHeight } : i), id) });
  };

  const addBlock = (kind: CustomKind) => {
    const n = Math.max(0, ...localCustom.map((c) => Number(c.id.slice(2)) || 0)) + 1;
    const shared = kind === "link" && Boolean(team);
    const id = shared ? `link-${crypto.randomUUID()}` : `c-${n}`;
    const title = `새 ${KIND_LABEL[kind]}`;
    const box = firstFree(layout, KIND_BOX[kind].w, KIND_BOX[kind].h);
    const nextLayout = [...layout, { id, ...box }];
    if (shared) {
      setLinkDrafts(old => ({ ...old, [id]: { action: "save", id, version: 0, settings: { title, url: "", view: "thumbnail", audience: "private" } } }));
      commit({ layout: nextLayout });
    } else {
      const c: Custom = { id, kind, title, text: "", items: kind === "check" ? [{ t: "할 일 1", done: false }] : [], url: "" };
      commit({ custom: [...localCustom, c], layout: nextLayout });
    }
    setSel(id);
    setAddOpen(false);
  };
  const updateCustom = (c: Custom, patch: Partial<Custom>) => {
    if (c.kind !== "link" || !team) {
      commit({ custom: localCustom.map(item => item.id === c.id ? { ...item, ...patch } : item) });
      return;
    }
    const link = links.data?.find(item => item.id === c.id);
    if (link && !link.editable) return;
    const next = { ...c, ...patch };
    const view = patch.url !== undefined && c.view === undefined && !c.embed ? linkMedia(next).view : linkMedia(c).view;
    const settings = { title: next.title, url: next.url, view: patch.view ?? view, audience: next.audience ?? "private" };
    setLinkDrafts(old => ({ ...old, [c.id]: { action: "save", id: old[c.id]?.id ?? link?.id ?? `link-${crypto.randomUUID()}`,
      version: old[c.id]?.version ?? link?.version ?? 0, settings } }));
  };
  const removeCustom = (id: string) => {
    const link = links.data?.find(item => item.id === id);
    if (link && !link.editable) return;
    setLinkDrafts(old => {
      const next = { ...old };
      if (link) next[id] = { action: "delete", id, version: old[id]?.version ?? link.version };
      else delete next[id];
      return next;
    });
    if (!link) commit({ custom: localCustom.filter((c) => c.id !== id), layout: settle(layout.filter((i) => i.id !== id)) });
    setSel(null);
  };

  const finishEditing = async () => {
    const exit = () => {
      setEditing(false);
      setSel(null);
      setAddOpen(false);
    };
    const changes = Object.entries(linkDrafts);
    if (!team || !changes.length) return exit();
    const invalid = changes.find(([, draft]) => !parseLinkChange(draft));
    if (invalid) {
      setSel(invalid[0]);
      setLinkError("링크 주소와 표시 방식을 확인해 주세요. 블록에서 재생하려면 HTTPS 주소가 필요해요.");
      return;
    }
    setSavingLinks(true);
    setLinkError("");
    const completed = new Map<string, string | null>();
    try {
      for (const [key, change] of changes) {
        await managementApi<BoardLink | null>(boardLinks, { team }, change);
        completed.set(key, change.action === "delete" ? null : change.id);
      }
      exit();
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "링크 설정을 저장하지 못했어요.");
    } finally {
      if (completed.size) {
        const replaceIds = (items: Item[]) => items.flatMap(item => {
          const id = completed.get(item.id);
          return id === null ? [] : [{ ...item, id: id ?? item.id }];
        });
        const updated: Saved = { layout: replaceIds(compact ? saved?.layout ?? defaults : layout),
          custom: localCustom.filter(item => !completed.has(item.id)), hidden };
        if (home) {
          updated.home = true;
          if (compact || saved?.mobileLayout) updated.mobileLayout = replaceIds(compact ? layout : saved?.mobileLayout ?? []);
        }
        persist(updated);
        setLinkDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => !completed.has(key))));
      }
      await links.refresh();
      if (completed.size) window.dispatchEvent(new Event(`yc-office-updated:${boardLinks}`));
      setSavingLinks(false);
    }
  };
  const hideBlock = (id: string) => {
    commit({ hidden: [...hidden, id], layout: settle(layout.filter((i) => i.id !== id)) });
    setSel(null);
  };
  const showBlock = (id: string) => {
    commit({ hidden: hidden.filter((h) => h !== id) });
    setSel(id);
    setAddOpen(false);
  };
  const reset = () => {
    const initial = compact ? settle(defaults.map(i => ({ ...i, x: 0, w: COLS }))) : defaults;
    const restored = [...initial];
    for (const c of custom) restored.push({ id: c.id, ...firstFree(restored, compact ? COLS : KIND_BOX[c.kind].w, KIND_BOX[c.kind].h) });
    commit({ hidden: [], layout: restored });
    setSel(null);
  };

  const titleOf = (id: string) => blocks.find((b) => b.id === id)?.title ?? custom.find((c) => c.id === id)?.title ?? "";
  const nodeOf = (item: Item) => {
    const { id, w } = item;
    const b = blocks.find((x) => x.id === id);
    if (b) return b.node;
    const c = custom.find((x) => x.id === id);
    const editable = !links.data?.some(item => item.id === id && !item.editable);
    const mediaWidth = home && editing && !compact && mediaIds.has(id) ? { value: w, resize: (cols: number) => resizeMedia(item, cols) } : undefined;
    return c ? <CustomBlock c={c} editing={editing && editable} inlineEdit={narrow && !home} scoped={Boolean(team)}
      mediaWidth={mediaWidth} onChange={(p) => updateCustom(c, p)} /> : null;
  };

  const rows = Math.max(...shown.map((i) => i.y + i.h), 1) + (editing && (!home || dragging) ? 4 : 0);
  const height = rows * ROW + (rows - 1) * GAP;

  // 모바일: 차례대로 쌓기
  if (narrow && !home) {
    return (
      <div className="bg-stack" ref={wrap}>
        {[...layout].sort(byPos).map((i) => (
          <div key={i.id} className="bg-cell">
            {nodeOf(i)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`bg ${home ? "bg-home" : ""} ${compact ? "bg-compact" : ""} ${editing ? "editing" : ""}`}>
      <div className="bg-bar" role="toolbar" aria-label={`${label} 배치`}>
        {editing ? (
          <>
            <span className="muted bg-hint">{home && !compact ? "오른쪽 아래 손잡이로 크기를 조절하세요. 영상은 가로폭 메뉴에서도 넓힐 수 있어요." : compact ? "이동 손잡이를 끌어 순서를 바꾸세요." : "블록을 끌어 옮기고, 오른쪽 아래 모서리로 크기를 조절하세요."}</span>
            <span className="bg-add">
              <button className="btn-s" disabled={savingLinks} aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>
                + 블록 추가
              </button>
              {addOpen && (
                <span className="bg-menu" role="menu">
                  {blocks
                    .filter((b) => b.removable && hidden.includes(b.id))
                    .map((b) => (
                      <button key={b.id} role="menuitem" onClick={() => showBlock(b.id)}>
                        {b.title}
                      </button>
                    ))}
                  {(Object.keys(KIND_LABEL) as CustomKind[]).map((k) => (
                    <button key={k} role="menuitem" onClick={() => addBlock(k)}>
                      {KIND_LABEL[k]}
                    </button>
                  ))}
                </span>
              )}
            </span>
            <button className="btn-s ghost" disabled={savingLinks} onClick={reset}>
              기본 배치로
            </button>
            <button
              className="btn-s primary"
              disabled={savingLinks}
              onClick={() => void finishEditing()}
            >
              {savingLinks ? "저장 중…" : "완료"}
            </button>
            {linkError && <div className="bg-link-error" role="alert">
              {linkError}
              <button className="btn-s sm" disabled={savingLinks} onClick={() => { setLinkDrafts({}); setLinkError(""); }}>링크 변경 취소</button>
            </div>}
          </>
        ) : (
          <button className="btn-s ghost bg-edit" onClick={() => setEditing(true)}>
            {home ? "홈 배치 편집" : "편집"}
          </button>
        )}
      </div>

      <div
        ref={wrap}
        className="bg-area"
        inert={savingLinks}
        style={{ height, ["--col" as string]: `${colW}px`, ["--stepx" as string]: `${stepX}px`, ["--stepy" as string]: `${stepY}px`, ["--row" as string]: `${ROW}px` }}
        onPointerDown={() => editing && setSel(null)}
      >
        {editing && <div className="bg-grid" aria-hidden="true" />}
        {!home && drag && target && <div className="bg-ghost" style={px(target)} aria-hidden="true" />}
        {width > 0 &&
          renderItems.map((i) => {
            const isDrag = drag?.id === i.id && drag.live;
            const floating = isDrag && !home;
            const base = floating ? drag!.start : i;
            const style: CSSProperties = px(base);
            if (floating && drag!.mode === "move") style.transform = `translate(${compact ? 0 : drag!.dx}px, ${drag!.dy - 6}px)`;
            if (floating && drag!.mode === "size") {
              if (!compact) style.width = Math.max(MIN_W * colW, (style.width as number) + drag!.dx);
              style.height = Math.max(MIN_H * ROW, (style.height as number) + drag!.dy);
            }
            const isCustom = custom.some((c) => c.id === i.id);
            const auto = autoHeight(i);
            const isMedia = home && mediaIds.has(i.id);
            return (
              <div
                key={i.id}
                className={`bg-block ${isCustom ? "bg-editable" : ""} ${auto ? "auto" : ""} ${editing && sel === i.id ? "lift" : ""} ${isDrag ? "dragging" : ""}`}
                style={style}
                tabIndex={editing ? 0 : -1}
                aria-label={editing ? `${titleOf(i.id)} 블록 · ${i.w}×${i.h}` : undefined}
                onKeyDown={(e) => nudge(e, i.id)}
                onPointerDown={(e) => {
                  if (editing && isCustom && !(e.target as Element).closest(".bg-move")) {
                    e.stopPropagation();
                    setSel(i.id);
                    return;
                  }
                  onDown(e, i.id, "move");
                }}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={clearDrag}
              >
                <div className="bg-body" data-id={i.id} ref={auto ? measureRef : undefined}>{nodeOf(i)}</div>
                {editing && (
                  <>
                    <div className="bg-shield" aria-hidden="true">
                      {(home || isCustom) && <span className="bg-move" title="이동">⋮⋮</span>}
                      <span className="bg-tag">
                        {titleOf(i.id)} · {i.w}×{i.h}
                      </span>
                    </div>
                    {!isCustom && sel === i.id && blocks.find((b) => b.id === i.id)?.removable && (
                      <button className="btn-s sm bg-del" onPointerDown={(e) => e.stopPropagation()} onClick={() => hideBlock(i.id)}>
                        숨기기
                      </button>
                    )}
                    {isCustom && sel === i.id && !links.data?.some(link => link.id === i.id && !link.editable) && (
                      <button className="btn-s sm bg-del" onPointerDown={(e) => e.stopPropagation()} onClick={() => removeCustom(i.id)}>
                        삭제
                      </button>
                    )}
                    {(!isMedia || !compact) && <span
                      className={`bg-size${isMedia ? " bg-media-size" : ""}`}
                      aria-hidden="true"
                      title={isMedia ? "가로폭 조절" : undefined}
                      onPointerDown={(e) => onDown(e, i.id, "size")}
                      onPointerMove={onMove}
                      onPointerUp={onUp}
                      onPointerCancel={clearDrag}
                    >{isMedia ? "↔" : null}</span>}
                  </>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}

function CustomBlock({ c, editing, inlineEdit, scoped, onChange, mediaWidth }: {
  c: Custom; editing: boolean; inlineEdit: boolean; scoped: boolean; onChange: (p: Partial<Custom>) => void;
  mediaWidth?: { value: number; resize: (cols: number) => void };
}) {
  const [draft, setDraft] = useState("");
  const [editLink, setEditLink] = useState(false);
  const showFields = editing || (inlineEdit && editLink);
  const { url, video, view, embed, poster } = linkMedia(c);
  return (
    <section className="panel bg-custom">
      <header className="panel-head">
        {c.kind !== "link" || showFields
          ? <input className="bg-title" value={c.title} aria-label="블록 제목" onChange={(e) => onChange({ title: e.target.value })} />
          : <><h2>{c.title || "링크"}</h2>{c.audience && <span className="bg-link-audience muted">{linkAudiences[c.audience]}</span>}</>}
        {c.kind === "link" && inlineEdit && <button type="button" className="btn-s sm" onClick={() => setEditLink(!editLink)}>
          {editLink ? "완료" : "링크 편집"}
        </button>}
      </header>
      <div className="panel-body">
        {c.kind === "memo" && <textarea className="bg-text" value={c.text} placeholder="메모를 적어요" aria-label="메모" onChange={(e) => onChange({ text: e.target.value })} />}
        {c.kind === "check" && (
          <div className="stack" style={{ gap: 6 }}>
            {c.items.map((it, n) => (
              <label key={n} className="bg-check">
                <input type="checkbox" checked={it.done} onChange={() => onChange({ items: c.items.map((x, m) => (m === n ? { ...x, done: !x.done } : x)) })} />
                <span style={{ textDecoration: it.done ? "line-through" : undefined }}>{it.t}</span>
              </label>
            ))}
            <form
              style={{ display: "flex", gap: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                onChange({ items: [...c.items, { t: draft.trim(), done: false }] });
                setDraft("");
              }}
            >
              <input className="field-input" style={{ flex: 1, minWidth: 0 }} value={draft} placeholder="할 일 추가" aria-label="할 일 추가" onChange={(e) => setDraft(e.target.value)} />
            </form>
          </div>
        )}
        {c.kind === "link" && <div className="bg-link-content">
          {showFields && <div className="bg-link-fields">
            <label className="bg-link-address">링크 주소
              <input className="field-input" type="url" inputMode="url" maxLength={4096} value={c.url} placeholder="https://"
                onChange={(event) => onChange({ url: event.target.value })}/>
            </label>
            <label>링크 표시 방식
              <select value={view} onChange={(event) => onChange({ view: event.target.value as LinkView })}>
                {Object.entries(linkViews).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {scoped && <label>열람 권한
              <select value={c.audience ?? "private"} onChange={(event) => onChange({ audience: event.target.value as LinkAudience })}>
                {Object.entries(linkAudiences).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>}
            {mediaWidth && <label className="bg-link-width">가로폭
              <select value={mediaWidth.value} onChange={event => mediaWidth.resize(Number(event.target.value))}>
                {MEDIA_WIDTHS.map(cols => <option key={cols} value={cols}>{cols === COLS ? `전체 너비 (${cols}칸)` : `${cols}칸`}</option>)}
              </select>
            </label>}
            {c.url.trim() && !url && <small className="muted">http:// 또는 https://로 시작하는 주소를 입력하세요.</small>}
            {view === "embed" && url && !embed && <small className="muted">블록에서 재생하려면 HTTPS 주소가 필요해요.</small>}
            {view === "thumbnail" && url && !video && <small className="muted">자동 썸네일은 YouTube 영상에서 표시돼요.</small>}
          </div>}
          {!showFields && url && <>
            {embed && <iframe src={embed} title={c.title || "링크 미리보기"} loading="lazy"
              sandbox={video ? "allow-scripts allow-same-origin allow-presentation" : "allow-scripts allow-forms allow-presentation"}
              allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>}
            {poster && <YouTubePoster key={poster} id={poster} url={url.href} title={c.title}/>}
            <a href={url.href} target="_blank" rel="noopener noreferrer">{view === "text" ? url.href : video ? "YouTube에서 열기 ↗" : "원본 링크 열기 ↗"}</a>
          </>}
          {!showFields && !url && <small className="muted">편집에서 링크 주소를 입력하세요.</small>}
        </div>}
      </div>
    </section>
  );
}

function YouTubePoster({ id, url, title }: { id: string; url: string; title: string }) {
  const [quality, setQuality] = useState<"maxresdefault" | "mqdefault" | null>("maxresdefault");
  if (!quality) return null;
  return <a className="bg-link-poster" href={url} target="_blank" rel="noopener noreferrer" aria-label="YouTube에서 영상 열기">
    <img src={`https://i.ytimg.com/vi/${id}/${quality}.jpg`} alt={`${title || "YouTube"} 영상 썸네일`}
      loading="lazy" referrerPolicy="no-referrer"
      onLoad={event => {
        if (quality === "maxresdefault" && event.currentTarget.naturalWidth < 320) setQuality("mqdefault");
      }}
      onError={() => setQuality(quality === "maxresdefault" ? "mqdefault" : null)}/>
  </a>;
}
