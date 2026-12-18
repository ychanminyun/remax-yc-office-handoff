"use client";

// 새 직원 뽑기 — 부서를 정하고 이름·직책·생김새·혼잣말을 입력합니다.
// 내보냈던 기본 직원도 여기서 다시 데려올 수 있습니다.

import { useEffect, useState } from "react";
import { Pixel } from "./FolderPanel";
import { hireStaff, rehireStaff } from "./agentBridge";

type Look = { hair: string; shirt: string; accent: string };
type Gone = { id: string; name: string; role: string } & Look;

const SKIN = ["#ffdcc4", "#f7cdae", "#ffe3cf", "#eec39f"];

export default function HireModal({
  dept,
  looks,
  gone,
  onClose,
  onDone,
}: {
  dept: { id: string; name: string; icon: string };
  looks: Look[];
  gone: Gone[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("팀원");
  const [look, setLook] = useState(0);
  const [thoughts, setThoughts] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = () => {
    const n = name.trim();
    if (!n) return;
    const lines = thoughts
      .split("\n")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 3);
    hireStaff({
      name: n,
      role: role.trim() || "팀원",
      deptId: dept.id,
      ...looks[look],
      skin: SKIN[Math.floor(Math.random() * SKIN.length)],
      thoughts: lines.length ? lines : ["첫 출근이라 설레요!", "뭐부터 하면 될까요?"],
    });
    onDone(`${dept.name}에 ${n}님이 입사했어요 🎉`);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="win team-modal hire" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${dept.name} 직원 추가`}>
        <div className="win-bar">
          <span>🎉 new_employee.exe</span>
          <button className="window-close" onClick={onClose}>✕</button>
        </div>
        <form
          className="win-body hire-body"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="hire-top">
            <span className="hire-pic">
              <Pixel s={looks[look]} />
            </span>
            <div>
              <span className="tiny-label">{dept.icon} {dept.name}</span>
              <h2>{name.trim() || "새 직원"}</h2>
              <p>{role.trim() || "팀원"}</p>
            </div>
          </div>

          <label className="hire-field">
            <span>이름 *</span>
            <input autoFocus value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="예: 박지우" />
          </label>
          <label className="hire-field">
            <span>직책</span>
            <input value={role} maxLength={30} onChange={(e) => setRole(e.target.value)} placeholder="예: 트렌드 리서처" />
          </label>
          <div className="hire-field">
            <span>생김새</span>
            <div className="hire-looks" role="radiogroup" aria-label="생김새">
              {looks.map((l, i) => (
                <button type="button" key={i} role="radio" aria-checked={look === i} className={look === i ? "on" : ""} onClick={() => setLook(i)}>
                  <Pixel s={l} size={0.5} />
                </button>
              ))}
            </div>
          </div>
          <label className="hire-field">
            <span>혼잣말 (한 줄에 하나, 최대 3개 · 선택)</span>
            <textarea value={thoughts} onChange={(e) => setThoughts(e.target.value)} rows={3} placeholder={"출처부터 확인하자.\n오늘은 3개만 제대로."} />
          </label>
          <p className="hire-note">팀원으로 입사해요. 책상 3개가 차 있으면 방 안 보조석에 앉아요.</p>
          <div className="profile-actions">
            <button type="submit" className="btn btn-primary" disabled={!name.trim()}>🎉 입사시키기</button>
            <button type="button" className="text-button" onClick={onClose}>취소</button>
          </div>

          {gone.length > 0 && (
            <div className="hire-gone">
              <span className="tiny-label">내보낸 직원 다시 데려오기</span>
              {gone.map((g) => (
                <button
                  type="button"
                  key={g.id}
                  onClick={() => {
                    rehireStaff(g.id);
                    onDone(`${g.name}님이 다시 출근해요 👋`);
                  }}
                >
                  <span className="hire-mini"><Pixel s={g} size={0.45} /></span>
                  <span>{g.name}<small>{g.role}</small></span>
                  <em>복귀</em>
                </button>
              ))}
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
