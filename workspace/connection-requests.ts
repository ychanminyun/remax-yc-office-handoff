export const connectionServices = { notion: "Notion", gmail: "Gmail", drive: "Google Drive", dropbox: "Dropbox" };
export type ConnectionService = keyof typeof connectionServices;
export type RequestStatus = "pending" | "approved" | "rejected";
export type ConnectionRequest = {
  team: string;
  teamName: string;
  service: ConnectionService;
  status: RequestStatus;
  requestedAt: number;
};
export const requestStatusLabel: Record<RequestStatus, string> = {
  pending: "관리자 검토 대기",
  approved: "승인됨 · 연결 설정 필요",
  rejected: "반려됨",
};

export function isConnectionService(service: unknown): service is ConnectionService {
  return typeof service === "string" && Object.hasOwn(connectionServices, service);
}
