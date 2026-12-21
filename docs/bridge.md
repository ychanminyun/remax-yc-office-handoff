# Windows 또는 Mac에서 두 Bridge 설치 파일 배포하기

GitHub Actions의 macOS 실행기가 Mac PKG와 Windows 11 x64·ARM64 공용 EXE를 만들고 서명된 업데이트 피드와 함께 게시합니다. 관리자는 Windows 한 대에서 설정과 배포를 할 수 있습니다. 실제 Mac 설치 검증은 Mac 사용자의 기기에서 별도로 진행합니다.

## 최초 연결

1. GitHub에서 관리자 소유의 **빈 공개 저장소**를 만들고 main 브랜치를 사용합니다. 회사 소스가 비공개라면 공개 배포 전용 저장소를 따로 만들어 검토한 `bridge/`와 `.github/workflows/bridge.yml`만 동일 경로로 올리세요. 원본의 handoff.yml은 복사하지 마세요. 설치 파일과 업데이트 파일에는 새 사이트 주소가 공개됩니다. 관리자 백업, 직원 데이터, 비밀 설정은 넣지 마세요. 공개할 수 없는 경우 이 방식을 사용하지 마세요.
2. GitHub CLI와 Git, Node.js 22.13 이상을 설치하고 `gh auth login` 및 `gh auth setup-git`으로 관리자 계정을 연결합니다. 저장소에 Actions를 허용하고 main과 bridge-dist에 쓰기 가능한 계정을 제한합니다. 자동화가 bridge-dist 브랜치에 쓸 수 있어야 합니다. Actions의 macOS 사용 조건과 조직 정책도 확인합니다.
3. 새 사이트 주소를 먼저 확보합니다. 사이트 **서버 환경 변수**에 `BRIDGE_PUBLIC_REPO=OWNER/REPO`를 지정하고 이 버전의 사이트를 한 번 배포합니다. 경로는 공개 배포 저장소의 실제 이름으로 바꾸세요. Worker가 /downloads/bridge/ 요청을 해당 저장소의 bridge-dist 브랜치로 전달합니다. 기존 사이트에는 설정하지 않습니다.
4. 검토한 파일을 관리자 저장소 main에 올립니다. Windows에서 숨겨진 .github 폴더가 누락되지 않았는지 확인합니다. ZIP에서 시작한 경우 별도의 깨끗한 폴더에서 다음 예시대로 실행합니다. PowerShell과 macOS에서 같은 명령을 씁니다. OWNER/REPO와 URL을 실제 값으로 변경하세요.

```sh
git init -b main
git remote add origin https://github.com/OWNER/REPO.git
git add -- bridge .github/workflows/bridge.yml
git diff --cached --stat
git commit -m "Configure Bridge builds"
git push -u origin main
gh variable set BRIDGE_SITE_ORIGIN -R OWNER/REPO --body https://office.example.org
node bridge/set-key.mjs OWNER/REPO
```

5. 최초 1회만 키 등록 도구를 실행합니다. 홈 폴더 아래 `.yc-office-release/OWNER/REPO/bridge-ed25519.pem`을 안전한 비공개 장소에 백업합니다. GitHub Actions Secret BRIDGE_KEY에 표준 입력으로 등록됩니다. 기존 Secret이 있으면 도구는 중단됩니다. 키가 바뀌면 기존 설치본이 새 업데이트를 거부합니다. 키를 채팅이나 소스에 붙여 넣지 마세요.
6. GitHub → Actions → YC Office Bridge → Run workflow에서 main을 선택합니다. 첫 실행은 게시 체크를 끄고 빌드와 격리된 저장소 배포 검사를 확인합니다. 성공하면 **Publish both installers and the signed update feed**를 체크하고 실행합니다. 원본 인수인계 저장소는 검증만 허용합니다. CLI에서는 아래 명령을 사용합니다.

```sh
gh workflow run bridge.yml -R OWNER/REPO --ref main -f publish=true
gh run list -R OWNER/REPO --workflow bridge.yml --limit 3
```

7. 실행 성공 후 새 사이트의 `/downloads/bridge/manifest.json`에서 origin과 버전을 확인합니다. 두 설치 파일의 크기와 SHA-256을 manifest 및 SHA256SUMS.txt와 비교하고 stable.json의 서명을 manifest의 공개 키와 대조하세요. 사이트의 연결 및 권한 화면에서도 다운로드를 확인하세요. 최초 배포 시 GitHub 캐시가 갱신되기까지 잠시 걸릴 수 있습니다. 409는 사이트 주소 불일치, 404는 게시 경로나 저장소 공개 여부를 우선 확인합니다. 기존 사이트용 Bridge 사용자는 새 사이트에서 최초 1회 재설치합니다.

## 다음 업데이트 자동화

첫 게시 확인 후 `gh variable set BRIDGE_AUTO_PUBLISH -R OWNER/REPO --body true`를 실행합니다. 이후 main에 bridge 파일이나 workflow 변경을 푸시하면 자동으로 빌드 및 게시합니다. 끄려면 값을 false로 설정합니다. 동일 버전 재게시 및 다운그레이드는 차단됩니다. 변경 작업과 함께 `node bridge/bump.mjs 0.9.3`처럼 현재보다 높은 새 버전을 지정하고 변경된 bridge 파일을 함께 커밋합니다. 단순 재검증은 수동 실행의 게시 체크를 끕니다. 실패하면 이전 게시본이 유지됩니다. 배포 후 문제가 생기면 이전의 정상 코드를 더 높은 버전으로 배포합니다. 설치 프로그램이나 업데이트 실행기 자체 변경은 사용자 재설치가 필요합니다.

서명 대상은 Bridge 자동 업데이트 피드입니다. Apple 공증이나 Windows 게시자 인증은 별도로 준비합니다. 운영체제 정책이 설치를 차단하면 관리자에게 문의하세요.

## 대안으로 Mac에서 직접 제작하는 경우

BRIDGE_PUBLIC_REPO를 비워 두고 아래 수동 방식을 사용합니다. GitHub 방식과 혼용하지 마세요.


서비스와 두 설치 파일의 기준 버전은 0.9.2입니다. 새 사이트 주소와 자체 서명 키로 설치 파일을 다시 만드세요. 원본 사이트의 자동 업데이트는 새 사이트로 연결을 변경하지 않습니다.

1. macOS 빌드 컴퓨터에 Node.js 22 이상, Go, NSIS와 Apple의 `pkgbuild`를 준비합니다. 새 관리자 사용자로 `bash bridge/build.sh https://새-사이트-주소`를 실행합니다. 입력 주소의 끝에 슬래시를 붙이지 않습니다.
2. 스크립트는 새 사이트 주소를 Bridge 실행과 업데이트에 연결하고 두 Windows 아키텍처 실행기를 만듭니다. 업데이트 서명 키는 빌드 사용자 홈의 `.yc-office-release/bridge-ed25519.pem`에 생성합니다. 키를 보관하고 새 릴리스에서도 같은 키를 유지합니다. 기존 키가 있는 빌드 계정에서는 새 회사 서명 전용 계정으로 작업하세요.
3. 생성된 `public/downloads/bridge/`와 `workspace/bridge-downloads.json`으로 사이트를 다시 빌드·배포합니다. 해당 설치 파일 두 개와 `stable.json`이 다운로드되는지 확인합니다. 업데이트 피드 서명은 설치 파일의 운영체제 게시자 서명과 별개입니다. 운영 환경에서 PKG와 EXE의 게시자 서명이 필요하면 배포 전에 서명하고, 서명한 파일을 `bridge/out/`에 넣은 뒤 `node bridge/register-downloads.mjs`로 체크섬을 갱신합니다.
4. 각 사용자 컴퓨터에서 사이트의 **연결 및 권한**에서 자기 기기용 Bridge를 설치합니다. Codex 또는 Claude Code의 본인 계정에 로그인하고 [로컬 Bridge](http://127.0.0.1:37881/)에서 서비스 버전과 실행할 AI의 로그인 상태를 확인합니다.
5. 사무실에서 직원별로 **이 직원의 AI**를 선택하고 매뉴얼 및 기억에 테스트용 값을 등록해 두 공급자에게 각각 무해한 테스트 작업을 실행합니다. 연결이 필요한 작업은 실제 설치 여부, 사용자 계정과 도구 권한을 확인합니다. 사용할 수 있는 도구는 각 CLI가 지원하는 도구와 권한 범위에 따릅니다.

Bridge는 데스크톱 앱에 연결된 모든 확장을 자동으로 활성화할 수 없습니다. Codex는 런타임이 실제 제공하는 도구와 직원 권한을 확인합니다. Claude Code는 지원되는 로컬 실행 경로를 사용합니다. 실제 앱이나 도구를 사용할 수 없으면 해당 연결을 먼저 완료해야 합니다.
