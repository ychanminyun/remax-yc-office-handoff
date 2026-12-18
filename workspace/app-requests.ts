const services = [
  ["Gmail", /gmail|지메일|구글\s*(?:이?메일|e-?mail)|google\s*mail/i, "gmail"],
  ["Google Drive", /(?:구글\s*)?드라이브|(?:google\s*)?\bdrive(?![a-z])/i, "google-drive"],
  ["Notion", /노션|\bnotion(?![a-z])/i, "notion"],
  ["Google Calendar", /구글\s*(?:캘린더|달력)|google\s*calendar/i, "google-calendar"],
  ["Google Contacts", /구글\s*연락처|google\s*contacts/i, "google-contacts"],
  ["Slack", /슬랙|\bslack(?![a-z])/i, "slack"],
  ["Figma", /피그마|\bfigma(?![a-z])/i, "figma"],
  ["Dropbox", /드롭박스|드랍박스|\bdropbox(?![a-z])/i, "dropbox"],
  ["Canva", /캔바|\bcanva(?![a-z])/i, "canva"],
  ["GitHub", /깃허브|\bgithub(?![a-z])/i, "github"],
  ["Airtable", /에어테이블|\bairtable(?![a-z])/i, "airtable"],
  ["Linear", /리니어|\blinear(?![a-z])/i, "linear"],
] as const;
export type Service = typeof services[number][0];
export function pluginLink(name:Service){
  return "https://chatgpt.com/plugins/"+services.find(([n])=>n===name)![2];
}
export function requestedApps(text:string, instruction=false):Service[] {
  const found = new Set<Service>();
  for (const part of text.split(/[.!?。！？;\n]+/)) {
    if (/연결\s*(?:해제|취소|완료|됨|하지\s*마)|권한\s*(?:철회|거부|요청\s*취소|불필요)|(?:연결|권한).{0,8}필요\s*없|disconnect|already connected/i.test(part)) continue;
    const permission = /(?:권한|접근|연결|인증|플러그인|커넥터|로그인|스킬).{0,28}(?:요청|필요|부탁|부여|승인|해\s*주세요|허용|풀어|없|설치|해\s*주|해\s*줘|하세요|해\s*야|안\s*되|않아|주세요|확인)|(?:요청|필요).{0,16}(?:권한|연결)|미연결|(?:request|need|require|please).{0,40}(?:access|permission|connect|authorize)|(?:access|permission|connection).{0,18}(?:needed|required|requested|denied)/i.test(part);
    if (!permission && /초안|예시|방법|가이드|사용법|draft|example|how to/i.test(part)) continue;
    if (!permission && !(instruction && /권한|연결|플러그인|커넥터|로그인|접근|읽|저장|찾아|검색|조회|가져|열어|수정|편집|업로드|보내|발송|작성해|추가해|확인해|\b(?:connect|access|read|save|search|open|send)\b/i.test(part))) continue;
    for (const [name,pattern] of services) if (pattern.test(part)) found.add(name);
  }
  return [...found];
}
