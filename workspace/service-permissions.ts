import { connectionServices } from "./connection-requests";

export const SERVICES = {
  claude: "Claude 연결 앱",
  chatgpt: "ChatGPT (Codex) 연결 앱",
  ...connectionServices,
};
export type ServiceKey = keyof typeof SERVICES;
export type Permission = "none" | "read" | "write";
export type ServicePermissions = Partial<Record<ServiceKey, Permission>>;

export function servicePermission(permissions: ServicePermissions, key: ServiceKey): Permission {
  const level = permissions[key];
  if (level === "read" || level === "write" || level === "none") return level;
  return key === "claude" || key === "chatgpt" ? "write" : "none";
}

export const bridgeApps = new Set([
  ...Object.values(connectionServices),
  "Google Calendar", "Google Contacts", "Slack", "Figma", "Canva", "GitHub", "Airtable", "Linear",
]);

export function effectiveAppPermission(permissions: ServicePermissions, app: string, access: Permission): Permission {
  const key = (Object.keys(connectionServices) as (keyof typeof connectionServices)[])
    .find(service => connectionServices[service] === app);
  const connector = key ? servicePermission(permissions, key) : "write";
  const provider = servicePermission(permissions, "chatgpt");
  if (connector === "none" || provider === "none" || access === "none") return "none";
  return connector === "read" || provider === "read" || access === "read" ? "read" : "write";
}
