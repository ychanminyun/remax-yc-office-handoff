"use client";

import { useCallback, useEffect, useState } from "react";
import { teamApi } from "./team-directory";
import type { ConnectionRequest, ConnectionService } from "./connection-requests";

type RequestChange =
  | { action: "request"; team: string; service: ConnectionService }
  | { action: "review"; team: string; service: ConnectionService; status: "approved" | "rejected" };

export function useConnectionRequests() {
  const [requests, setRequests] = useState<ConnectionRequest[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setRequests(await teamApi<ConnectionRequest[]>("connection-requests"));
  }, []);
  useEffect(() => {
    const load = () => {
      if (!document.hidden) void refresh().then(() => setError("")).catch(() => {});
    };
    void refresh().catch(() => setError("연결 요청을 불러오지 못했어요."));
    const timer = window.setInterval(load, 5000);
    window.addEventListener("focus", load);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [refresh]);

  async function change(input: RequestChange) {
    setPending(true);
    setError("");
    try {
      await teamApi("connection-requests", input);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "연결 요청을 처리하지 못했어요.");
    } finally {
      setPending(false);
    }
  }

  return { requests, pending, error, change };
}
