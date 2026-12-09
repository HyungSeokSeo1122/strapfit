// Small settings and one-time flags. Port of src/storage/settings.ts.
// `Settings` is RawRepresentable<String> (JSON), so it works with @AppStorage(Settings.key).
import Foundation
import StrapFitCore

enum CompareMode: String, Codable, Sendable { case swipe, grid }

struct Settings: Codable, Equatable, Sendable, RawRepresentable {
    static let key = "strapfit:settings"

    var gender: Gender = .male
    var heightCm: Double = DEFAULT_HEIGHT_CM[.male]!
    var leftHanded = false
    var strapLengthCm: Double?
    var guitarId: String?
    var strapId: String?
    var outfit: Outfit = DEFAULT_OUTFIT
    /// Last compare mode (swipe or grid).
    var compareMode: CompareMode = .swipe
    /// Straps chosen for the grid, in chosen order.
    var compareIds: [String] = []
    var shotInfo = true
    var shotAppName = true

    static let `default` = Settings()

    init() {}

    // MARK: RawRepresentable

    init?(rawValue: String) {
        guard let data = rawValue.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }
        self = Settings.sanitized(obj)
    }

    var rawValue: String {
        guard let data = try? JSONEncoder().encode(self), let s = String(data: data, encoding: .utf8) else { return "{}" }
        return s
    }

    // MARK: Codable (same JSON shape as the web app, so backups are interchangeable)

    private struct OutfitJSON: Codable {
        var kind: String
        var color: String?
        var pattern: String?
    }

    private enum CodingKeys: String, CodingKey {
        case gender, heightCm, leftHanded, strapLengthCm, guitarId, strapId, outfit, compareMode, compareIds, shotInfo, shotAppName
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        var o: [String: Any] = [:]
        if let v = try? c.decode(String.self, forKey: .gender) { o["gender"] = v }
        if let v = try? c.decode(Double.self, forKey: .heightCm) { o["heightCm"] = v }
        if let v = try? c.decode(Bool.self, forKey: .leftHanded) { o["leftHanded"] = v }
        if let v = try? c.decode(Double.self, forKey: .strapLengthCm) { o["strapLengthCm"] = v }
        if let v = try? c.decode(String.self, forKey: .guitarId) { o["guitarId"] = v }
        if let v = try? c.decode(String.self, forKey: .strapId) { o["strapId"] = v }
        if let v = try? c.decode(OutfitJSON.self, forKey: .outfit) {
            var d: [String: Any] = ["kind": v.kind]
            if let x = v.color { d["color"] = x }
            if let x = v.pattern { d["pattern"] = x }
            o["outfit"] = d
        }
        if let v = try? c.decode(String.self, forKey: .compareMode) { o["compareMode"] = v }
        if let v = try? c.decode([String].self, forKey: .compareIds) { o["compareIds"] = v }
        if let v = try? c.decode(Bool.self, forKey: .shotInfo) { o["shotInfo"] = v }
        if let v = try? c.decode(Bool.self, forKey: .shotAppName) { o["shotAppName"] = v }
        self = Settings.sanitized(o)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(gender.rawValue, forKey: .gender)
        try c.encode(heightCm, forKey: .heightCm)
        try c.encode(leftHanded, forKey: .leftHanded)
        try c.encodeIfPresent(strapLengthCm, forKey: .strapLengthCm)
        try c.encodeIfPresent(guitarId, forKey: .guitarId)
        try c.encodeIfPresent(strapId, forKey: .strapId)
        switch outfit {
        case .solid(let color): try c.encode(OutfitJSON(kind: "solid", color: color, pattern: nil), forKey: .outfit)
        case .pattern(let p): try c.encode(OutfitJSON(kind: "pattern", color: nil, pattern: p.rawValue), forKey: .outfit)
        }
        try c.encode(compareMode.rawValue, forKey: .compareMode)
        try c.encode(compareIds, forKey: .compareIds)
        try c.encode(shotInfo, forKey: .shotInfo)
        try c.encode(shotAppName, forKey: .shotAppName)
    }

    /// Fixes odd values (they may come from a backup file).
    static func sanitized(_ v: [String: Any]) -> Settings {
        var s = Settings()
        s.gender = (v["gender"] as? String) == "female" ? .female : .male
        let h = (v["heightCm"] as? Double).flatMap { $0.isFinite ? $0.rounded() : nil } ?? DEFAULT_HEIGHT_CM[s.gender]!
        s.heightCm = max(HEIGHT_RANGE.min, min(HEIGHT_RANGE.max, h))
        s.leftHanded = (v["leftHanded"] as? Bool) == true
        if let len = v["strapLengthCm"] as? Double, len.isFinite, len > 0, len < 400 { s.strapLengthCm = len }
        func id(_ x: Any?) -> String? { (x as? String).flatMap { $0.count < 100 ? $0 : nil } }
        s.guitarId = id(v["guitarId"])
        s.strapId = id(v["strapId"])
        s.outfit = sanitizedOutfit(v["outfit"])
        s.compareMode = (v["compareMode"] as? String) == "grid" ? .grid : .swipe
        s.shotInfo = (v["shotInfo"] as? Bool) != false
        s.shotAppName = (v["shotAppName"] as? Bool) != false
        s.compareIds = Array(((v["compareIds"] as? [Any]) ?? []).compactMap(id).prefix(8))
        return s
    }

    private static func sanitizedOutfit(_ v: Any?) -> Outfit {
        guard let o = v as? [String: Any] else { return DEFAULT_OUTFIT }
        if (o["kind"] as? String) == "solid", let c = o["color"] as? String, isHexColor(c) { return .solid(color: c.lowercased()) }
        if (o["kind"] as? String) == "pattern", let p = (o["pattern"] as? String).flatMap(PatternId.init(rawValue:)) { return .pattern(p) }
        return DEFAULT_OUTFIT
    }
}

enum SettingsStore {
    static func load(_ defaults: UserDefaults = .standard) -> Settings {
        defaults.string(forKey: Settings.key).flatMap(Settings.init(rawValue:)) ?? .default
    }

    static func save(_ s: Settings, _ defaults: UserDefaults = .standard) {
        defaults.set(s.rawValue, forKey: Settings.key)
    }

    /// Clears settings and "show once" flags.
    static func clear(_ defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: Settings.key)
        for f in Flag.allCases { defaults.removeObject(forKey: f.key) }
    }
}

/// "Show once" markers (the web flags that still make sense on iOS).
enum Flag: String, CaseIterable {
    case backupNudgeShown, shootGuideShown, guitarTipsDone, strapTipsDone

    var key: String { "strapfit:flag:\(rawValue)" }

    static func isSet(_ f: Flag, _ defaults: UserDefaults = .standard) -> Bool { defaults.bool(forKey: f.key) }
    static func set(_ f: Flag, _ defaults: UserDefaults = .standard) { defaults.set(true, forKey: f.key) }
}
