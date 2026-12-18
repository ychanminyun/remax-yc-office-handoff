// 픽셀 사무실 아트 (AI-Agent-Office_Art-Kit_v001 → public/office-art) 공용 도우미
// - 선택한 외형이나 자동 조합을 사용하고, 예전 에이전트는 ID에 연결된 기존 외형을 사용
// - 시트: 56×60 프레임, 4열 × 6행 (idle-front · walk-south · walk-north · walk-west · walk-east · work-seated-south)
// - 발 기준점 (28, 58)

import { CHARACTER_ART_PATH, isGeneratedLook } from "./office-character";
import { ART_AGENT_COUNT, ART_FRAME, ART_FRAME_MS, ART_ROWS, ART_SPRITES, ART_TILES } from "./office-art.gen";

export const ART_BASE = "/office-art";
export const FRAME = ART_FRAME;
export const AGENT_LOOKS = Array.from({ length: ART_AGENT_COUNT }, (_, index) => index + 1);
export type SpriteName = keyof typeof ART_SPRITES;
export type ArtAction = (typeof ART_ROWS)[number];
export const SPRITES = ART_SPRITES;

export function isPresetAgentLook(look: unknown): look is number {
  return typeof look === "number" && Number.isInteger(look) && look >= 1 && look <= ART_AGENT_COUNT;
}

export function isAgentLook(look: unknown): look is number {
  return isPresetAgentLook(look) || isGeneratedLook(look);
}

/** 저장한 캐릭터 또는 고유 ID에 고정된 기존 캐릭터 */
export function looksFor(id: string, look?: number): number {
  if (isAgentLook(look)) return look;
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % ART_AGENT_COUNT) + 1;
}

export function sheetUrl(look: number): string {
  const generated = isGeneratedLook(look);
  return generated ? `${CHARACTER_ART_PATH}${look}.svg`
    : `${ART_BASE}/agents/agent-${String(look).padStart(3, "0")}.png`;
}
export const spriteUrl = (name: SpriteName) => `${ART_BASE}/sprites/${name}.png`;
export const HALL_TILE = `${ART_BASE}/tiles/hall.png`;

export const rowOf = (a: ArtAction) => ART_ROWS.indexOf(a);
/** 한 바퀴(4프레임) 재생 시간 ms — manifest의 frameMs × 4. 서 있을 땐 0 (정지 프레임) */
export const cycleMs = (a: ArtAction) => (a === "idle-front" ? 0 : ((ART_FRAME_MS as Record<string, number>)[a] ?? 0) * 4);

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** 방 바닥색과 가장 가까운 키트 바닥 재질 */
export function tileFor(color: string): string {
  const [r, g, b] = hex(color.length === 7 ? color : "#f4e5d0");
  let best = "cream";
  let bestD = Infinity;
  for (const [name, t] of Object.entries(ART_TILES)) {
    if (t.repeat) continue;
    const [r2, g2, b2] = hex(t.avg);
    const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return `${ART_BASE}/tiles/${best}.png`;
}
