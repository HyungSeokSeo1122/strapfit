// Guitars and straps on disk. Port of src/storage/repo.ts (IndexedDB there, files in Application Support here).
//
// Application Support/StrapFit/
//   guitars/<id>/meta.json, photo.jpg, mask.png
//   straps/<id>/meta.json, texture.jpg, source.jpg
import CoreGraphics
import Foundation
import StrapFitCore

/// Guitar record on disk. The photo and mask are separate files next to it.
struct GuitarRecord: Codable, Sendable {
    var v = 1
    var id: String
    var name: String
    var kind: GuitarKind
    var mount: StrapMount
    var lengthCm: Double
    /// Pins in original photo coordinates.
    var pins: PinPair
    var createdAt: Double
}

/// Strap record on disk (same fields as the model, plus version).
struct StrapRecord: Codable, Sendable {
    var v = 1
    var strap: Strap
}

/// A guitar ready for the scene: model plus the cropped cutout.
struct LoadedGuitar: Sendable, Identifiable {
    var guitar: Guitar
    var cutout: PixelBuffer
    var id: String { guitar.id }
}

/// A strap ready for the scene: model plus the straightened texture.
struct LoadedStrap: Sendable, Identifiable {
    var strap: Strap
    var texture: PixelBuffer
    var id: String { strap.id }
}

struct LibraryContents: Sendable {
    var guitars: [LoadedGuitar]
    var straps: [LoadedStrap]
    /// Saved but could not be opened.
    var failed: Int
}

enum LibraryError: Error {
    case missingSource
    case encodeFailed
    case invalidId
}

actor Library {
    static let shared = Library(root: Library.defaultRoot())

    private let root: URL
    private var guitarsDir: URL { root.appendingPathComponent("guitars", isDirectory: true) }
    private var strapsDir: URL { root.appendingPathComponent("straps", isDirectory: true) }

    init(root: URL) { self.root = root }

    static func defaultRoot() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("StrapFit", isDirectory: true)
    }

    // MARK: Helpers

    /// Ids become folder names, so only plain characters are allowed (backup files are untrusted).
    static func isValidId(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 64 && id.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }
    }

    private func dir(_ base: URL, _ id: String) throws -> URL {
        guard Self.isValidId(id) else { throw LibraryError.invalidId }
        return base.appendingPathComponent(id, isDirectory: true)
    }

    private func write(_ data: Data, _ name: String, in folder: URL) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try data.write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtection])
    }

    private func ids(in base: URL) -> [String] {
        let urls = (try? FileManager.default.contentsOfDirectory(at: base, includingPropertiesForKeys: nil)) ?? []
        return urls.filter { $0.hasDirectoryPath }.map(\.lastPathComponent)
    }

    // MARK: Guitars

    /// Saves a guitar with its original photo (JPEG) and mask (PNG). `guitar.src.pins` is required.
    func saveGuitar(_ g: Guitar, photo: Data, mask: Data) throws {
        guard let pins = g.src?.pins else { throw LibraryError.missingSource }
        let folder = try dir(guitarsDir, g.id)
        let rec = GuitarRecord(id: g.id, name: g.name, kind: g.kind, mount: g.mount, lengthCm: g.lengthCm, pins: pins, createdAt: g.createdAt)
        try write(photo, "photo.jpg", in: folder)
        try write(mask, "mask.png", in: folder)
        try write(JSONEncoder().encode(rec), "meta.json", in: folder)
    }

    func deleteGuitar(id: String) throws {
        let folder = try dir(guitarsDir, id)
        guard FileManager.default.fileExists(atPath: folder.path) else { return }
        try FileManager.default.removeItem(at: folder)
    }

    func guitarRecord(id: String) -> GuitarRecord? {
        guard let folder = try? dir(guitarsDir, id), let d = try? Data(contentsOf: folder.appendingPathComponent("meta.json")) else { return nil }
        return try? JSONDecoder().decode(GuitarRecord.self, from: d)
    }

    /// Original photo and mask files (for re-editing pins or the cutout).
    func guitarFiles(id: String) -> (photo: Data, mask: Data)? {
        guard let folder = try? dir(guitarsDir, id),
              let p = try? Data(contentsOf: folder.appendingPathComponent("photo.jpg")),
              let m = try? Data(contentsOf: folder.appendingPathComponent("mask.png")) else { return nil }
        return (p, m)
    }

    /// Rebuilds the cutout from photo + mask.
    func loadGuitar(id: String) -> LoadedGuitar? {
        guard let r = guitarRecord(id: id), let files = guitarFiles(id: id),
              let photoImg = ImageBridge.decode(files.photo), let maskImg = ImageBridge.decode(files.mask),
              let photo = ImageBridge.pixelBuffer(from: photoImg),
              var mask = ImageBridge.pixelBuffer(from: maskImg) else { return nil }
        if mask.width != photo.width || mask.height != photo.height { mask = mask.resized(width: photo.width, height: photo.height) }
        guard let cut = buildCutout(photo: photo, mask: mask) else { return nil }
        let g = makeGuitar(name: r.name, kind: r.kind, mount: r.mount, cut: cut, pins: r.pins, lengthCm: r.lengthCm,
                           id: r.id, src: GuitarSource(pins: r.pins), createdAt: r.createdAt)
        return LoadedGuitar(guitar: g, cutout: cut.cutout)
    }

    // MARK: Straps

    /// Saves a strap with its straightened texture (JPEG) and the source capture (JPEG).
    func saveStrap(_ s: Strap, texture: Data, source: Data) throws {
        let folder = try dir(strapsDir, s.id)
        try write(texture, "texture.jpg", in: folder)
        try write(source, "source.jpg", in: folder)
        try write(JSONEncoder().encode(StrapRecord(strap: s)), "meta.json", in: folder)
    }

    /// Rewrites only meta.json (texture and source stay as they are). For brightness / warmth tweaks.
    func saveStrapMeta(_ s: Strap) throws {
        let folder = try dir(strapsDir, s.id)
        guard FileManager.default.fileExists(atPath: folder.appendingPathComponent("meta.json").path) else { throw LibraryError.missingSource }
        try write(JSONEncoder().encode(StrapRecord(strap: s)), "meta.json", in: folder)
    }

    func deleteStrap(id: String) throws {
        let folder = try dir(strapsDir, id)
        guard FileManager.default.fileExists(atPath: folder.path) else { return }
        try FileManager.default.removeItem(at: folder)
    }

    func strapFiles(id: String) -> (texture: Data, source: Data)? {
        guard let folder = try? dir(strapsDir, id),
              let t = try? Data(contentsOf: folder.appendingPathComponent("texture.jpg")),
              let s = try? Data(contentsOf: folder.appendingPathComponent("source.jpg")) else { return nil }
        return (t, s)
    }

    func loadStrap(id: String) -> LoadedStrap? {
        guard let folder = try? dir(strapsDir, id),
              let meta = try? Data(contentsOf: folder.appendingPathComponent("meta.json")),
              let rec = try? JSONDecoder().decode(StrapRecord.self, from: meta),
              let tex = try? Data(contentsOf: folder.appendingPathComponent("texture.jpg")),
              let img = ImageBridge.decode(tex), let buf = ImageBridge.pixelBuffer(from: img) else { return nil }
        return LoadedStrap(strap: rec.strap, texture: buf)
    }

    // MARK: Whole library

    func guitarIds() -> [String] { ids(in: guitarsDir) }
    func strapIds() -> [String] { ids(in: strapsDir) }

    /// Loads everything, oldest first. One at a time to keep memory low.
    func loadAll() -> LibraryContents {
        var failed = 0
        var guitars: [LoadedGuitar] = []
        for id in guitarIds() {
            if let g = loadGuitar(id: id) { guitars.append(g) } else { failed += 1 }
        }
        var straps: [LoadedStrap] = []
        for id in strapIds() {
            if let s = loadStrap(id: id) { straps.append(s) } else { failed += 1 }
        }
        guitars.sort { $0.guitar.createdAt < $1.guitar.createdAt }
        straps.sort { $0.strap.createdAt < $1.strap.createdAt }
        return LibraryContents(guitars: guitars, straps: straps, failed: failed)
    }
}
