# StrapFit for iOS

Native SwiftUI port of the web app. iOS 17+ deployment target, built with Xcode 27.

- `Sources/StrapFitCore`: portable logic (geometry, strap image processing, scene planning). `swift build && swift test` works on Linux and macOS.
- `StrapFit/`: the app (Vision background removal, CoreGraphics renderer, storage, backup, strings).
- `project.yml`: XcodeGen spec. Create the Xcode project with `cd ios && xcodegen generate`, then open `StrapFit.xcodeproj`.
- `scripts/gen-strings.mjs`: regenerates `StrapFit/Resources/Localizable.xcstrings` from `src/strings/{ko,en}.ts`
  (`node --experimental-strip-types ios/scripts/gen-strings.mjs` from the repo root).

Photos are processed on device only. Nothing is uploaded.
