# StrapFit for iOS

웹앱(Preact/TypeScript)을 SwiftUI로 다시 만든 네이티브 iOS 앱입니다. 웹앱 파일(`src/`, `public/`, `package.json`)은 건드리지 않았습니다.

## 필요한 것

- Xcode 27 (iOS 27 SDK). 앱의 최소 지원 버전은 iOS 17입니다.
- [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen`
- 배경 제거는 기기 안의 Vision 프레임워크를 씁니다. 실제 기기나 시뮬레이터 모두에서 모델 다운로드가 필요 없습니다. 카메라는 실제 기기에서만 됩니다.

## 빌드와 실행

```bash
cd ios
xcodegen generate
open StrapFit.xcodeproj
```

Xcode에서 `StrapFit` 스킴을 고르고 실행합니다. 번들 ID(`com.example.strapfit`)와 서명 팀은 `project.yml`과 Xcode의 Signing 설정에서 바꾸세요. `StrapFit.xcodeproj`는 생성물이라 git에 올리지 않습니다.

핵심 로직 테스트는 Xcode 없이 맥과 리눅스 모두에서 돌아갑니다.

```bash
cd ios
swift build && swift test
```

## 구조

| 위치 | 내용 |
| --- | --- |
| `Sources/StrapFitCore` | 플랫폼 독립 로직: 기하, 모델, 스트랩 인식·펴기·질감(detect, segment, warp, texture), 마네킹·장면 계획(`ScenePlan`). Foundation만 사용 |
| `Tests/StrapFitCoreTests` | 위 로직의 단위 테스트 (36개) |
| `StrapFit/App` | 앱 진입점, `RootView`(탭: 피팅, 보관함, 안내), `AppModel`(상태), 언어 설정 |
| `StrapFit/Screens/Setup` | 기타 등록: 사진, 종류, 배경 지우기(`CutoutStep`, `MaskEditor`), 핀(`PinsStep`), 크기, 이름 |
| `StrapFit/Screens/Strap` | 스트랩 등록: 가져오기, 자르기(`CropStep`), 채우기 방식, 메모 |
| `StrapFit/Screens/Fitting` | 피팅 화면, 스와이프·나란히 비교, 이미지 저장·공유(`ShotSheet`) |
| `StrapFit/Screens/Library` | 보관함(기타·스트랩 목록, 백업 내보내기·가져오기), 안내(언어, 개인정보, 라이선스, 출처) |
| `StrapFit/Services` | `BackgroundRemover`(Vision 구현), CGImage와 `PixelBuffer` 변환 |
| `StrapFit/Render` | `ScenePlan`을 CoreGraphics로 그리는 렌더러, 스냅샷 합성 |
| `StrapFit/Storage` | 파일 기반 보관함(Application Support), 설정, 백업(웹 백업 파일과 같은 형식) |
| `StrapFit/UI` | 팬·줌 캔버스, 돋보기, 사진 선택(PhotosPicker, 카메라), 공유 시트, 테마 |
| `StrapFit/Resources` | `Localizable.xcstrings`(ko 기본, en), 마네킹·안내 이미지 |
| `scripts/gen-strings.mjs` | `src/strings/{ko,en}.ts`에서 `Localizable.xcstrings`를 다시 만듭니다 |

언어는 시스템 설정을 따르고, 안내 탭에서 한국어 또는 English로 바꿀 수 있습니다.

## 개인정보

기타 사진, 오려낸 모양, 스트랩 이미지, 메모, 설정은 모두 이 기기의 앱 전용 저장 공간에만 있습니다. 가입과 로그인이 없고 어디로도 전송하지 않습니다. 이미지로 저장하거나 백업 파일을 만드는 것은 사용자가 직접 누를 때만 일어납니다.

## 알려진 한계와 위험

- 이 저장소의 개발 환경에는 Xcode가 없어서 SwiftUI/UIKit 코드는 아직 한 번도 컴파일하지 못했습니다. 문법만 `swiftc -parse`로 확인했고, `StrapFitCore`는 빌드와 테스트가 통과합니다. 처음 Xcode에서 열면 작은 컴파일 오류가 나올 수 있습니다.
- Swift 6 언어 모드(`SWIFT_VERSION: "6"`)의 엄격한 동시성 검사에서 오류가 나면 `project.yml`의 `SWIFT_VERSION`을 `"5"`로 바꾸고 `xcodegen generate`를 다시 실행하세요.
- 그림자 방향: `Render/SceneRenderer.swift`의 `applyShadow`에서 CoreGraphics 그림자 y 오프셋 부호가 y가 아래로 늘어나는 컨텍스트에서 맞는지 확인하지 못했습니다. 그림자가 위로 뜨면 부호를 뒤집으세요.
- Canvas 방향: SwiftUI `Canvas`의 `withCGContext`가 y 아래 방향이라고 가정했습니다. 장면이 뒤집혀 보이면 `Render/SceneView.swift`에서 변환을 추가하세요.
- Vision 배경 제거의 품질은 검증하지 못했습니다. 잘못 오려진 곳은 지우개와 복원 브러시로 고칠 수 있습니다.
- 큰 사진(2048px)에서 브러시를 칠할 때 CPU로 이미지를 다시 만들어 느릴 수 있습니다. 디버그 빌드에서 특히 그렇습니다.
- 웹의 공유 대상(Share Target, `public/share-target.js`)과 PWA 설치 안내는 옮기지 않았습니다. 다른 앱에서 바로 보내기(Share Extension)는 앞으로 할 일입니다.
- 일부 안내 문구(보관함, 안내 화면)에는 웹 시절의 "브라우저" 표현이 남아 있을 수 있습니다.
- 마네킹 이미지는 AI로 만든 이미지입니다. 공개 배포 전에 `StrapFit/Resources/Images/CREDITS.md`의 확인 사항을 보세요.

## License

[GNU AGPL v3 or later](../LICENSE.md)

---

## English

Native SwiftUI rewrite of the StrapFit web app (preview a guitar strap on your own guitar). The web app is untouched.

**Requirements:** Xcode 27 (iOS 27 SDK), deployment target iOS 17, XcodeGen (`brew install xcodegen`).

```bash
cd ios
xcodegen generate
open StrapFit.xcodeproj
```

Core logic lives in the `StrapFitCore` SwiftPM package (`swift build && swift test`, works on macOS and Linux). The app target (`StrapFit/`) holds the SwiftUI screens, the Vision-based background removal, the CoreGraphics renderer and file-based storage.

**Privacy:** photos and strap images are processed and stored on the device only. Nothing is uploaded.

**Known limitations:** the SwiftUI/UIKit code has not been compiled in Xcode yet (only syntax-checked), cutout quality is unvalidated, the share target of the web app is not ported (future work: Share Extension). If Swift 6 strict concurrency reports errors, set `SWIFT_VERSION` to `"5"` in `project.yml`. Also check the CoreGraphics shadow sign (`applyShadow`) and the `Canvas` y-orientation if the scene looks wrong.
