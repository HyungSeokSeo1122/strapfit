// Access to Localizable.xcstrings by the same dotted keys as src/strings/ko.ts (e.g. "setup.photo.heading").
// Regenerate the catalog with: node --experimental-strip-types ios/scripts/gen-strings.mjs
import Foundation
import SwiftUI

/// Localized string for a dotted key. Pass arguments for keys that contain %@ or %lld.
func tr(_ key: String, _ args: CVarArg...) -> String {
    let format = Bundle.main.localizedString(forKey: key, value: key, table: nil)
    return args.isEmpty ? format : String(format: format, locale: Locale.current, arguments: args)
}

/// For SwiftUI views: `Text(key: "common.next")`.
extension Text {
    init(key: String) {
        self.init(LocalizedStringKey(key))
    }
}
