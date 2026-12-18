"use client";
import { Canvas } from "../../../workspace/canvas";
import { useTeam } from "../../../workspace/team";
import { useAuthMe } from "../../login/auth-client";

export default function CoworkPage() {
  const { team } = useTeam();
  const me = useAuthMe();
  if (!me || (team !== "kr" && team !== "yt")) return null;
  return (
    <Canvas
      team={team}
      admin={me.user?.role === "admin" || me.demo === "admin"}
    />
  );
}
