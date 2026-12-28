# aixel Paint

일반 2D 게임의 소품을 그리는 독립 앱입니다. Node 22.12 이상에서 `npm ci --legacy-peer-deps` 후 `npm run dev`로 엽니다. `npm run typecheck`, `npm test`, `npm run build`로 확인합니다.

빈 폴더에 보관함을 만들고 PNG를 엽니다. 원본 파일과 편집한 그림은 보관함의 `paintings/<그림 ID>` 안에 따로 저장합니다. 되돌리기 기록은 그림을 닫을 때까지 유지합니다. 같은 그림을 두 창에서 열면 먼저 연 창에서만 편집할 수 있습니다.

Electron과 React의 버전은 aixel의 package.json에 맞췄습니다. 보관함과 게임 프로필의 형식은 aixel의 src/core/library.ts와 profile.ts, 소품 전달 형식은 game-workbench의 묶음 규격을 따릅니다. 이 앱은 두 저장소의 모듈을 불러오지 않습니다. 축소는 aixel의 python/paint.py에서 쓰는 넓이 평균을 TypeScript로 구현했습니다. 아이콘과 숲길은 W285 화면 설계용으로 직접 그린 그림을 사용했습니다.
