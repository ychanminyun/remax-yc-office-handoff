export const accessOptions = {
 web:["공개 웹 · 유튜브 검색","허용","공개 자료 조사 시 검색어가 외부로 전달됩니다. 로그인된 탭에는 접근하지 않습니다."],
 browser:["Chrome 브라우저 조작","허용","페이지 열기와 탐색"],
 studio:["YouTube Studio 조회","허용","비공개 채널 통계 읽기"],
 drive:["Google Drive 읽기","허용","지정 폴더 자료 조회"],
 files:["로컬 파일 읽기","허용","지정 폴더 자료 조회"],
 apps:["연결 앱 · 플러그인","허용","등록된 도구 사용"],
 documents:["회사 문서 작성","허용","지정 위치에 초안 저장"],
 publish:["영상 업로드 · 예약 게시","매번 승인","게시 전 검토"],
 delete:["영상 삭제","매번 승인","삭제 전 검토"],
 send:["이메일 · 외부 메시지","매번 승인","발송 전 검토"],
 payment:["결제 · 유료 서비스","매번 승인","비용 발생 전 검토"]
} as const;
export type AccessKey=keyof typeof accessOptions|"denyWeb";
export type Access={version:number; grants:AccessKey[]};
export function validGrants(value:unknown):value is AccessKey[]{
 return Array.isArray(value)&&value.length<=Object.keys(accessOptions).length&&new Set(value).size===value.length&&!(value.includes("web")&&value.includes("denyWeb"))&&value.every(k=>typeof k==="string"&&(k==="denyWeb"||Object.hasOwn(accessOptions,k)));
}
export function needsSearch(task:string){
 return /웹\s*(검색|조사)|검색해|구글링|찾아봐|찾아줘|인터넷에서|https?:\/\/|search (the )?web|youtube\.com|youtu\.be|(?:유[튜투]브|youtube|채널|웹사이트|인터넷|온라인|공식 사이트|홈페이지).{0,120}(?:가서|접속|방문|검색|확인|올라|조사|찾|리스트|목록|수집|분석|조회)|(?:최신|실시간|현재).{0,50}(?:시세|기사|뉴스|통계|자료|가격|동향)/i.test(task.replace(/\s+/g," "));
}

export function offlineTool(task:string){
 if(/유튜브\s*스튜디오|youtube studio|비공개\s*(조회|통계)/i.test(task))return "YouTube Studio";
 if(/(구글\s*드라이브|google drive|로컬 파일|내 컴퓨터).{0,60}(읽|가져|열어|수정|저장|검색|찾아)/i.test(task))return "파일 접근";
 if(/(게시|업로드|삭제|발송|결제|송금|전송)(해|하라|해줘|해주세요|해 주세요|시켜)|(?:이메일|메일|문자).{0,35}보내|크롬.{0,25}(열어|조작)/i.test(task))return "외부 작업";
 return "";
}
