"use client";

import { useEffect, useState } from "react";

export type AuthMe = {
  enabled: boolean;
  sitesSignIn?: boolean;
  demo?: "admin" | "yt" | "kr" | null;
  user: { email?: string; teamId?:string; name: string; role: "admin" | "yt" | "kr"; roleLabel: string } | null;
  home: string;
};

/** 서버(/api/auth/me)에 지금 로그인 상태를 물어봐요. 값을 받기 전에는 null. */
export function useAuthMe(enabled = true, endpoint = "/api/auth/me"): AuthMe | null {
  const [me, setMe] = useState<AuthMe | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(endpoint, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { enabled: false, user: null, home: "/hq" }))
      .then((data: AuthMe) => alive && setMe(data))
      .catch(() => alive && setMe({ enabled: false, user: null, home: "/hq" }));
    return () => {
      alive = false;
    };
  }, [enabled, endpoint]);
  return me;
}

/** 다른 사이트로 튀지 않도록, 우리 사이트 안 주소만 받아요. */
export function safeInternalPath(v: string | null | undefined, fallback = "/"): string {
  if (!v || !v.startsWith("/") || v.startsWith("//") || /[\\\u0000-\u001f]/.test(v) || v.startsWith("/api/")) return fallback;
  return v;
}
