export const permissionKeys = ["web", "files", "dialogue", "requests"] as const;
export type PermissionKey = typeof permissionKeys[number];
export type Policy = Record<PermissionKey, boolean> & { approval: boolean };
export type SavedPolicy = { version: number; policy: Policy };

export const standardPolicy: Policy = {
  web: true, files: false, dialogue: true, requests: true, approval: false,
};
export const personalDefault: Policy = { ...standardPolicy, files: true };
export const presets = {
  draft: { ...standardPolicy, web: false, files: false, dialogue: false, requests: false },
  approval: { ...standardPolicy, approval: true },
  standard: standardPolicy,
} satisfies Record<string, Policy>;

export function validPolicy(value: unknown): value is Policy {
  if (!value || typeof value !== "object") return false;
  const fields = value as Record<string, unknown>;
  return Object.keys(fields).length === 5 &&
    [...permissionKeys, "approval"].every(key => typeof fields[key] === "boolean");
}

export function effectivePolicy(team: Policy, personal: Policy): Policy {
  return {
    web: team.web && personal.web,
    files: team.files && personal.files,
    dialogue: team.dialogue && personal.dialogue,
    requests: team.requests && personal.requests,
    approval: team.approval || personal.approval,
  };
}
