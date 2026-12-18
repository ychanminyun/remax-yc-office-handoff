// 에이전트가 쓰는 AI 플러그인 — Claude(기본) · ChatGPT(Codex)
// - 자동 배정은 Claude가 기본이에요. 에이전트마다, 일마다 바꿀 수 있어요.
// - 배포 후에는 쓰는 사람마다 자기 Claude · ChatGPT 계정을 연결센터에서 연결해요 (지금은 데모라 연결되지 않아요).

export type AiPlugin = "claude" | "chatgpt";
export type AiChoice = "auto" | AiPlugin;

export const AI_PLUGINS: Record<AiPlugin, { label: string; maker: string; good: string }> = {
  claude: { label: "Claude", maker: "Anthropic", good: "글 · 기획 · 검수 · 판단이 많은 일" },
  chatgpt: { label: "ChatGPT (Codex)", maker: "OpenAI", good: "코드 · 자동화 · 데이터 정리" },
};
export const DEFAULT_AI: AiPlugin = "claude";

export const AI_CHOICES: { k: AiChoice; l: string }[] = [
  { k: "auto", l: "자동 (Claude)" },
  { k: "claude", l: "Claude" },
  { k: "chatgpt", l: "ChatGPT (Codex)" },
];

/** 실제로 쓸 AI: '자동'이면 기본(Claude) */
export const resolveAi = (c?: AiChoice): AiPlugin => (!c || c === "auto" ? DEFAULT_AI : c);
export const aiLabel = (c?: AiChoice) => AI_PLUGINS[resolveAi(c)].label;
