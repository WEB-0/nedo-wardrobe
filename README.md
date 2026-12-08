# NeDO 의상 스튜디오

[브라우저에서 열기](https://web-0.github.io/nedo-wardrobe/)

달리는 캐릭터에 미디 원피스, 플레어 스커트, 반소매 티셔츠, 롱 원피스를 입히고 옷자락을 잡아당길 수 있는 Three.js 시뮬레이터입니다. NeDO의 사전 학습 가중치를 WebGPU 계산 셰이더에서 실행합니다.

![달리는 캐릭터의 자세를 고정하고 원피스 옷자락을 당긴 장면](media/pull.png)

## 조작

- 옷자락이나 소매 위를 마우스 또는 손가락으로 끌어당깁니다. 손을 놓으면 선택점이 다시 자유롭게 움직입니다.
- 빈 곳을 드래그해 시점을 회전하고 휠 또는 두 손가락으로 확대·축소합니다.
- 서기, 걷기, 달리기를 바꾸거나 현재 자세를 고정해 옷만 움직여 볼 수 있습니다.
- 의상마다 색상을 선택할 수 있습니다. **의상 다시 입히기**를 누르면 옷과 캐릭터를 시작 자세에서 다시 맞춥니다.

## 실행

`docs/`는 빌드된 정적 사이트입니다. 웹 서버로 이 디렉터리를 제공하면 모델·셰이더·가중치를 같은 경로에서 읽습니다. WebGPU는 HTTPS 또는 localhost에서 사용할 수 있습니다. 사용할 수 있는 WebGPU 어댑터가 없으면 더 작은 메시와 NeDO의 CPU 구현으로 전환하며, 현재 방식은 화면에 표시합니다.

```sh
python3 -m http.server 8080 --directory docs
```

브라우저로 http://localhost:8080 을 엽니다. TypeScript를 수정한 뒤에는 아래 명령으로 브라우저 번들을 다시 만듭니다.

```sh
npm ci
npm run build
```

GitHub Pages는 `main` 브랜치의 `/docs`를 제공합니다. 모델과 가중치는 저장소에 포함되어 있습니다.

## 구현

- `app/main.ts`에서 Three.js로 화면을 그리고 캐릭터 애니메이션·몸 충돌·의상 교체를 관리합니다. 렌더링은 Three.js WebGLRenderer가, 천 계산은 지원 기기에서 WebGPU가 맡습니다.
- `app/garments.ts`와 `app/looks.ts`에서 몸 둘레에 맞춘 원피스·스커트와 앞뒤 패널을 이어 붙인 티셔츠를 생성합니다. 각 의상은 한 벌씩 시뮬레이션합니다.
- `app/pull.ts`가 광선으로 천을 집고 자유 정점에 임시 고정 조건을 적용합니다. 포인터가 움직이면 카메라와 평행한 평면에서 목표점을 옮기고, 손을 놓으면 고정을 해제합니다. 몸에 봉제된 고정 부분은 캐릭터를 따라갑니다.
- 매 물리 단계는 1/180초이며 NeDO 보정을 5회 실행합니다. 몸과 천의 충돌을 계산합니다. 천 자체 충돌은 꺼져 있어 강하게 접으면 겹칠 수 있습니다. 빠른 동작과 거친 메시에서는 피부가 드러날 수 있습니다.

## 출처

- [Neural Deformable Optimizer](https://zhoujingyu.com/nedo/) 및 [원본 코드](https://github.com/zhojyu/nedo) — Jingyu Zhou, Chenyang Zhou, Junjie Cao, Miles Macklin, Anka He Chen.
- [three-drape](https://github.com/serdarozturk/three-drape/tree/abcfdf580e96ce7a9326ac6b7075676a0112fc40) — Serdar Öztürk의 Three.js 이식, 의상 패턴, 몸 충돌 처리 및 변환된 가중치. 이 프로젝트에서 실시간 정점 잡기와 WebGPU 고정 마스크 갱신, 피팅 UI를 추가했습니다.
- Xbot 캐릭터와 기본 동작은 three.js 예제의 Mixamo 모델에서 가져왔습니다. 포함된 라이선스와 고지는 `licenses/` 및 배포본의 `docs/credits.txt`에 있습니다.
