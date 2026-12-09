// Port of src/lib/url.ts: only http/https links are kept.
import Foundation

func safeUrl(_ u: String) -> String {
    let v = u.trimmingCharacters(in: .whitespacesAndNewlines)
    if v.isEmpty { return "" }
    let full = v.lowercased().hasPrefix("http://") || v.lowercased().hasPrefix("https://") ? v : "https://\(v)"
    guard let url = URL(string: full), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https", url.host != nil else {
        return ""
    }
    return url.absoluteString
}
