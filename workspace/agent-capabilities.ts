import type { ToolMatches } from "./task-tool-links";
import type { FloorAgent } from "./team-floor";
import { findTaskTools } from "./task-tools.mjs";
import { resolveAi, type AiChoice, type AiPlugin } from "./ai-plugins";

export type RegisteredPlugin = { name: string; keywords: string[]; provider: AiPlugin; nativeId?: string };
export type AgentToolPlan = { provider: AiPlugin; skills: string[]; plugins: string[] };

const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function skillsOf(agent: Pick<FloorAgent, "skills" | "role">) {
  return agent.skills ?? agent.role.replace(/^팀장:\s*/, "").split(/[·,]/).map(part => part.trim()).filter(Boolean).slice(0, 4);
}

export function planAgentTask(text: string, agent: FloorAgent, choice?: AiChoice) {
  const provider = resolveAi(choice);
  const request = normalize(text);
  const mentioned = (name: string) => {
    const term = normalize(name);
    return term.length >= 2 && request.includes(term);
  };
  const candidates: ToolMatches = findTaskTools(text, provider);
  const available = (agent.plugins ?? []).filter(plugin => plugin.provider === provider);
  const matchesLabel = (name: string, label: string) => normalize(name) === normalize(label.split(" · ").at(-1) ?? label);
  const plugins = available.filter(plugin => mentioned(plugin.name) || plugin.keywords.some(mentioned) ||
    candidates.some(candidate => matchesLabel(plugin.name, candidate.label)));
  const skills = skillsOf(agent).filter(skill => mentioned(skill) ||
    skill.split(/\s+/).some(word => normalize(word).length >= 3 && mentioned(word)));
  const plan: AgentToolPlan = { provider, skills, plugins: plugins.map(plugin => plugin.name) };
  return {
    plan,
    missing: candidates.filter(candidate => !plugins.some(plugin => matchesLabel(plugin.name, candidate.label))),
  };
}

export const manualOf = (a: FloorAgent, room: {name:string}) =>
  a.manual ?? `${room.name}에서 ${a.role.replace(/^팀장:\s*/, "")}을(를) 맡아요. 결과물은 팀 폴더에 저장하고, 대표 승인 전에는 밖으로 보내지 않아요.`;
