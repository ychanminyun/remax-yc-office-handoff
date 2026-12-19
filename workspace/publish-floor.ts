import { syncLocal } from "./local-settings";
import { inDemo, officeLocal } from "../demo-view";
import { sharePreview } from "../share-preview";
import { officeLayout, type OfficeFloorSnapshot } from "./office-floor-snapshot";
import { teamApi } from "./team-directory";
import type { Room } from "./team-floor";

const revisions = new Map<string, string>();
const pending = new Map<string, Promise<void>>();

export const localOnlyFloor = () => inDemo() || sharePreview;
export const floorReady = (team: string) => localOnlyFloor() || revisions.has(team);
export const floorPublishing = (team: string) => pending.has(team);

export async function fetchFloor(team: string) {
  await syncLocal(team);
  return teamApi<OfficeFloorSnapshot>("layout?" + new URLSearchParams({ team }));
}

export function observeFloor(team: string, revision: string) {
  revisions.set(team, revision);
}

export function publishFloor(team: string, rooms: Room[]) {
  if (localOnlyFloor()) return Promise.resolve();
  const input = officeLayout(rooms);
  const sent = (pending.get(team) ?? Promise.resolve()).then(async () => {
    const revision = revisions.get(team);
    if (revision === undefined) throw Error("사무실을 불러오는 중이에요.");
    const response = await teamApi<{ revision: string }>("layout", { id: team, revision, rooms: input });
    revisions.set(team, response.revision);
    try { officeLocal.setItem("yc-district-change", crypto.randomUUID()); } catch { /* Server save already succeeded. */ }
  }).finally(() => {
    if (pending.get(team) === sent) pending.delete(team);
  });
  pending.set(team, sent);
  return sent;
}
export const waitForFloor = (team: string) => pending.get(team) ?? Promise.resolve();
