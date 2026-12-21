# 관리자용 YC Office 이전 프롬프트

아래 코드 블록 전체를 관리자 본인의 ChatGPT Codex 또는 Claude Code에 붙여 넣으세요. 기존 사이트에서 받은 설정 백업 파일이 있으면, 에이전트가 열 수 있는 로컬 폴더에 따로 두세요.

```text
너는 YC Office를 내 계정으로 이전하는 개발·운영 에이전트다. 내가 관리할 새 사이트를 만들고, 검증된 뒤 내가 직접 운영할 수 있게 넘겨줘. 다운로드부터 실제 배포와 확인까지 진행하고, 내 로그인이 필요할 때는 공식 연결 화면을 열어줘.

원본 GitHub 저장소
https://github.com/ychanminyun/remax-yc-office-handoff

1. 저장소에서 소스를 받는다.
   이 URL을 먼저 열어 저장소가 다운로드 가능한 상태인지 확인해. Git이 있으면 기본 브랜치를 새 폴더에 클론하고, 없으면 GitHub의 Code → Download ZIP으로 받은 뒤 풀어. 저장소에 접근할 수 없으면 내가 제공한 YC Office Handoff ZIP을 사용하고, 둘 다 없다면 이 단계에서 필요한 파일을 말해줘. 이 컴퓨터가 Mac인지 Windows인지 확인하고 받은 커밋과 파일 위치를 기록해.
   
   다운로드가 끝나면 README.md, AGENTS.md, CLAUDE.md, docs/deployment.md와 docs/bridge.md를 읽어. public/wireframes/에서 화면 설계를, public/office-art/와 design/에서 실제 화면에 쓰는 이미지와 제작 자료를 확인해. 내가 열어 준 프로젝트 폴더 안에서 작업하고, 원본 사이트와 원본 GitHub에는 변경을 푸시하지 마.

2. 이 컴퓨터에서 사이트를 먼저 실행한다.
   Node.js 22.13 이상을 공식 배포처에서 확인해. 터미널을 프로젝트 루트에서 열고 다음 명령을 실행해.
   npm ci
   npx tsc --noEmit
   node --test tests/attendance.test.mjs tests/direct-office.test.mjs tests/floor-placement.test.mjs tests/navigation.test.mjs tests/office-agent-runs.test.mjs tests/office-password-gate.test.mjs
   npm run build
   npm run dev -- --host 127.0.0.1 --port 8090
   
   Windows PowerShell에서 npm.ps1 실행 제한이 있으면 해당 명령에 npm.cmd와 npx.cmd를 사용해. 8090 포트가 이미 사용 중이면 기존 프로세스를 임의로 종료하지 말고 확인해. http://127.0.0.1:8090/login 에서 로컬 관리자 계정을 만든 다음 관리자·두 팀 화면, 직원 프로필과 저장, 사무실 셀 편집, 일정·결재와 이미지 표시를 확인해.

3. 내 계정으로 새 식별자와 주소를 만들어 서버형 사이트를 배포한다.
   내 ChatGPT 환경에 Sites 스킬과 서버형 Site 배포 기능이 있으면 새 ChatGPT Site를 등록해. 기존 프로젝트 ID 대신 새 ID를 쓰고 DB와 BUCKET 바인딩을 유지해. Claude Code이거나 내 환경에 Sites 배포 기능이 없으면 docs/deployment.md의 Cloudflare Worker + D1 + R2 절차를 사용해. 정적 파일 호스팅만으로는 동작하지 않아. 운영 URL은 내 계정에 만들고, 비밀 설정은 호스팅의 Secret 기능에 넣어. 계정 인증과 결제 또는 신규 권한 승인이 필요한 순간에는 공식 화면을 열고 내 조작을 기다려. 설정이 완료되면 작업을 이어가.
   
   새 사이트에서 관리자 초기 등록을 진행해. 새 관리자인 나에게 배포와 소스 수정 권한, 그리고 사이트 전체에 대한 관리자 페이지·수정 권한을 설정해. 이지현과 이경은의 로그인은 각각 YT와 KR에만 발급하고, GitHub·호스팅 관리자 권한은 부여하지 마. 두 계정이 본인 사무실의 셀 배치와 직원 설정은 저장할 수 있고, 상대 사무실 및 관리자 페이지는 직접 주소나 저장 요청으로도 수정할 수 없는지 각각 확인해. 운영 URL에서 관리자 로그인과 새로고침, DB 저장·로드, Worker의 정기 동기화 설정과 정적 자산 경로를 확인해.

4. 이전 사무실과 Notion 연결을 복원한다.
   원본 사이트 관리자에게 직접 받은 비공개 설정 JSON(yc-office-settings/v2)이 필요해. 예전 0건 파일은 다시 받아. 이전 전 각 팀이 원래 사용한 기기와 브라우저로 기존 주소에 로그인해 동기화한 뒤 최종 백업을 받도록 해. office_profile_recovery에 따로 보관된 설정은 자동으로 덮어쓰거나 복직시키지 말고 관리자에게 차이를 알려줘. 복원 전 대상 DB를 백업해. 새 사이트에서만 OFFICE_SETTINGS_IMPORT=1을 켜고 내 관리자 계정으로 /handoff/ 에서 파일을 복원해. 각 사무실의 셀·방 배치, 부서·책상과 직원, 직원별 AI·기억·매뉴얼·권한 설정을 비교하고 복원 스위치를 꺼. 새로 내보낸 tables 전체를 원본과 비교하고 직원별 스킬·플러그인·부서 규칙과 기억까지 대조해. generated로 표시된 기본값과 실제 입력값을 구분해 보고하고 누락이 있으면 전환하지 마. 백업 파일, 계정 정보, 키는 GitHub에 올리지 마. 팀 사용자 로그인과 개인 기기의 AI 계정은 새로 등록해.
   
   YouTube 콘텐츠 일정은 원래 Notion 데이터베이스를 읽는 새 연결로 이어가. 나에게 관리자 공유를 받은 원본 Notion DB와 페이지 링크를 확인하고 NOTION_UPLOAD_DATABASE 및 NOTION_UPLOAD_SCHEDULE_URL을 새 배포에 설정해. 새 OAuth 연결 또는 해당 캘린더에 승인된 읽기 토큰을 설정한 뒤 동기화를 실행해. 관리자와 두 팀의 일정 화면에서 같은 일자·제목이 보이고 원본 링크가 올바르게 열리는지 확인해.

5. Mac과 Windows의 Bridge를 배포하고 실제 앱으로 확인한다.
   내가 Windows만 사용해도 docs/bridge.md의 GitHub Actions 방식으로 양쪽을 빌드하고 게시해. 내 소유의 공개 배포 전용 저장소에 검토된 bridge/ 및 .github/workflows/bridge.yml만 원래 구조로 올려. 원본 저장소를 수정하거나 handoff.yml 및 비공개 설정을 복사하지 마. 공개 대상과 계정, Actions 사용 가능 여부를 확인해. 회사 정책상 공개가 불가능하면 중단하고 알려줘.
   새 사이트 서버에 BRIDGE_PUBLIC_REPO를 설정하고 배포해. 관리자 저장소에 BRIDGE_SITE_ORIGIN을 새 사이트의 정확한 HTTPS 주소로 설정해. 최초에만 node bridge/set-key.mjs OWNER/REPO로 BRIDGE_KEY를 비공개 등록해. 기존 키를 재생성하지 마. 키 백업 위치를 설명하고 키 내용은 출력하지 마.
   YC Office Bridge 워크플로를 먼저 게시 없이 검사하고 통과하면 main에서 publish=true로 실행해. GitHub macOS 실행기가 PKG와 Windows x64·ARM64 공용 EXE를 만들고 bridge-dist에 배포하는지 확인해. 새 사이트의 /downloads/bridge/manifest.json 주소와 버전, 두 설치 파일의 실제 다운로드와 크기, SHA256SUMS.txt, stable.json 서명, 연결 화면을 검증해. 성공한 뒤 BRIDGE_AUTO_PUBLISH=true를 설정하고 향후 bridge/bump.mjs로 버전을 올리는 방법을 기록해. 운영체제 게시자 서명과 업데이트 서명은 구분해. 기존 사이트용 설치본은 새 사이트에서 다시 설치하도록 안내해.

   각 테스트 기기에서 localhost:37881 Bridge 상태와 서비스 버전을 확인해. 로그인은 각 사용자의 실제 Codex와 Claude Code 계정으로 하고, 두 AI가 서로 다른 직원 프로필의 설정대로 실행되는지 무해한 테스트 업무를 각각 보내 확인해. 두 직원에 서로 다른 매뉴얼·기억 한 줄과 권한을 넣어, 결과가 그 직원 설정을 반영하는지 확인해. 연결한 스킬·플러그인은 해당 기기에서 실제 사용 가능한지와 해당 직원에게 허용된 도구인지 각각 확인해. Mac이나 Windows에 접근할 수 없으면 그 기기의 테스트는 남은 항목으로 표시해.

6. 나에게 운영 인수인계를 남긴다.
   새 사이트 URL, 내가 소유한 저장소와 호스팅 프로젝트, 배포 버전, Mac/Windows Bridge 버전과 설치 파일 링크, 두 AI의 실제 실행 결과, Notion 마지막 동기화 여부를 알려줘. 어떤 설정이 복원됐는지와 직접 검증을 완료하지 못한 항목을 구분해. 내 관리자 계정으로 다음 업데이트를 할 수 있는 간단한 절차를 README에 남겨. 기존 운영 사이트의 중지, 도메인 변경, 팀 공지와 외부 발송은 내 별도 지시를 받아.
```
