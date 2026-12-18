import { useId } from "react";
import { AGENT_LOOKS, isPresetAgentLook, looksFor, sheetUrl } from "./office-art";
import { randomAgentLook } from "./office-character";
import type { FloorAgent } from "./team-floor";

export function AgentPortrait({ look }: { look: number }) {
  return <span aria-hidden="true" className="agent-portrait" data-agent-look={look}
    style={{ backgroundImage: `url(${sheetUrl(look)})` }}/>;
}

export function AgentCharacterPicker({ agent, onChange, disabled, occupiedLooks }: {
  agent: Pick<FloorAgent, "id" | "look">;
  onChange: (look: number) => void;
  occupiedLooks: number[];
  disabled?: boolean;
}) {
  const group = useId();
  const current = looksFor(agent.id, agent.look);
  const hasPreset = isPresetAgentLook(agent.look);
  const label = (look: number) => `캐릭터 ${String(look).padStart(2, "0")}`;
  const generate = () => onChange(randomAgentLook([...occupiedLooks, current]));

  return <details className="agent-character-picker">
    <summary>
      <AgentPortrait look={current}/>
      <span>캐릭터 아트 <small>{hasPreset ? label(current) : "자동 배정"}</small></span>
    </summary>
    <fieldset disabled={disabled}>
      <legend>캐릭터 선택</legend>
      <div className="agent-character-controls">
        <label className="agent-character-auto">
          <input type="radio" name={group} checked={!hasPreset} onChange={generate}/>
          <span>자동 배정</span>
        </label>
        <button type="button" className="btn-s sm" onClick={generate}>새 조합 뽑기</button>
      </div>
      <div className="agent-character-grid">
        {AGENT_LOOKS.map(look => <label key={look} title={label(look)}>
          <input type="radio" name={group} aria-label={label(look)} checked={agent.look === look}
            onChange={() => onChange(look)}/>
          <span className="agent-character-option">
            <AgentPortrait look={look}/>
            <span aria-hidden="true">{String(look).padStart(2, "0")}</span>
          </span>
        </label>)}
      </div>
    </fieldset>
  </details>;
}
