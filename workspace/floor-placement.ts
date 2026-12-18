import type { Room } from "./team-floor";
import { clampBox, firstFree, hit, COLS, type Box } from "./block-grid";

export function resetPositions(rooms: Room[], template: Room[]) {
  const defaults = new Map(template.map(room => [room.id, room]));
  const placed = rooms.flatMap(room => {
    const box = defaults.get(room.id);
    return box ? [box] : [];
  });
  return rooms.map(room => {
    const box = defaults.get(room.id) ?? firstFree(placed, 3, 6);
    if (!defaults.has(room.id)) placed.push({...room, ...box});
    const {x,y,w,h} = box;
    return {...room,x,y,w,h};
  });
}

export function placement(start: Box, mode: "move" | "size", dx: number, dy: number) {
  return mode === "move"
    ? clampBox({...start,x:start.x+dx,y:start.y+dy})
    : clampBox({...start,w:Math.min(COLS-start.x,start.w+dx),h:start.h+dy});
}

// Reserve the drop position first. Recompute from the original layout on every
// preview so reversing direction never accumulates moves or compacts gaps.
export function insertRoom(rooms: Room[], id: string, box: Box): Room[] {
  const source = rooms.find(room => room.id === id);
  if (!source) return rooms;
  const others = rooms.filter(room => !room.hidden && room.id !== id);
  const placed = new Map<string,Box>([[id,box]]);
  const overlaps = (candidate: Box) => [...placed.values()].filter(other => hit(other,candidate));
  const order = (a:Room,b:Room) => a.y-b.y || a.x-b.x;

  // When moving right within a row, shift the intervening rooms toward the
  // vacated slot if the entire chain fits. Otherwise flow right and wrap.
  if (source.y === box.y && box.x > source.x) {
    for (const room of [...others].sort((a,b) => b.x-a.x || a.y-b.y)) {
      const next = {...room};
      let hits = overlaps(next);
      while (hits.length) {
        next.x = Math.min(...hits.map(r => r.x))-room.w;
        hits = overlaps(next);
      }
      if (next.x < 0) break;
      placed.set(room.id,next);
    }
    if (placed.size !== others.length+1) {
      placed.clear();
      placed.set(id,box);
    }
  }
  if (placed.size === 1) {
    for (const room of others.sort(order)) {
      const next = {...room};
      // A room below an expanding bottom edge keeps its column.
      if (box.h > source.h && room.y >= source.y + source.h && hit(next,box)) {
        next.y = box.y + box.h;
      }
      let hits = overlaps(next);
      if (hits.length) {
        let bottom = Infinity;
        while (hits.length) {
          bottom = Math.min(bottom,...hits.map(r => r.y+r.h));
          next.x = Math.max(...hits.map(r => r.x+r.w));
          if (next.x+room.w > COLS) {
            next.x = 0;
            next.y = bottom;
            bottom = Infinity;
          }
          hits = overlaps(next);
        }
      }
      placed.set(room.id,next);
    }
  }
  return rooms.map(room => {
    if (room.id === id) return {...room,x:box.x,y:box.y,w:box.w,h:box.h};
    const next = placed.get(room.id);
    return next && (next.x !== room.x || next.y !== room.y)
      ? {...room,x:next.x,y:next.y} : room;
  });
}
