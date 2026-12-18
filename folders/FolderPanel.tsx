"use client";

// 픽셀 오피스 방 폴더 — 방을 누르면 그 안에 "또 하나의 사무실"이 열립니다.
// 하위 폴더 = 방(이름표·문·책상이 있는 방), 에이전트 작업 = 직원이 앉은 책상.
// 방 안의 방으로 끝없이 들어갈 수 있고, 아이콘(사무실)·리스트·컬럼 보기로 전환됩니다.
// 데이터는 이 브라우저(localStorage)에만 저장됩니다.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "./folders.css";

export type FolderRoom = { id: string; name: string; icon: string; short: string };
export type FolderStaff = {
  id: string;
  name: string;
  role: string;
  deptId: string;
  rank: string;
  hair: string;
  shirt: string;
  accent: string;
};

type TaskStatus = "할 일" | "진행 중" | "완료";
type FolderNode = { id: string; roomId: string; parentId: string | null; kind: "folder"; name: string; icon?: string; createdAt: string };
type TaskNode = {
  id: string;
  roomId: string;
  parentId: string | null;
  kind: "task";
  name: string;
  assigneeId: string;
  status: TaskStatus;
  note: string;
  createdAt: string;
};
type Node = FolderNode | TaskNode;
type View = "icon" | "list" | "column";

const KEY = "ai-office-folders-v1";
const VIEW_KEY = "ai-office-folder-view-v1";
const STATUSES: TaskStatus[] = ["할 일", "진행 중", "완료"];
const ROOM_ICONS = ["📁", "🏠", "💡", "🎬", "🖼️", "📊", "🧪", "📣", "🗂️", "⭐"];
const VIEWS: { k: View; l: string; icon: string }[] = [
  { k: "icon", l: "아이콘", icon: "▦" },
  { k: "list", l: "리스트", icon: "☰" },
  { k: "column", l: "컬럼", icon: "▥" },
];

function load(): Node[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Node[]) : [];
  } catch {
    return [];
  }
}
function save(nodes: Node[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(nodes));
  } catch {
    /* 저장 불가 환경 — 메모리로만 유지 */
  }
}
const uid = () => `n_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const byKindThenTime = (a: Node, b: Node) => (a.kind === b.kind ? a.createdAt.localeCompare(b.createdAt) : a.kind === "folder" ? -1 : 1);

/** 방별 노드 개수 (픽셀 오피스 이름표 배지용) */
export function useFolderCounts() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const calc = () => {
      const c: Record<string, number> = {};
      for (const n of load()) c[n.roomId] = (c[n.roomId] ?? 0) + 1;
      setCounts(c);
    };
    calc();
    window.addEventListener("ai-office-folders", calc);
    window.addEventListener("storage", calc);
    return () => {
      window.removeEventListener("ai-office-folders", calc);
      window.removeEventListener("storage", calc);
    };
  }, []);
  return counts;
}

export function Pixel({ s, size = 1 }: { s?: Pick<FolderStaff, "hair" | "shirt" | "accent">; size?: number }) {
  const style = {
    "--pixel-hair": s?.hair ?? "#42283a",
    "--pixel-shirt": s?.shirt ?? "#c9b8ff",
    "--pixel-accent": s?.accent ?? "#fff3b0",
    transform: `scale(${size})`,
  } as CSSProperties;
  return (
    <span className="pixel-employee fw-pixel" style={style} aria-hidden="true">
      <i className="pixel-shadow" />
      <i className="pixel-legs" />
      <i className="pixel-body" />
      <i className="pixel-arm left" />
      <i className="pixel-arm right" />
      <i className="pixel-face">
        <b className="pixel-eyes" />
      </i>
      <i className="pixel-hair" />
      <i className="pixel-headset" />
    </span>
  );
}

export default function FolderPanel({ room, staff, onClose }: { room: FolderRoom; staff: FolderStaff[]; onClose: () => void }) {
  const [nodes, setNodes] = useState<Node[]>(() => load());
  const [cwd, setCwd] = useState<string | null>(null); // null = 방 최상위
  const [view, setViewState] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as View | null;
      return v && ["icon", "list", "column"].includes(v) ? v : "icon";
    } catch {
      return "icon";
    }
  });
  const [picked, setPicked] = useState<string | null>(null); // 컬럼 보기에서 선택한 작업
  const [menu, setMenu] = useState(false);
  const [adding, setAdding] = useState<null | "folder" | "task">(null);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState(ROOM_ICONS[0]);
  const [assignee, setAssignee] = useState(staff[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* noop */
    }
  };

  const commit = useCallback((next: Node[]) => {
    setNodes(next);
    save(next);
    window.dispatchEvent(new Event("ai-office-folders"));
  }, []);

  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === KEY) setNodes(load());
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu) setMenu(false);
      else if (adding) setAdding(null);
      else if (renaming) setRenaming(null);
      else onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (menu && menuRef.current && !menuRef.current.contains(e.target as globalThis.Node)) setMenu(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [menu, adding, renaming, onClose]);

  // ---- 트리 계산 ----
  const roomNodes = useMemo(() => nodes.filter((n) => n.roomId === room.id), [nodes, room.id]);
  const childrenOf = useCallback((id: string | null) => roomNodes.filter((n) => n.parentId === id).sort(byKindThenTime), [roomNodes]);
  const descendants = useCallback(
    (id: string): Node[] => {
      const out: Node[] = [];
      const stack = [id];
      while (stack.length) {
        const cur = stack.pop()!;
        for (const n of roomNodes) {
          if (n.parentId !== cur) continue;
          out.push(n);
          stack.push(n.id);
        }
      }
      return out;
    },
    [roomNodes],
  );
  const path: FolderNode[] = [];
  for (let id = cwd; id; ) {
    const n = roomNodes.find((x) => x.id === id);
    if (!n || n.kind !== "folder") break;
    path.unshift(n);
    id = n.parentId;
  }
  const here = childrenOf(cwd);
  const folders = here.filter((n): n is FolderNode => n.kind === "folder");
  const tasks = here.filter((n): n is TaskNode => n.kind === "task");
  const staffOf = (id: string) => staff.find((s) => s.id === id);
  const countIn = (id: string) => {
    const all = descendants(id);
    const t = all.filter((n): n is TaskNode => n.kind === "task");
    return { folders: all.length - t.length, tasks: t.length, done: t.filter((x) => x.status === "완료").length, working: t.filter((x) => x.status === "진행 중").length };
  };
  const roomTone = (id: string) => {
    const c = countIn(id);
    if (!c.tasks) return "empty";
    if (c.done === c.tasks) return "done";
    if (c.working) return "working";
    return "waiting";
  };
  const allTasks = roomNodes.filter((n): n is TaskNode => n.kind === "task");
  const codeOf = (f: FolderNode) => {
    const sibs = childrenOf(f.parentId).filter((n) => n.kind === "folder");
    const base = f.parentId ? path.map((p) => childrenOf(p.parentId).filter((x) => x.kind === "folder").indexOf(p) + 1).join(".") : "";
    return `${room.short.split(".")[0]}.${base ? `${base}.` : ""}${sibs.indexOf(f) + 1}`;
  };

  // ---- 동작 ----
  const enter = (id: string | null) => {
    setCwd(id);
    setPicked(null);
    setConfirmDel(null);
  };
  const startAdd = (kind: "folder" | "task") => {
    setMenu(false);
    setAdding(kind);
    setName("");
    setNote("");
    setIcon(ROOM_ICONS[0]);
    setAssignee(staff[0]?.id ?? "");
  };
  const submitAdd = () => {
    const n = name.trim();
    if (!n || !adding) return;
    const createdAt = new Date().toISOString();
    const node: Node =
      adding === "folder"
        ? { id: uid(), roomId: room.id, parentId: cwd, kind: "folder", name: n, icon, createdAt }
        : { id: uid(), roomId: room.id, parentId: cwd, kind: "task", name: n, assigneeId: assignee, status: "할 일", note: note.trim(), createdAt };
    commit([...nodes, node]);
    setAdding(null);
  };
  const remove = (id: string) => {
    const kill = new Set([id, ...descendants(id).map((n) => n.id)]);
    commit(nodes.filter((n) => !kill.has(n.id)));
    setConfirmDel(null);
    if (picked && kill.has(picked)) setPicked(null);
    if (cwd && kill.has(cwd)) setCwd(null);
  };
  const rename = (id: string) => {
    const t = renameText.trim();
    if (t) commit(nodes.map((n) => (n.id === id ? { ...n, name: t } : n)));
    setRenaming(null);
  };
  const setStatus = (id: string, status: TaskStatus) => commit(nodes.map((n) => (n.id === id && n.kind === "task" ? { ...n, status } : n)));

  // ---- 공용 조각 ----
  const actions = (n: Node) =>
    confirmDel === n.id ? (
      <span className="fw-actions confirm" onClick={(e) => e.stopPropagation()}>
        <small>{n.kind === "folder" && descendants(n.id).length ? "안의 항목도 삭제" : "삭제할까요?"}</small>
        <button className="danger" onClick={() => remove(n.id)}>삭제</button>
        <button onClick={() => setConfirmDel(null)}>취소</button>
      </span>
    ) : (
      <span className="fw-actions" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => { setRenaming(n.id); setRenameText(n.name); }} aria-label={`${n.name} 이름 바꾸기`} title="이름 바꾸기">✏️</button>
        <button onClick={() => setConfirmDel(n.id)} aria-label={`${n.name} 삭제`} title="삭제">🗑️</button>
      </span>
    );
  const nameEl = (n: Node, editable = true) =>
    editable && renaming === n.id ? (
      <form className="fw-rename" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); rename(n.id); }}>
        <input autoFocus value={renameText} onFocus={(e) => e.target.select()} onChange={(e) => setRenameText(e.target.value)} onBlur={() => rename(n.id)} aria-label="새 이름" />
      </form>
    ) : (
      <b>{n.name}</b>
    );
  const chips = (t: TaskNode) => (
    <span className="fw-status" role="group" aria-label="진행 상태" onClick={(e) => e.stopPropagation()}>
      {STATUSES.map((s, i) => (
        <button key={s} className={t.status === s ? `on s${i}` : ""} onClick={() => setStatus(t.id, s)}>{s}</button>
      ))}
    </span>
  );

  // ---- 아이콘 보기: 방 안의 사무실 ----
  const roomCard = (f: FolderNode) => {
    const c = countIn(f.id);
    const inner = childrenOf(f.id);
    const innerTasks = inner.filter((n): n is TaskNode => n.kind === "task");
    const innerRooms = inner.filter((n) => n.kind === "folder").length;
    const desks = Math.max(3, Math.min(6, innerTasks.length));
    return (
      <div
        key={f.id}
        className={`fw-room tone-${roomTone(f.id)}`}
        role="button"
        tabIndex={0}
        aria-label={`${f.name} 방 들어가기`}
        onClick={() => renaming !== f.id && enter(f.id)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), enter(f.id))}
      >
        <span className="fw-tab">
          <span>{f.icon ?? "📁"}</span>
          {nameEl(f)}
          <i className={`fw-dot tone-${roomTone(f.id)}`} />
          <em>📂{c.folders + c.tasks ? ` ${c.folders + c.tasks}` : ""}</em>
        </span>
        <span className="fw-door" />
        {actions(f)}
        <span className="fw-plant" />
        <span className="fw-desks">
          {Array.from({ length: desks }, (_, i) => {
            const t = innerTasks[i];
            return (
              <span key={i} className={`fw-mini-desk ${t ? `has s${STATUSES.indexOf(t.status)}` : ""}`}>
                {t && <Pixel s={staffOf(t.assigneeId)} size={0.42} />}
                <i />
              </span>
            );
          })}
        </span>
        <span className="fw-room-meta">
          {innerRooms ? `방 ${innerRooms}` : ""}{innerRooms && innerTasks.length ? " · " : ""}{innerTasks.length ? `작업 ${innerTasks.length}` : ""}
          {!innerRooms && !innerTasks.length ? "비어 있음" : ""}
        </span>
        <span className="fw-code">{codeOf(f)}</span>
      </div>
    );
  };

  const deskCard = (t: TaskNode) => {
    const s = staffOf(t.assigneeId);
    return (
      <div key={t.id} className={`fw-desk s${STATUSES.indexOf(t.status)}`}>
        <span className="fw-seat">
          <Pixel s={s} size={0.9} />
          <span className="fw-desk-top"><i /></span>
        </span>
        <span className="fw-desk-copy">
          {nameEl(t)}
          <small>👤 {s?.name ?? "미배정"}{s ? ` · ${s.role}` : ""}</small>
          {t.note && <small className="fw-note">{t.note}</small>}
          {chips(t)}
        </span>
        {actions(t)}
      </div>
    );
  };

  const iconView = (
    <div className="fw-floor">
      <section className="fw-zone">
        <span className="fw-tab static">
          <span>🤖</span>
          <b>작업 데스크</b>
          <em>{tasks.length}</em>
        </span>
        {tasks.length ? (
          <div className="fw-desk-grid">{tasks.map((t) => deskCard(t))}</div>
        ) : (
          <button className="fw-ghost wide" onClick={() => startAdd("task")}>＋ 에이전트 작업 추가 — 이 방 직원 책상에 일을 올려요</button>
        )}
        <span className="fw-code">desk.zone</span>
      </section>
      <div className="fw-room-grid">
        {folders.map((f) => roomCard(f))}
        <button className="fw-ghost room" onClick={() => startAdd("folder")}>
          <span>＋</span>하위 방(폴더) 만들기
        </button>
      </div>
    </div>
  );

  // ---- 리스트 보기 ----
  const listView = (
    <div className="fw-list">
      {here.length === 0 ? (
        empty()
      ) : (
        <table>
          <thead>
            <tr><th>이름</th><th>종류</th><th>담당·내용</th><th>상태</th><th /></tr>
          </thead>
          <tbody>
            {here.map((n) =>
              n.kind === "folder" ? (
                <tr key={n.id} className="folder" onClick={() => renaming !== n.id && enter(n.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && enter(n.id)}>
                  <td><span className="fw-cell"><span>{n.icon ?? "📁"}</span>{nameEl(n)}</span></td>
                  <td>방</td>
                  <td className="muted">방 {countIn(n.id).folders} · 작업 {countIn(n.id).tasks}</td>
                  <td><i className={`fw-dot tone-${roomTone(n.id)}`} /> {countIn(n.id).tasks ? `${countIn(n.id).done}/${countIn(n.id).tasks} 완료` : "—"}</td>
                  <td>{actions(n)}</td>
                </tr>
              ) : (
                <tr key={n.id}>
                  <td><span className="fw-cell"><span>🤖</span>{nameEl(n)}</span></td>
                  <td>작업</td>
                  <td className="muted">{staffOf(n.assigneeId)?.name ?? "미배정"}{n.note ? ` · ${n.note}` : ""}</td>
                  <td>{chips(n)}</td>
                  <td>{actions(n)}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
    </div>
  );

  // ---- 컬럼 보기 (Finder처럼 단계별 열) ----
  const columns: (string | null)[] = [null, ...path.map((p) => p.id)];
  const pickedTask = picked ? (roomNodes.find((n) => n.id === picked) as TaskNode | undefined) : undefined;
  const columnView = (
    <div className="fw-columns">
      {columns.map((parent, ci) => {
        const items = childrenOf(parent);
        const openId = ci < path.length ? path[ci].id : null;
        return (
          <div key={parent ?? "root"} className="fw-col">
            <header>{ci === 0 ? `${room.icon} ${room.name}` : `${path[ci - 1].icon ?? "📁"} ${path[ci - 1].name}`}</header>
            {items.length === 0 && <p className="fw-col-empty">비어 있음</p>}
            {items.map((n) => (
              <div
                key={n.id}
                role="button"
                tabIndex={0}
                className={`fw-col-item ${n.id === openId || n.id === picked ? "on" : ""} ${n.kind}`}
                onClick={() => {
                  if (renaming === n.id) return;
                  if (n.kind === "folder") enter(n.id);
                  else {
                    setCwd(parent);
                    setPicked(n.id);
                  }
                }}
                onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && (n.kind === "folder" ? enter(n.id) : (setCwd(parent), setPicked(n.id)))}
              >
                <span>{n.kind === "folder" ? n.icon ?? "📁" : "🤖"}</span>
                {nameEl(n, n.id !== picked)}
                {n.kind === "folder" ? <i className="fw-chev">›</i> : <i className={`fw-dot tone-${n.status === "완료" ? "done" : n.status === "진행 중" ? "working" : "waiting"}`} />}
              </div>
            ))}
          </div>
        );
      })}
      {pickedTask && (
        <div className="fw-col detail">
          <header>🤖 작업 상세</header>
          <div className="fw-detail">
            <Pixel s={staffOf(pickedTask.assigneeId)} />
            {nameEl(pickedTask)}
            <small>👤 {staffOf(pickedTask.assigneeId)?.name ?? "미배정"} · {staffOf(pickedTask.assigneeId)?.role}</small>
            {pickedTask.note && <p>{pickedTask.note}</p>}
            {chips(pickedTask)}
            {actions(pickedTask)}
          </div>
        </div>
      )}
    </div>
  );

  function empty() {
    return (
      <div className="fw-empty">
        <span>🗂️</span>
        <b>{cwd ? "빈 방이에요" : "아직 아무것도 없어요"}</b>
        <p>＋ 버튼으로 하위 방(폴더)이나 에이전트 작업을 추가하세요.</p>
      </div>
    );
  }

  const current = path.at(-1);
  return (
    <div className="fw-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="fw win" role="dialog" aria-modal="true" aria-label={`${room.name} 워크스페이스`}>
        <div className="win-bar">
          <span>📂 {room.short}{path.map((p) => ` / ${p.name}`).join("")}</span>
          <button className="fw-x" onClick={onClose} aria-label="닫기">✕</button>
        </div>

        <header className="fw-head">
          <div className="fw-title">
            <span className="fw-icon">{current ? current.icon ?? "📁" : room.icon}</span>
            <div>
              <h2>{current ? current.name : room.name}</h2>
              <p>
                전체 작업 {allTasks.length} · 완료 {allTasks.filter((t) => t.status === "완료").length} · 방 {roomNodes.length - allTasks.length}
              </p>
            </div>
          </div>
          <div className="fw-tools">
            <div className="fw-views" role="radiogroup" aria-label="보기 방식">
              {VIEWS.map((v) => (
                <button key={v.k} role="radio" aria-checked={view === v.k} className={view === v.k ? "on" : ""} onClick={() => setView(v.k)} title={`${v.l} 보기`}>
                  <span aria-hidden>{v.icon}</span> {v.l}
                </button>
              ))}
            </div>
            <div className="fw-add" ref={menuRef}>
              <button className="fw-plus" onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu} aria-label="추가">＋</button>
              {menu && (
                <div className="fw-menu" role="menu">
                  <button role="menuitem" onClick={() => startAdd("folder")}>
                    📁 <span><b>하위 방(폴더) 추가</b><small>안에 또 하나의 사무실</small></span>
                  </button>
                  <button role="menuitem" onClick={() => startAdd("task")}>
                    🤖 <span><b>에이전트 작업 추가</b><small>직원 책상에 일 올리기</small></span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <nav className="fw-crumbs" aria-label="경로">
          <button className={cwd === null ? "on" : ""} onClick={() => enter(null)}>{room.icon} {room.name}</button>
          {path.map((p) => (
            <span key={p.id}>
              <i>›</i>
              <button className={cwd === p.id ? "on" : ""} onClick={() => enter(p.id)}>{p.icon ?? "📁"} {p.name}</button>
            </span>
          ))}
          {cwd && <button className="fw-up" onClick={() => enter(path.at(-2)?.id ?? null)}>↑ 상위로</button>}
        </nav>

        <div className={`fw-body view-${view}`}>{view === "icon" ? iconView : view === "list" ? listView : columnView}</div>

        <footer className="fw-foot">방을 누르면 그 안의 사무실로 들어가요 · Esc로 닫기 · 이 브라우저에만 저장 · 에이전트 작업은 기록용(직원 캐릭터 동작과 미연결)</footer>

        {adding && (
          <div className="fw-pop-bg" onMouseDown={(e) => e.target === e.currentTarget && setAdding(null)}>
            <form className="fw-pop" onSubmit={(e) => { e.preventDefault(); submitAdd(); }}>
              <b>{adding === "folder" ? "📁 새 하위 방(폴더)" : "🤖 새 에이전트 작업"} <small>· {current ? current.name : room.name} 안에</small></b>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={adding === "folder" ? "방 이름 (예: 11월 트렌드)" : "할 일 (예: 경쟁 채널 트렌드 5개 정리)"} />
              {adding === "folder" ? (
                <div className="fw-icons" role="radiogroup" aria-label="방 아이콘">
                  {ROOM_ICONS.map((ic) => (
                    <button type="button" key={ic} role="radio" aria-checked={icon === ic} className={icon === ic ? "on" : ""} onClick={() => setIcon(ic)}>{ic}</button>
                  ))}
                </div>
              ) : (
                <>
                  <div className="fw-who" role="radiogroup" aria-label="담당 직원">
                    {staff.map((s) => (
                      <button type="button" key={s.id} role="radio" aria-checked={assignee === s.id} className={assignee === s.id ? "on" : ""} onClick={() => setAssignee(s.id)}>
                        <span className="fw-who-pic"><Pixel s={s} size={0.5} /></span>
                        <span>{s.name}<small>{s.rank === "lead" ? "팀장" : s.role}</small></span>
                      </button>
                    ))}
                  </div>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="메모 (선택)" rows={2} />
                </>
              )}
              <div className="fw-pop-actions">
                <button type="button" className="btn" onClick={() => setAdding(null)}>취소</button>
                <button type="submit" className="btn btn-primary" disabled={!name.trim()}>추가</button>
              </div>
            </form>
          </div>
        )}
      </section>
    </div>
  );
}
