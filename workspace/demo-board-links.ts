import { demoRole, officeLocal } from "../demo-view";
import { parseLinkChange, type BoardLink } from "./board-links";

type DemoLink = Omit<BoardLink, "editable"> & { owner: string };

export function demoBoardLinks(team: string, payload?: unknown) {
  const role = demoRole(document.cookie) ?? "yt";
  if (role !== "admin" && role !== team) throw Error("이 사무실에 접근할 권한이 없어요.");
  const key = `yc-board-links:${team}`;
  const links: DemoLink[] = JSON.parse(officeLocal.getItem(key) ?? "[]");
  const toVisible = ({ owner, ...link }: DemoLink): BoardLink => ({ ...link, editable: role === owner });
  if (!payload) return links.filter(link => link.owner === role || link.audience === "office" ||
    (link.audience === "admin" && role === "admin")).map(toVisible);

  const change = parseLinkChange(payload);
  if (!change) throw Error("링크 주소와 설정을 확인해 주세요.");
  const index = links.findIndex(link => link.id === change.id);
  const previous = links[index];
  if ((previous && (previous.owner !== role || previous.version !== change.version)) || (!previous && change.version > 0)) {
    throw Error("링크가 다른 화면에서 변경되었어요. 변경 사항을 취소하고 다시 편집해 주세요.");
  }
  if (change.action === "delete") {
    links.splice(index, 1);
    officeLocal.setItem(key, JSON.stringify(links));
    return null;
  }
  const next = { ...change.settings, id: change.id, owner: role, version: change.version + 1 };
  if (previous) links[index] = next;
  else links.push(next);
  officeLocal.setItem(key, JSON.stringify(links));
  return toVisible(next);
}
