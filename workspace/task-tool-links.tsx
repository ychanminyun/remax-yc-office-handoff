export type ToolMatches = {href: string; label: string; detail: string}[];

export function TaskToolLinks({ tools }: { tools?: ToolMatches }) {
  if (!tools?.length) return null;
  return <div className="task-tool-links">
    {tools.map(tool => <div key={tool.href + tool.label}>
      <p>{tool.detail}</p>
      <a href={tool.href} target="_blank" rel="noopener noreferrer">{tool.label} ↗</a>
    </div>)}
    <small>사무실 연결 전 · 데모</small>
  </div>;
}
