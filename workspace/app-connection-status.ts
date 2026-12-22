const states = ["ready", "missing", "restricted", "unknown"] as const;
export type AppConnectionState = typeof states[number];

export async function checkAppStatus(name:string):Promise<AppConnectionState> {
  try {
    const response = await fetch("http://127.0.0.1:37881/app-status?name="+encodeURIComponent(name), {
      cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(17000)
    });
    const state = response.ok ? (await response.json()).state : null;
    if (states.includes(state)) return state;
  } catch { /* The local Bridge is unavailable. */ }
  return "unknown";
}
