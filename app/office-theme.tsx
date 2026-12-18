"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { inDemo, officeLocal } from "../demo-view";
import { appearanceSessionHeader, isAppearancePref, type Appearance, type AppearancePref } from "./appearance-options";

const APPEARANCE_ROUTE = "/api/teams/appearance";
const DEMO_THEME_KEY = "yc-office-theme-v1";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeSystem(callback: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change",callback);
  return () => media.removeEventListener("change",callback);
}

interface ThemeState {
  pref: AppearancePref;
  theme: Appearance;
  setPref: (preference: AppearancePref) => void;
  available: boolean;
  saving: boolean;
  error: string;
}

const ThemeContext = createContext<ThemeState | null>(null);

export function OfficeThemeProvider({ children }: {children:ReactNode}) {
  const pathname = usePathname();
  const workspace = !!pathname && pathname !== "/" && !["/login","/loading"].includes(pathname);
  const [pref,setPreference] = useState<AppearancePref>("system");
  const [available,setAvailable] = useState(false);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const changePending = useRef(false);
  const sessionTag = useRef<string | null>(null);
  const demoPreview = useRef<AppearancePref | null | undefined>(undefined);
  const systemDark = useSyncExternalStore(subscribeSystem,() => window.matchMedia(DARK_QUERY).matches,() => false);
  const theme: Appearance = pref === "system" ? (systemDark ? "dark" : "light") : pref;

  useEffect(() => {
    if (!workspace) {
      sessionTag.current = null;
      setPreference("system");
      setAvailable(false);
      setError("");
      return;
    }
    let abort: AbortController | undefined;
    async function refresh() {
      if (changePending.current) return;
      if (inDemo()) {
        if (demoPreview.current === undefined) {
          const requested = new URLSearchParams(window.location.search).get("preview-theme");
          demoPreview.current = requested === "light" || requested === "dark" ? requested : null;
        }
        if (demoPreview.current) {
          setPreference(demoPreview.current);
          setAvailable(true);
          return;
        }
        try {
          const stored = officeLocal.getItem(DEMO_THEME_KEY);
          if (isAppearancePref(stored)) setPreference(stored);
        } catch { /* Follow the system when browser storage is unavailable. */ }
        setAvailable(true);
        return;
      }
      abort?.abort();
      const request = new AbortController();
      abort = request;
      try {
        const response = await fetch(APPEARANCE_ROUTE,{cache:"no-store",signal:request.signal});
        if (request.signal.aborted || changePending.current) return;
        if (response.status === 401) {
          sessionTag.current = null;
          setAvailable(false);
          setPreference("system");
          return;
        }
        const {preference} = await response.json();
        const tag = response.headers.get(appearanceSessionHeader);
        if (request.signal.aborted || changePending.current) return;
        if (!response.ok || !isAppearancePref(preference) || !tag) throw Error("화면 모드를 불러오지 못했어요.");
        sessionTag.current = tag;
        setPreference(preference);
        setAvailable(true);
        setError("");
      } catch {
        if (!request.signal.aborted) setError("화면 모드를 불러오지 못했어요.");
      }
    }
    void refresh();
    window.addEventListener("focus",refresh);
    return () => {
      abort?.abort();
      window.removeEventListener("focus",refresh);
    };
  },[workspace]);

  useEffect(() => {
    if (!workspace) return;
    const root = document.documentElement;
    root.dataset.officeTheme = theme === "dark" ? "dark" : "light";
    root.style.colorScheme = theme === "dark" ? "dark" : "light";
    return () => {
      delete root.dataset.officeTheme;
      root.style.colorScheme = "";
    };
  },[theme,workspace]);

  async function setPref(preference: AppearancePref) {
    if (!available || changePending.current || preference === pref) return;
    setError("");
    if (inDemo()) {
      setPreference(preference);
      if (demoPreview.current) {
        demoPreview.current = preference;
        return;
      }
      try { officeLocal.setItem(DEMO_THEME_KEY,preference); } catch { /* Keep the choice in this page. */ }
      return;
    }
    const tag = sessionTag.current;
    if (!tag) return;
    changePending.current = true;
    setSaving(true);
    setPreference(preference);
    try {
      const response = await fetch(APPEARANCE_ROUTE,{
        method:"POST",
        headers:{"Content-Type":"application/json",[appearanceSessionHeader]:tag},
        body:JSON.stringify({preference}),
      });
      if (response.status === 401 || response.status === 409) {
        sessionTag.current = null;
        setAvailable(false);
        setPreference("system");
        setError("로그인 상태가 바뀌었어요. 화면을 다시 열어 주세요.");
        return;
      }
      if (!response.ok) throw Error("화면 모드를 저장하지 못했어요.");
    } catch {
      setPreference(pref);
      setError("화면 모드를 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      changePending.current = false;
      setSaving(false);
    }
  }

  return <ThemeContext.Provider value={{pref,theme,setPref,available:workspace && available,saving,error}}>{children}</ThemeContext.Provider>;
}

export function useOfficeTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw Error("OfficeThemeProvider is required.");
  return context;
}
