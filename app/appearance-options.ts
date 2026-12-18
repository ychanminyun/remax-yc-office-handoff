export const appearanceOptions = [
  { k: "system", l: "시스템", icon: "🖥️", hint: "기기 설정에 따라 라이트 또는 다크 모드 사용" },
  { k: "light", l: "라이트", icon: "☀️", hint: "기본 밝은 화면" },
  { k: "dark", l: "다크", icon: "🌙", hint: "어두운 배경" },
  { k: "mono", l: "클린 모노톤", icon: "◐", hint: "흑백과 명도로 구분" },
  { k: "glass", l: "애플 글래스", icon: "🫧", hint: "반투명 배경과 블러" },
] as const;

export type AppearancePref = typeof appearanceOptions[number]["k"];
export type Appearance = Exclude<AppearancePref,"system">;

export function isAppearancePref(value: unknown): value is AppearancePref {
  return appearanceOptions.some(option => option.k === value);
}

export const appearanceSessionHeader = "X-YC-Appearance-Session";
