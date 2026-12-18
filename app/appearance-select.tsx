"use client";

import { appearanceOptions, type AppearancePref } from "./appearance-options";
import { useOfficeTheme } from "./office-theme";

export function AppearanceSelect({className = "theme-quick"}: {className?:string}) {
  const {pref,setPref,available,saving,error} = useOfficeTheme();
  return <>
    {available && <select className={className} value={pref} disabled={saving} aria-label="화면 모드" onChange={e => setPref(e.target.value as AppearancePref)}>
      {appearanceOptions.map(option => <option key={option.k} value={option.k}>{option.l}</option>)}
    </select>}
    {error && <span role="status" className="muted">{error}</span>}
  </>;
}
