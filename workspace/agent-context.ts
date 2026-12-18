import type { RegisteredPlugin } from "./agent-capabilities";
import type { AiPlugin } from "./ai-plugins";

export type AgentContext = { memory: string; manual: string; skills: string[]; plugins: RegisteredPlugin[] };

export const codexPluginId = /^[a-z0-9][a-z0-9_.-]*@[a-z0-9][a-z0-9_.-]*$/i;

export function parseAgentContext(input: unknown): AgentContext | null {
  if (!input || typeof input !== "object") return null;
  const { memory, manual, skills, plugins } = input as Partial<AgentContext>;
  if (typeof memory !== "string" || memory.length > 24000 || typeof manual !== "string" || manual.length > 12000) return null;
  if (!Array.isArray(skills) || skills.length > 50 || !skills.every(x => typeof x === "string" && x.length <= 160)) return null;
  if (!Array.isArray(plugins) || plugins.length > 50 || !plugins.every(x => x && typeof x.name === "string" && x.name.length <= 80 &&
    (x.nativeId === undefined || (typeof x.nativeId === "string" && x.nativeId.length <= 150 && codexPluginId.test(x.nativeId))) &&
    (x.provider === "claude" || x.provider === "chatgpt") && Array.isArray(x.keywords) && x.keywords.length <= 50 &&
    x.keywords.every((keyword: unknown) => typeof keyword === "string" && keyword.length <= 240))) return null;
  return { memory, manual, skills, plugins: plugins.map(({ name, provider, keywords, nativeId }) => ({ name, provider, keywords, nativeId })) };
}

export function desktopInstructions(name: string, provider: AiPlugin, context: AgentContext, task?: string) {
  const list = (values: string[]) => values.map(value => "- " + value.replace(/[\r\n]+/g, " ")).join("\n");
  const plugins = context.plugins.filter(plugin => plugin.provider === provider);
  return [
    "# " + name.replace(/[\r\n]+/g, " "),
    "현재 작업에 아래 기억과 업무 기준을 적용하세요. 도구는 이 세션에서 이미 설치·활성화되어 있고 업무에 필요한 경우에 사용하세요. 도구를 찾을 수 없거나 권한이 필요하면 그 사실을 알려 주세요.",
    context.memory.trim() && "## 기억 맥락\n" + context.memory.trim(),
    context.manual.trim() && "## 업무 매뉴얼\n" + context.manual.trim(),
    context.skills.length > 0 && "## 사용할 수 있는 스킬\n" + list(context.skills),
    plugins.length > 0 && "## 사용할 수 있는 플러그인\n" + list(plugins.map(plugin =>
      plugin.name + (plugin.keywords.length ? " · 사용 조건 " + plugin.keywords.join(", ") : ""))),
    task?.trim() && "## 이번 업무\n" + task.trim(),
  ].filter(Boolean).join("\n\n") + "\n";
}


export function desktopTaskUrl(provider: AiPlugin, prompt: string, matchingSkills: string[], matchingPlugins: RegisteredPlugin[]) {
  const mentions = provider === "chatgpt" ? [
    ...matchingSkills.filter(skill => /^\$[a-z0-9][a-z0-9_-]*$/i.test(skill)),
    ...matchingPlugins.flatMap(plugin => plugin.nativeId && codexPluginId.test(plugin.nativeId)
      ? ["[@" + plugin.nativeId.split("@")[0] + "](plugin://" + plugin.nativeId + ")"] : []),
  ] : [];
  const parameters = new URLSearchParams({ [provider === "claude" ? "q" : "prompt"]: [...mentions, prompt].join("\n") });
  const query = parameters.toString().replace(/\+/g, "%20");
  if (prompt.length > 12000 || query.length > 24000) return null;
  return (provider === "claude" ? "claude://cowork/new?" : "codex://new?") + query;
}
