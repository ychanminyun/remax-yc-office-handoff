export const linkViews = { thumbnail: "썸네일 카드", embed: "블록에서 재생", text: "텍스트 링크" } as const;
export const linkAudiences = { private: "나만", office: "이 사무실", admin: "나와 관리자" } as const;

export type LinkView = keyof typeof linkViews;
export type LinkAudience = keyof typeof linkAudiences;
export type LinkSettings = { title: string; url: string; view: LinkView; audience: LinkAudience };
export type BoardLink = LinkSettings & { id: string; editable: boolean; version: number };
export type LinkChange = { id: string; version: number } & (
  { action: "save"; settings: LinkSettings } | { action: "delete" }
);

export function webLink(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

export function youtubeVideo(url: URL | null): string | null {
  if (!url) return null;
  const parts = url.pathname.split("/");
  let id: string | null | undefined;
  if (url.hostname === "youtu.be") id = parts[1];
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com", "youtube-nocookie.com"].includes(url.hostname)) {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    if (["shorts", "embed", "live", "v"].includes(parts[1])) id = parts[2];
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function linkSettings(settings: LinkSettings): LinkSettings | null {
  const url = webLink(settings.url);
  if (!url || (settings.view === "embed" && url.protocol !== "https:" && !youtubeVideo(url))) return null;
  return { ...settings, title: settings.title.trim() || "링크", url: url.href };
}

export function parseLinkChange(value: unknown): LinkChange | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const { id, version, action, settings } = input;
  if (typeof id !== "string" || !/^link-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id) ||
      typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return null;
  if (action === "delete") return version > 0 ? { action, id, version } : null;
  if (action !== "save" || !settings || typeof settings !== "object") return null;
  const { title, url, view, audience } = settings as Record<string, unknown>;
  if (typeof title !== "string" || title.length > 160 || typeof url !== "string" || url.length > 4096 ||
      typeof view !== "string" || !Object.hasOwn(linkViews, view) ||
      typeof audience !== "string" || !Object.hasOwn(linkAudiences, audience)) return null;
  const parsed = linkSettings({ title, url, view: view as LinkView, audience: audience as LinkAudience });
  return parsed ? { action, id, version, settings: parsed } : null;
}
