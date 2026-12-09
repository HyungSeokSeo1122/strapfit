// Language follows the system by default, with an in-app override (port of src/ui/LangSwitch.tsx).
import Foundation
import SwiftUI

enum AppLanguage: String, CaseIterable, Identifiable {
    case system, ko, en

    var id: String { rawValue }

    static let key = "strapfit:lang"

    /// Currently chosen language (system when nothing is stored).
    static var current: AppLanguage {
        UserDefaults.standard.string(forKey: key).flatMap(AppLanguage.init(rawValue:)) ?? .system
    }

    static func set(_ lang: AppLanguage) {
        UserDefaults.standard.set(lang.rawValue, forKey: key)
    }

    /// Bundle used by `tr(_:)`. Falls back to the main bundle (system language).
    static var bundle: Bundle {
        let lang = current
        guard lang != .system, let path = Bundle.main.path(forResource: lang.rawValue, ofType: "lproj"),
              let b = Bundle(path: path) else { return .main }
        return b
    }

    /// Locale for SwiftUI `Text(LocalizedStringKey)`.
    var locale: Locale {
        self == .system ? Locale.autoupdatingCurrent : Locale(identifier: rawValue)
    }

    var label: String {
        switch self {
        case .system: return "Auto"
        case .ko: return "한국어"
        case .en: return "English"
        }
    }
}
