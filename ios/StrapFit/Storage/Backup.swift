// Export / import the whole library as one JSON file. Port of src/storage/backup.ts.
// The format is identical to the web app's backup (images as base64 data URLs), so old backups restore here.
// The user saves or shares the file. The app sends it nowhere.
import Foundation
import StrapFitCore

enum Backup {
    static let format = "strapfit-backup"
    static let version = 1
    static let maxFileBytes = 150 * 1024 * 1024

    // MARK: Export

    private struct GuitarDTO: Encodable {
        var v = 1
        var id: String
        var name: String
        var kind: GuitarKind
        var mount: StrapMount
        var lengthCm: Double
        var pins: PinPair
        var photo: String
        var mask: String
        var createdAt: Double
    }

    private struct StrapDTO: Encodable {
        var v = 1
        var id: String
        var name: String
        var price: String
        var url: String
        var widthCm: Double
        var mode: FillMode
        var quad: [Pt]
        var path: TracedPath?
        var bg: RGB
        var brightness: Double
        var warmth: Double
        var texture: String
        var source: String
        var createdAt: Double
    }

    private struct FileDTO: Encodable {
        var format = Backup.format
        var version = Backup.version
        var exportedAt: String
        var settings: Settings
        var guitars: [GuitarDTO]
        var straps: [StrapDTO]
    }

    private static func dataURL(_ d: Data, mime: String) -> String { "data:\(mime);base64,\(d.base64EncodedString())" }

    /// Writes the backup to a temporary file and returns it (hand it to ShareLink or a document exporter).
    static func make(library: Library = .shared, settings: Settings) async throws -> URL {
        var skipped = 0
        var guitars: [GuitarDTO] = []
        for id in await library.guitarIds() {
            guard let r = await library.guitarRecord(id: id), let f = await library.guitarFiles(id: id) else { skipped += 1; continue }
            guitars.append(GuitarDTO(id: r.id, name: r.name, kind: r.kind, mount: r.mount, lengthCm: r.lengthCm, pins: r.pins,
                                     photo: dataURL(f.photo, mime: "image/jpeg"), mask: dataURL(f.mask, mime: "image/png"), createdAt: r.createdAt))
        }
        var straps: [StrapDTO] = []
        for id in await library.strapIds() {
            guard let s = await library.loadStrap(id: id)?.strap, let f = await library.strapFiles(id: id) else { skipped += 1; continue }
            straps.append(StrapDTO(id: s.id, name: s.name, price: s.price, url: s.url, widthCm: s.widthCm, mode: s.mode, quad: s.quad,
                                   path: s.path, bg: s.bg, brightness: s.brightness, warmth: s.warmth,
                                   texture: dataURL(f.texture, mime: "image/jpeg"), source: dataURL(f.source, mime: "image/jpeg"),
                                   createdAt: s.createdAt))
        }
        // A partial backup would look complete, so fail instead.
        if skipped > 0 { throw ExportError.unreadable(skipped) }
        let iso = ISO8601DateFormatter()
        iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let file = FileDTO(exportedAt: iso.string(from: Date()), settings: settings, guitars: guitars, straps: straps)
        let data = try JSONEncoder().encode(file)
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(filename())
        try data.write(to: url, options: .atomic)
        return url
    }

    static func filename(_ date: Date = Date()) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "strapfit-backup-%04d%02d%02d.json", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    // MARK: Import (every value is validated)

    struct ImportResult: Sendable {
        var guitars = 0
        var straps = 0
        /// Skipped because they already exist.
        var existing = 0
        /// Unreadable items.
        var broken = 0
        /// Set only when this device had nothing yet.
        var settings: Settings?
    }

    enum FormatError: Error { case tooLarge, notJSON, notABackup }

    /// Export stops instead of writing an incomplete backup.
    enum ExportError: Error { case unreadable(Int) }

    private static func num(_ v: Any?, _ lo: Double, _ hi: Double) -> Double? {
        guard let n = (v as? NSNumber), CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
        let d = n.doubleValue
        return d.isFinite && d >= lo && d <= hi ? d : nil
    }

    private static func str(_ v: Any?, _ max: Int) -> String? { (v as? String).map { String($0.prefix(max)) } }

    private static func pt(_ v: Any?) -> Pt? {
        guard let o = v as? [String: Any], let x = num(o["x"], -1e5, 1e5), let y = num(o["y"], -1e5, 1e5) else { return nil }
        return Pt(x, y)
    }

    private static func rgb(_ v: Any?) -> RGB? {
        guard let o = v as? [String: Any], let r = num(o["r"], 0, 255), let g = num(o["g"], 0, 255), let b = num(o["b"], 0, 255) else { return nil }
        return RGB(r: r, g: g, b: b)
    }

    /// Only jpeg/png data URLs are accepted.
    private static func imageData(_ v: Any?) -> Data? {
        guard let s = v as? String else { return nil }
        for prefix in ["data:image/jpeg;base64,", "data:image/png;base64,"] where s.hasPrefix(prefix) {
            return Data(base64Encoded: String(s.dropFirst(prefix.count)))
        }
        return nil
    }

    private struct ParsedGuitar {
        var guitar: Guitar
        var photo: Data
        var mask: Data
    }

    private struct ParsedStrap {
        var strap: Strap
        var texture: Data
        var source: Data
    }

    private static func parseGuitar(_ o: [String: Any]) -> ParsedGuitar? {
        guard let kind = (o["kind"] as? String).flatMap(GuitarKind.init(rawValue:)),
              let id = o["id"] as? String, Library.isValidId(id),
              let pins = o["pins"] as? [String: Any], let bottom = pt(pins["bottom"]), let top = pt(pins["top"]),
              let photo = imageData(o["photo"]), let mask = imageData(o["mask"]) else { return nil }
        let mount: StrapMount = kind == .acoustic && (o["mount"] as? String) == "headstock" ? .headstock : .pins
        let src = PinPair(bottom: bottom, top: top)
        // Cutout fields are recomputed when the guitar is loaded; these are placeholders until then.
        let g = Guitar(id: id, name: str(o["name"], 30).flatMap { $0.isEmpty ? nil : $0 } ?? tr("library.fallbackGuitar"),
                       kind: kind, mount: mount, pinBottom: bottom, pinTop: top,
                       lengthCm: (num(o["lengthCm"], 60, 140) ?? kind.defaultLengthCm).rounded(),
                       axis: Axis(center: Pt(0, 0), dir: Pt(0, -1), minP: 0, maxP: 0, lengthPx: 0),
                       src: GuitarSource(pins: src), createdAt: num(o["createdAt"], 0, 1e14) ?? (Date().timeIntervalSince1970 * 1000).rounded())
        return ParsedGuitar(guitar: g, photo: photo, mask: mask)
    }

    private static func parseStrap(_ o: [String: Any]) -> ParsedStrap? {
        guard let id = o["id"] as? String, Library.isValidId(id),
              let quadRaw = o["quad"] as? [Any], quadRaw.count == 4,
              let texture = imageData(o["texture"]), let source = imageData(o["source"]), let bg = rgb(o["bg"]) else { return nil }
        let quad = quadRaw.compactMap(pt)
        guard quad.count == 4 else { return nil }
        var path: TracedPath?
        if let pp = o["path"] as? [String: Any], let raw = pp["pts"] as? [Any], raw.count >= 2, raw.count <= 5000,
           let w = num(pp["width"], 1, 10000) {
            let pts = raw.compactMap(pt)
            if pts.count == raw.count { path = TracedPath(pts: pts, width: w) }
        }
        let width = num(o["widthCm"], 0, 100).flatMap { STRAP_WIDTHS.contains($0) ? $0 : nil } ?? 5
        let s = Strap(id: id, name: str(o["name"], 40).flatMap { $0.isEmpty ? nil : $0 } ?? tr("library.fallbackStrap"),
                      price: str(o["price"], 30) ?? "", url: safeUrl(str(o["url"], 500) ?? ""), widthCm: width,
                      mode: (o["mode"] as? String) == "stretch" ? .stretch : .tile, quad: quad, path: path, bg: bg,
                      brightness: (num(o["brightness"], -30, 30) ?? 0).rounded(), warmth: (num(o["warmth"], -30, 30) ?? 0).rounded(),
                      createdAt: num(o["createdAt"], 0, 1e14) ?? (Date().timeIntervalSince1970 * 1000).rounded())
        return ParsedStrap(strap: s, texture: texture, source: source)
    }

    /// Merges a backup: items that already exist stay as they are, only new ones are added.
    static func importFile(at url: URL, library: Library = .shared) async throws -> ImportResult {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if size > maxFileBytes { throw FormatError.tooLarge }
        let raw = try Data(contentsOf: url, options: .mappedIfSafe)
        guard let top = try? JSONSerialization.jsonObject(with: raw) as? [String: Any] else { throw FormatError.notJSON }
        guard (top["format"] as? String) == format, let ver = top["version"] as? Int, ver <= version else { throw FormatError.notABackup }

        let gIds = await library.guitarIds(), sIds = await library.strapIds()
        let wasEmpty = gIds.isEmpty && sIds.isEmpty
        var have = Set(gIds + sIds)
        var res = ImportResult()

        for item in (top["guitars"] as? [Any]) ?? [] {
            guard let o = item as? [String: Any], let p = parseGuitar(o) else { res.broken += 1; continue }
            if have.contains(p.guitar.id) { res.existing += 1; continue }
            // The files must really open.
            guard ImageBridge.decode(p.photo) != nil, ImageBridge.decode(p.mask) != nil else { res.broken += 1; continue }
            do {
                try await library.saveGuitar(p.guitar, photo: p.photo, mask: p.mask)
                have.insert(p.guitar.id)
                res.guitars += 1
            } catch { res.broken += 1 }
        }
        for item in (top["straps"] as? [Any]) ?? [] {
            guard let o = item as? [String: Any], let p = parseStrap(o) else { res.broken += 1; continue }
            if have.contains(p.strap.id) { res.existing += 1; continue }
            guard ImageBridge.decode(p.texture) != nil, ImageBridge.decode(p.source) != nil else { res.broken += 1; continue }
            do {
                try await library.saveStrap(p.strap, texture: p.texture, source: p.source)
                have.insert(p.strap.id)
                res.straps += 1
            } catch { res.broken += 1 }
        }
        if wasEmpty, let s = top["settings"] as? [String: Any] { res.settings = Settings.sanitized(s) }
        return res
    }
}
