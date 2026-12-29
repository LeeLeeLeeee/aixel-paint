# aixel Paint

**2D 게임의 캐릭터와 소품, 배경을 그리고 움직여 게임으로 보내는 데스크톱 앱입니다.**

<img src="docs/preview.webp" width="100%" alt="망치를 든 파란 코끼리의 공격 컷을 고치는 화면입니다. 아래는 왼쪽부터 네 방향 걷기 비교, 다람쥐를 세워 본 발판, 다람쥐와 나란히 놓은 도토리입니다.">

## 왜 만들었나

픽셀아트가 아닌 매끈한 그림에도 같은 문제가 있습니다. 네 방향의 모습이 서로 달라지고, 게임에 넣고 나서야 크기가 안 맞는 것을 알게 됩니다. aixel Paint는 게임에 들어갈 크기와 배경에서 그림을 보며 고치게 합니다.

## 할 수 있는 일

- **네 방향 걷기와 공격**: 한 장의 그림에서 네 방향 동작을 받고, 먼저 온 방향부터 재생하며 비교합니다.
- **부분만 고치기**: 고칠 곳만 골라 AI에게 부탁하면 고른 범위 안의 픽셀만 바뀝니다. 팔이나 무기를 떼어 몸 뒤로 옮길 수도 있습니다.
- **게임 크기로 보기**: 캐릭터 옆에 소품과 발판을 놓고 실제 크기와 길이를 맞춥니다.
- **동작의 박자**: 준비, 타격, 거두기 컷의 시간을 각각 조절합니다.
- **게임으로 보내기**: 받을 게임을 골라 그 게임의 캐릭터 키에 맞춰 보냅니다.

## 함께 쓰는 앱

혼자서도 게임을 끝까지 만들 수 있도록 하는 일마다 앱을 나눴습니다. 앱끼리는 서로의 코드를 불러오지 않고, 정해 둔 형식의 파일로 결과를 주고받습니다.

| 앱 | 하는 일 |
|---|---|
| [game-planner](https://github.com/LeeLeeLeeee/game-planner) | 세계관부터 레벨까지 게임을 기획합니다 |
| [aixel](https://github.com/LeeLeeLeeee/aixel) | 픽셀아트 캐릭터, 타일, 이펙트를 만듭니다 |
| **aixel-paint** (이 앱) | 매끈한 2D 캐릭터, 소품, 배경을 그립니다 |
| [aixel-3d](https://github.com/LeeLeeLeeee/aixel-3d) | 3D 모델을 움직여 2D 게임용 그림으로 뽑습니다 |
| [game-workbench](https://github.com/LeeLeeLeeee/game-workbench) | 그림을 받아 방과 스킬을 만들고 Godot에서 실행합니다 |
| [video-workbench](https://github.com/LeeLeeLeeee/video-workbench) | 게임 그림으로 짧은 영상을 만듭니다 |

## 실행

사용한 기술: Electron, React, TypeScript, Codex CLI(그림 생성)

```sh
npm ci --legacy-peer-deps
npm run dev
```

시험 방법과 저장 형식 같은 자세한 내용은 [개발 문서](docs/development.md)에 있습니다.
