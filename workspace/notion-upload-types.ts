export function canReadUploadCalendar(office: string) {
  return office==="hq" || office==="yt" || office==="kr";
}


export type NotionUpload = {
  id: string;
  title: string;
  startsAt: number;
  endsAt?: number;
  allDay: boolean;
  category: string[];
  status: string[];
  sort: string[];
  links: string[];
  url: string;
};

export type NotionUploadCalendar = {
  connected: boolean;
  scheduleUrl?: string;
  oauthAvailable?: boolean;
  oauthConfigured?: boolean;
  lastSync: number | null;
  issue: string;
  entries: NotionUpload[];
};
