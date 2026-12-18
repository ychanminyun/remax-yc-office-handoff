"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./world-clock.css";

const cities = {
  "America/Vancouver": "밴쿠버",
  "America/Edmonton": "캘거리",
  "America/Toronto": "토론토",
  "Asia/Seoul": "서울",
  "America/Los_Angeles": "로스앤젤레스",
  "America/Chicago": "시카고",
  "America/New_York": "뉴욕",
  "America/Halifax": "핼리팩스",
  "Europe/London": "런던",
  "Europe/Paris": "파리",
  "Asia/Dubai": "두바이",
  "Asia/Singapore": "싱가포르",
  "Asia/Tokyo": "도쿄",
  "Australia/Sydney": "시드니",
} as const;

const modes = { h24: "24시간", h12: "12시간", simple: "원형 · 간단", detailed: "원형 · 상세" } as const;
type City = keyof typeof cities;
type Mode = keyof typeof modes;
type Preferences = { zones: City[]; mode: Mode };
const storageKey = "yc-world-clock";
const defaults: Preferences = { zones: ["America/Vancouver", "America/Edmonton", "America/Toronto", "Asia/Seoul"], mode: "h24" };
const cityOptions = Object.entries(cities) as [City, string][];

const readPreferences = (): Preferences => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (saved && Array.isArray(saved.zones) && Object.hasOwn(modes, saved.mode)) {
      const zones = [...new Set<City>(saved.zones.filter((zone: unknown) => typeof zone === "string" && Object.hasOwn(cities, zone)))];
      if (zones.length) return { zones, mode: saved.mode };
    }
  } catch { /* Browser storage is optional. */ }
  return defaults;
};

export function WorldClock() {
  const [preferences, setPreferences] = useState(defaults);
  const [now, setNow] = useState<Date>();
  const [newZone, setNewZone] = useState<City | "">("");
  const settings = useRef<HTMLDetailsElement>(null);
  const { zones, mode } = preferences;
  const available = cityOptions.filter(([id]) => !zones.includes(id));

  useEffect(() => {
    setPreferences(readPreferences());
    function refresh(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) setPreferences(readPreferences());
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = window.setInterval(tick, mode === "detailed" ? 1000 : 5000);
    return () => window.clearInterval(timer);
  }, [mode]);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !settings.current?.contains(event.target) && settings.current) settings.current.open = false;
    }
    window.addEventListener("pointerdown", closeOutside);
    return () => window.removeEventListener("pointerdown", closeOutside);
  }, []);

  function change(next: Preferences) {
    setPreferences(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* The current view still works. */ }
  }

  return <div className="world-clock">
    <ul className="world-clock-cities" aria-label="세계 시계">
      {zones.map(city => <Clock key={city} city={city} mode={mode} now={now}/>)}
    </ul>
    <details className="world-clock-settings" ref={settings} onKeyDown={event => {
      if (event.key === "Escape" && event.currentTarget.open) {
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }
    }}>
      <summary className="btn-s">세계 시계</summary>
      <div className="world-clock-menu stack">
        <label className="field"><span>시계 형식</span>
          <select value={mode} onChange={event => change({ zones, mode: event.target.value as Mode })}>
            {Object.entries(modes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <ul className="world-clock-edit">
          {zones.map(city => <li key={city}><span>{cities[city]}</span>
            <button className="btn-s" type="button" disabled={zones.length === 1} aria-label={cities[city] + " 삭제"}
              onClick={() => change({ mode, zones: zones.filter(zone => zone !== city) })}>삭제</button>
          </li>)}
        </ul>
        {available.length > 0 && <form className="world-clock-add" onSubmit={event => {
          event.preventDefault();
          if (!newZone || zones.includes(newZone)) return;
          change({ mode, zones: [...zones, newZone] });
          setNewZone("");
        }}>
          <label className="field"><span>도시 추가</span>
            <select value={newZone} onChange={event => setNewZone(event.target.value as City | "")}>
              <option value="">도시 선택</option>
              {available.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button className="btn-s primary" type="submit" disabled={!newZone}>추가</button>
        </form>}
      </div>
    </details>
  </div>;
}

function Clock({ city, mode, now }: { city: City; mode: Mode; now?: Date }) {
  const formatters = useClockFormatters(city);
  const analog = mode === "simple" || mode === "detailed";
  const clock = now ? (mode === "h24" ? formatters.h24 : formatters.h12).format(now) : "—";
  return <li className="world-clock-city">
    {analog && now && <ClockFace now={now} formatter={formatters.parts} detailed={mode === "detailed"}/>}
    <time dateTime={now?.toISOString()}>
      <span className="world-clock-label"><b>{cities[city]}</b>{now && <small>{formatters.day.format(now)}</small>}</span>
      <span className={mode === "simple" ? "world-clock-accessible-time" : "world-clock-time"}>{clock}</span>
    </time>
  </li>;
}

const cityFormatters = new Map<City, ReturnType<typeof makeFormatters>>();
function makeFormatters(timeZone: City) {
  return {
    h24: new Intl.DateTimeFormat("ko-KR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    h12: new Intl.DateTimeFormat("ko-KR", { timeZone, hour: "numeric", minute: "2-digit", hour12: true }),
    day: new Intl.DateTimeFormat("ko-KR", { timeZone, month: "numeric", day: "numeric", weekday: "short" }),
    parts: new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
  };
}

function useClockFormatters(city: City) {
  const saved = cityFormatters.get(city);
  if (saved) return saved;
  const formatters = makeFormatters(city);
  cityFormatters.set(city, formatters);
  return formatters;
}

const rotation = (degrees: number): CSSProperties => ({ transform: `rotate(${degrees}deg)` });
function ClockFace({ now, formatter, detailed }: { now: Date; formatter: Intl.DateTimeFormat; detailed: boolean }) {
  const parts = formatter.formatToParts(now);
  const [hour, minute, second] = ["hour", "minute", "second"].map(type => Number(parts.find(part => part.type === type)?.value));
  return <span className={`world-clock-face${detailed ? " detailed" : ""}`} aria-hidden="true">
    {detailed && <>{[12, 3, 6, 9].map(number => <i className={"clock-number clock-number-" + number} key={number}>{number}</i>)}</>}
    <span className="clock-hand hour" style={rotation((hour % 12 + minute / 60) * 30)}/>
    <span className="clock-hand minute" style={rotation((minute + second / 60) * 6)}/>
    {detailed && <span className="clock-hand second" style={rotation(second * 6)}/>}
  </span>;
}
