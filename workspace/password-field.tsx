"use client";

import { useId, useState } from "react";

export function PasswordField({ name, label, disabled, autoComplete = "new-password" }: {
  name: "password" | "confirm"; label: string; disabled: boolean; autoComplete?: "new-password" | "current-password";
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const action = label + (visible ? " 숨기기" : " 보기");
  return <div style={{ minWidth: 0 }}>
    <label htmlFor={id}>{label}</label>
    <div style={{ position: "relative" }}>
      <input id={id} style={{ width: "100%", paddingRight: 46 }} type={visible ? "text" : "password"}
        autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} autoCorrect="off"
        name={name} required disabled={disabled}/>
      <button type="button" aria-label={action} title={action} aria-controls={id}
        disabled={disabled} onClick={() => setVisible(value => !value)}
        style={{ position: "absolute", inset: "0 0 0 auto", width: 44, display: "grid", placeItems: "center",
          padding: 0, background: "transparent", border: 0, color: "inherit", cursor: "pointer" }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/>
          <circle cx="12" cy="12" r="3"/>
          {visible && <path d="M3 3l18 18"/>}
        </svg>
      </button>
    </div>
  </div>;
}
