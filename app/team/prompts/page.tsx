"use client";

import { PromptLibrary } from "../../../workspace/prompt-library";
import { useTeam } from "../../../workspace/team";

export default function TeamPromptsPage() {
  const { team } = useTeam();
  return <PromptLibrary team={team} editor={team === "kr" ? "KR" : "YT"} />;
}
