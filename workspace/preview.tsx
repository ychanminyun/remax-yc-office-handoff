"use client";

import { CHANNEL_META, UNVERIFIED_MARK, type DraftVersion } from "./domain";

export function ContentPreview({ v, compareTo }: { v: DraftVersion; compareTo?: DraftVersion | null }) {
  return (
    <dl className="preview" style={{ margin: 0 }}>
      {CHANNEL_META[v.channel].fields.map((f) => {
        const val = v.content[f.key] ?? "";
        const changed = compareTo && (compareTo.content[f.key] ?? "") !== val;
        return (
          <div key={f.key}>
            <dt>
              {f.label}
              {changed && <span className="changed-dot" title="이전 버전과 다름" />}
            </dt>
            <dd>{val ? highlight(val) : <span className="faint">—</span>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function highlight(text: string) {
  const parts = text.split(/(\[확인 필요[^\]]*\])/g);
  return parts.map((p, i) => (p.startsWith(UNVERIFIED_MARK) ? <mark key={i} className="mark-unverified">{p}</mark> : <span key={i}>{p}</span>));
}

