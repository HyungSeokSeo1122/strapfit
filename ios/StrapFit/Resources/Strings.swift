// Access to Localizable.xcstrings by the same dotted keys as src/strings/ko.ts (e.g. "setup.photo.heading").
// Regenerate the catalog with: node --experimental-strip-types ios/scripts/gen-strings.mjs
import Foundation
import SwiftUI

/// Localized string for a dotted key. Pass arguments for keys that contain %@ or %lld.
func tr(_ key: String, _ args: CVarArg...) -> String {
    let format = AppLanguage.bundle.localizedString(forKey: key, value: key, table: nil)
    return args.isEmpty ? format : String(format: format, locale: Locale.current, arguments: args)
}

/// For SwiftUI views: `Text(key: "common.next")`.
extension Text {
    init(key: String) {
        self.init(LocalizedStringKey(key))
    }
}

/// Strings that exist only in the iOS app (not in the web catalog). Korean first, English second.
enum Extra {
    static let table: [String: (ko: String, en: String)] = [
        "photo.camera": ("카메라로 찍기", "Take a photo"),
        "photo.pickGuitar": ("사진 고르기", "Choose a photo"),
        "tab.fitting": ("피팅", "Fit"),
        "tab.library": ("보관함", "Library"),
        "tab.about": ("안내", "About"),
        "cutout.saveError": ("사진을 저장하지 못했어요", "Could not save the photo"),
        "cutout.autoFail": ("자동으로 지우지 못했어요. 지우개로 직접 지워 주세요", "Automatic cutout failed. Please erase by hand."),
        "cutout.radius": ("크기", "Size"),
        "cutout.soft": ("가장자리", "Edge"),
        "pins.snapHint": ("점선 원은 핀이 기타 안쪽으로 보정되는 위치예요", "The dashed ring shows where the pin snaps inside the guitar"),
        "fitting.empty": ("등록한 기타가 없어요", "No guitar yet"),
        "fitting.guitar": ("기타", "Guitar"),
        "fitting.compare": ("비교", "Compare"),
        "fitting.shotMore": ("이미지 만들기", "Make image"),
        "shot.saveToPhotos": ("사진 앱에 저장", "Save to Photos"),
        "shot.savedToPhotos": ("사진 앱에 저장했어요", "Saved to Photos"),
        "shot.saveFailed": ("사진 앱에 저장하지 못했어요. 설정에서 사진 추가 권한을 확인해 주세요", "Could not save to Photos. Check the photo permission in Settings."),
        "about.license": ("라이선스: AGPL-3.0-or-later", "License: AGPL-3.0-or-later"),
        "about.credits": ("오픈소스 및 이미지 출처", "Credits"),
        "about.privacyIos": ("이 앱은 기타 사진과 스트랩 이미지를 이 기기 안에서만 처리하고 저장해요. 가입이나 로그인이 없고 어디에도 보내지 않아요. 배경 제거도 기기에 내장된 Vision 기능으로 처리해요.", "This app processes and stores guitar photos and strap images only on this device. There is no sign-up or login and nothing is uploaded. Background removal uses the on-device Vision framework."),
        "about.storedIos": ("기타 사진, 오려낸 모양, 스트랩 이미지, 메모, 설정은 앱 전용 저장 공간에 있어요. 앱을 지우면 함께 사라지니 백업 파일을 만들어 두세요.", "Photos, cutouts, strap images, notes and settings live in the app's private storage. Deleting the app removes them, so keep a backup file."),
        "about.deleteIos": ("하나씩 지우기: 보관함에서 기타·스트랩의 \"삭제\". 한 번에 지우기: 아래 버튼.", "Delete one by one in the Library, or everything with the button below."),
        "library.exportShare": ("백업 파일 공유", "Share backup file"),
        "common.ok": ("확인", "OK"),
    ]

    static var isKorean: Bool {
        switch AppLanguage.current {
        case .ko: return true
        case .en: return false
        case .system: return Locale.preferredLanguages.first?.hasPrefix("ko") ?? false
        }
    }
}

func tx(_ key: String) -> String {
    guard let v = Extra.table[key] else { return key }
    return Extra.isKorean ? v.ko : v.en
}
