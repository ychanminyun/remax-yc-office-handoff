# AI Agent Office — Art Direction v001
제작일: 2026-11-30 · 스타일 기준: 사용자 제공 픽셀 오피스 스크린샷

## 방향
따뜻한 목재와 차분한 네이비 벽, 읽기 쉬운 가구 실루엣을 갖춘 RPG형 오피스.
탑다운 3/4 시점으로 상판과 정면이 함께 보인다. 등각 투시(isometric)와 혼용하지 않는다.
현재 PNG는 아트 디렉션 및 배치 참고용이다. 픽셀 단위로 정규화된 엔진용 타일셋/개별 스프라이트는 아니다.

## 제안 팔레트
정확한 레퍼런스 추출값이 아닌 후속 제작용 기준색이다.
| 역할 | HEX |
|---|---|
| Wall navy | #26364A |
| Outline | #30202C |
| Oak base | #AD7538 |
| Oak light | #D4AF6B |
| Cream tile | #DAD0C4 |
| Denim carpet | #4E7B9A |
| Burgundy seating | #985769 |
| Equipment silver | #B9C4CC |
| Monitor mint | #85D5C5 |
| Plant green | #57934E |

## 제작용 그리드 제안
- 기본 타일: 논리 32×32px. 16px 서브그리드로 작은 소품 배치.
- 책상: 96×64px 내외, 의자: 32×48px 내외. 최종 비율은 캐릭터 확정 후 조정.
- 캐릭터 기준: 32×48px 예정. 이 패키지에는 캐릭터 제작이 포함되지 않는다.
- 주요 통로: 2타일(64px) 이상, 회전과 상호작용 구역은 3타일 확보.
- 확대는 정수 배율과 nearest-neighbor. CSS image-rendering: pixelated.
- 생성된 PNG를 단순 축소해서 픽셀 완성품으로 취급하지 말고 그리드와 외곽선을 다시 정리한다.

## 공간별 역할
1. Compact studio: 4개 작업석 + 공용 주방 + 작은 미팅룸. 첫 화면과 MVP에 적합.
2. Team hub: 8개 작업석 + 리셉션 + 라운지 + 회의실 + 서버실. 확장형 배치 참고.
3. Creative loft: 오픈 작업석 + 공동 작업 테이블 + 녹음/편집실 + 조용한 작업 공간.
   생성본에는 프롬프트의 6개 작업석 외에도 별도 집중 좌석이 추가되어 있으므로 인원 수 명세로 사용하지 않는다.
맵은 분위기와 공간구성 참고이며 각 문·동선의 실제 통과 가능성과 충돌을 검증한 게임 맵은 아니다.

## 레이어와 상호작용
권장 순서: floor → floor-detail → wall-base → furniture-back → actors/objects (발 위치 Y 정렬) → wall-front → effects → UI.
책상·소파는 바닥 접촉 영역을 충돌로 사용하고 큰 시각 바운딩 박스 전체를 막지 않는다.
책상 앞 1타일에 interaction anchor를 둔다. 문은 열린 상태와 닫힌 상태의 충돌을 구분한다.
작업 상태는 CSS/엔진 오버레이로 Idle / Working / Review / Blocked를 표시한다.
상태를 색만으로 구분하지 않고 아이콘과 짧은 텍스트를 함께 쓴다.
화면 속 텍스트는 이미지에 굽지 않고 실제 UI로 넣는다.

## 실사용 전 제작 체크
- 시트의 각 오브젝트를 별도 파일로 분리하고 기준 크기/피벗/발 위치를 통일.
- 투명 PNG의 반투명 가장자리와 색 번짐을 밝은 배경 및 어두운 배경에서 확인.
- 텍스처는 반복 이음새가 검증되지 않은 재질 연구 시트다. 반복용 타일로 다시 제작 후 3×3 반복 검수.
- 벽·모서리·문·바닥 전환은 별도 모듈 및 충돌 데이터로 제작.
- 레퍼런스 원본의 권리·출처는 이 작업에서 확인되지 않았다. 제공 자료는 참고용으로 보관.
- 생성 이미지에도 부드러운 음영과 비균일한 픽셀 크기가 일부 있다. 엄격한 픽셀 아트가 필요하면 수작업 정리.
- 웹사이트 코드에 적용하거나 배포하지 않았다.

## 파일명
aof_{category}_{subject}_{variant}_v001.png
영문 소문자, 단어는 하이픈, 필드는 밑줄. aof = AI office.
category: map / material / furniture / equipment / props / workstation / reference.
variant: day / board / sheet. 미래 개별 에셋은 north / south / idle / active 등을 사용.
예: aof_equipment_laptop-silver_open-north_v002.png
수정 시 기존 파일을 보존하고 v002부터 증가. 코드에서는 파일명이 아닌 manifest의 안정적인 id를 권장.

## 재생성
08_catalog/aof_generation-prompts_v001.json에 실제 사용 프롬프트를 보관했다.
OpenAI 내장 image_gen으로 생성. CLI/API fallback은 사용하지 않았다.
같은 프롬프트라도 정확한 픽셀 배치나 오브젝트 수는 재현을 보장하지 않는다.

