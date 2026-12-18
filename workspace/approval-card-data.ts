export type St = "pending" | "revising" | "toPublish" | "approved" | "archived" | "canceled" | "trash";
export type ApprovalCardScope = "hq" | "yt" | "kr";

export type ApprovalItem = {
  id: string;
  room: string;
  tag: string;
  title: string;
  sub: string;
  who: string;
  body: string;
  rec: string;
  opts: { k: string; t: string; pick?: boolean }[];
  pros: string;
  cons: string;
  fixed: string[];
  warn?: string;
  memo?: string;
  status: St;
  humanDecision?: string;
  teamCompleted?: boolean;
};

const TEAM_APPROVALS: Record<"yt" | "kr", ApprovalItem[]> = {
  yt: [
    { id: "y1", room: "shorts", tag: "SHORTS", title: "급습 인터뷰 쇼츠 #12 — 제목 · 태그 · 섬네일", sub: "업로드 전 마지막 확인 · 예약 게시 금 11:00", who: "쇼츠 리드 · 쇼츠 편집실 · 11:05", body: "편집 · 자막 확인 완료. 섬네일은 이경은 사무실 v2 두 안 중 하나를 골라요.", rec: "승인 추천 — 섬네일 A안, 제목 그대로", opts: [{ k: "A", t: "섬네일 v2-A · 인물 클로즈업", pick: true }, { k: "B", t: "섬네일 v2-B · 매물 외관" }], pros: "첫 3초 클릭률 높음", cons: "매물 정보가 덜 보임", fixed: ["자막 오타 2곳 수정", "태그 12개 → 8개"], warn: "사실 확인표가 없어요. 팀장이 추가하기 전에는 올리지 마세요.", memo: "KR 캔버스에서 받은 v2 · 화요일 피드백 반영", humanDecision: "외부 게시 전 최종본을 확인해 주세요.", status: "pending" },
    { id: "y2", room: "broll", tag: "B-ROLL", title: "분양 프로젝트 B-roll 목록 v2 — Drive 저장", sub: "18컷 중 11컷 선정 · 저장 위치 권한 필요", who: "스카우트 · B-roll 자료실 · 13:40", body: "목록은 완성. Drive '편집 초안' 쓰기 권한이 꺼져 있어 저장 전 단계에서 멈췄어요.", rec: "승인 추천 — 목록 v2 그대로, 저장 권한만 켜기", opts: [{ k: "A", t: "목록 v2 · 야경 컷 포함 11컷", pick: true }], pros: "브리프 장면 모두 포함", cons: "야경 컷 2개 화질 낮음", fixed: ["중복 컷 3개 제외", "파일명 규칙 맞춤"], warn: "저장 권한이 없어요. 관리자가 권한에서 켜야 저장돼요.", memo: "롱폼 에디터 요청: 인터뷰 컷 3번 빼기 (반영)", humanDecision: "Drive 편집 초안 폴더에 쓰기 권한이 필요한지 결정해 주세요.", status: "pending" },
    { id: "y3", room: "upload", tag: "UPLOAD", title: "주간 쇼츠 5편 예약표", sub: "월 – 금 11:00 · Notion '쇼츠 업무' 반영", who: "업로드 담당 · 업로드 · 10:30", body: "승인된 편만 예약해요. #12는 승인 후 자동으로 금요일 자리에 들어가요.", rec: "승인 추천 — 표 그대로", opts: [{ k: "A", t: "월 – 금 11:00 고정", pick: true }, { k: "B", t: "화 · 목 · 토 18:00" }], pros: "출근 시간 조회 많음", cons: "주말 공백", fixed: ["공휴일(12/25) 제외"], status: "pending" },
    { id: "y4", room: "shorts", tag: "SHORTS", title: "쇼츠 #11 자막 수정본", sub: "관리자 수정 요청 반영 중", who: "편집 · 쇼츠 편집실", body: "자막 위치를 화면 아래 1/3로 내리는 중.", rec: "수정 끝나면 다시 올려요", opts: [], pros: "", cons: "", fixed: [], status: "revising" },
    { id: "y5", room: "upload", tag: "UPLOAD", title: "쇼츠 #10 — 금 11:00 게시 예정", sub: "승인됨 · 예약 완료", who: "업로드 담당", body: "예약 게시 대기 중.", rec: "게시 시간이 되면 자동으로 나가요", opts: [], pros: "", cons: "", fixed: [], status: "toPublish" },
    { id: "y6", room: "subs", tag: "THUMB", title: "쇼츠 #9 섬네일 문구", sub: "11월 27일 승인", who: "섬네일 문구", body: "게시 완료.", rec: "", opts: [], pros: "", cons: "", fixed: [], status: "approved" },
  ],
  kr: [
    { id: "k1", room: "thumb", tag: "THUMB", title: "쇼츠 #12 섬네일 v2 — 두 안", sub: "YT 요청 · 캔버스 연동", who: "그래픽 디자이너 · 섬네일 스튜디오 · 12:30", body: "인물 클로즈업 / 매물 외관 두 안. YT 팀이 고른 안을 최종 파일로 내보내요.", rec: "추천 — A안 (인물 클로즈업)", opts: [{ k: "A", t: "v2-A · 인물 클로즈업", pick: true }, { k: "B", t: "v2-B · 매물 외관" }], pros: "얼굴이 크게 보여 눈에 띔", cons: "매물 사진이 작음", fixed: ["로고 위치 가이드에 맞춤", "글자 대비 올림"], memo: "YT 쇼츠 팀장: A안 선호", status: "pending" },
    { id: "k2", room: "print", tag: "PRINT", title: "87 Peter 오픈하우스 전단", sub: "인쇄소 전달 전 · A4 양면", who: "전단 디자이너 · 인쇄 · 매물 전단 · 11:40", body: "매물 사진 6장 · 지도 · QR. 인쇄소 연결 전이라 PDF만 준비됐어요.", rec: "승인 추천 — 앞면 그대로, 뒷면 지도 크게", opts: [{ k: "A", t: "앞면 사진 1장 크게", pick: true }, { k: "B", t: "앞면 사진 4장 격자" }], pros: "첫눈에 매물 보임", cons: "내부 사진 적음", fixed: ["전화번호 확인", "QR 링크 확인"], warn: "가격 · 면적은 사실 확인표가 없어요. 팀장이 추가하기 전에는 올리지 마세요.", humanDecision: "외부 인쇄소에 전달할 최종 파일을 확인해 주세요.", status: "pending" },
    { id: "k3", room: "card", tag: "CAROUSEL", title: "임대 가이드 캐러셀 7장", sub: "문구 5/7 · 그림 구성안", who: "캐러셀 리드 · 카드뉴스 · 14:00", body: "구성안만 먼저 확인받아요.", rec: "승인 추천 — 7장 구성", opts: [{ k: "A", t: "7장 · 질문으로 시작", pick: true }], pros: "저장하기 많이 나올 구성", cons: "글자 많음", fixed: [], status: "pending" },
    { id: "k4", room: "card", tag: "CAROUSEL", title: "매수 체크리스트 캐러셀", sub: "게시 대기", who: "캐러셀 리드", body: "승인됨 · 화요일 게시.", rec: "", opts: [], pros: "", cons: "", fixed: [], status: "toPublish" },
  ],
};

// 관리자 사무실: 두 팀 결재를 한곳에서 (방은 이지현 사무실 · 이경은 사무실 방으로)
export const APPROVAL_DATA: Record<ApprovalCardScope, ApprovalItem[]> = {
  ...TEAM_APPROVALS,
  hq: [
    ...TEAM_APPROVALS.yt.map((i) => ({ ...i, id: `h${i.id}`, room: "yt" })),
    ...TEAM_APPROVALS.kr.map((i) => ({ ...i, id: `h${i.id}`, room: "kr" })),
  ],
};

export const approvalCardIds = [...TEAM_APPROVALS.yt, ...TEAM_APPROVALS.kr].map(item => item.id);

export function canonicalApprovalCardId(id: string) {
  return id.startsWith("h") ? id.slice(1) : id;
}

export function teamForPendingApprovalCard(id: unknown): "yt" | "kr" | undefined {
  return (["yt", "kr"] as const).find(team => TEAM_APPROVALS[team].some(item => id === item.id && item.status === "pending"));
}
