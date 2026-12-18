export const demoRoles = ["admin", "yt", "kr"] as const;
export type DemoRole = typeof demoRoles[number];
export const demoCookie = "yc_demo_view";

export function demoRole(value: string | null | undefined): DemoRole | null {
  const match = (value ?? "").match(/(?:^|;\s*)yc_demo_view=(admin|yt|kr)(?=;|$)/);
  return match ? match[1] as DemoRole : null;
}

let pageDemo: DemoRole | null | undefined;
export function inDemo() {
  if (typeof document === "undefined") return false;
  if (pageDemo === undefined) pageDemo = demoRole(document.cookie);
  return Boolean(pageDemo);
}

export function officeStorageKey(key: string) {
  return inDemo() ? "yc-demo:" + key : key;
}

export const officeLocal = {
  getItem: (key: string) => localStorage.getItem(officeStorageKey(key)),
  setItem: (key: string, value: string) => localStorage.setItem(officeStorageKey(key), value),
  removeItem: (key: string) => localStorage.removeItem(officeStorageKey(key)),
};

export const officeSession = {
  getItem: (key: string) => sessionStorage.getItem(officeStorageKey(key)),
  setItem: (key: string, value: string) => sessionStorage.setItem(officeStorageKey(key), value),
};
