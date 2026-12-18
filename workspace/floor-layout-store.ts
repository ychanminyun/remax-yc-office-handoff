import { officeLocal, officeStorageKey } from "../demo-view";
import type {Room} from "./team-floor";

export const floorKey = (team: string) => "yc-floor-v1:" + team;
export const floorChanged = "yc-floor-change";

export function subscribeToFloorLayout(callback: () => void) {
  function stored(event: StorageEvent) {
    if (event.key === null || event.key.startsWith(officeStorageKey("yc-floor-v1:"))) callback();
  }
  window.addEventListener(floorChanged, callback);
  window.addEventListener("storage", stored);
  return () => {
    window.removeEventListener(floorChanged, callback);
    window.removeEventListener("storage", stored);
  };
}

export function readFloorLayout(team: string) {
  try { return officeLocal.getItem(floorKey(team)); } catch { return null; }
}

export type LayoutEdit = { before: Room[]; after: Room[] };
export type LayoutHistory = { past: LayoutEdit[]; future: LayoutEdit[] };
export const emptyLayoutHistory: LayoutHistory = { past: [], future: [] };
const HISTORY_LIMIT = 30;

export function floorRecord(raw: string | null) {
  const empty = { rooms: null, history: emptyLayoutHistory };
  if (!raw) return empty;
  try {
    const saved = JSON.parse(raw);
    if (Array.isArray(saved)) return { ...empty, rooms: saved as Room[] };
    if (saved?.version === 2 && (saved.rooms === null || Array.isArray(saved.rooms))) {
      const entries = (stack: unknown): LayoutEdit[] => Array.isArray(stack)
        ? stack.filter(item => Array.isArray(item?.before) && Array.isArray(item?.after)).slice(-HISTORY_LIMIT)
        : [];
      return { rooms: saved.rooms as Room[] | null, history: { past: entries(saved.history?.past), future: entries(saved.history?.future) } };
    }
  } catch { /* Use the template when the saved layout is unreadable. */ }
  return empty;
}

export function roomsFromLayout(raw: string | null, fallback: Room[]): Room[] {
  return floorRecord(raw).rooms ?? fallback;
}

export function writeFloorRecord(team: string, rooms: Room[] | null, history: LayoutHistory) {
  const { past, future } = history;
  if (!past.length && !future.length) {
    if (rooms) officeLocal.setItem(floorKey(team), JSON.stringify(rooms));
    else officeLocal.removeItem(floorKey(team));
    return;
  }
  officeLocal.setItem(floorKey(team), JSON.stringify({
    version: 2,
    rooms,
    history: { past: past.slice(-HISTORY_LIMIT), future: future.slice(-HISTORY_LIMIT) },
  }));
}

const position = ({x,y,w,h}: Room) => [x,y,w,h].join(",");
export const layoutKey = (rooms: Room[]) => JSON.stringify(rooms.map(room => [room.id, position(room)]));

export function layoutEdit(before: Room[], after: Room[]): LayoutEdit {
  const positions = (rooms: Room[]) => new Map(rooms.map(room => [room.id, position(room)]));
  const old = positions(before);
  const next = positions(after);
  return {
    before: before.filter(room => next.get(room.id) !== position(room)),
    after: after.filter(room => old.get(room.id) !== position(room)),
  };
}

export function restoreLayout(current: Room[], from: Room[], to: Room[]) {
  const original = new Map(from.map(room => [room.id, room]));
  const target = new Map(to.map(room => [room.id, room]));
  const present = new Set(current.map(room => room.id));
  const restored = current.flatMap(room => {
    const before = original.get(room.id);
    const after = target.get(room.id);
    if (!before) return [room];
    if (!after) return [];
    const {x,y,w,h} = after;
    return [{...room,x,y,w,h}];
  });
  for (const room of to) if (!original.has(room.id) && !present.has(room.id)) restored.push(room);
  return restored;
}
