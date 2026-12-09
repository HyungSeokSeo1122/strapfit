// Port of src/guitar/types.ts and src/strap/types.ts.
// Images (cutout, texture, source photo, mask) are NOT part of these models. Store them as PNG/JPEG Data by id.
import Foundation

public enum GuitarKind: String, Codable, CaseIterable, Sendable {
    case electric, acoustic, bass

    /// Average overall length per kind (SPEC 4-3).
    public var defaultLengthCm: Double {
        switch self {
        case .electric: return 100
        case .acoustic: return 104
        case .bass: return 115
        }
    }
}

public let DEFAULT_LENGTH_CM: [GuitarKind: Double] = [.electric: 100, .acoustic: 104, .bass: 115]

/// Two pins, or tied to the headstock (acoustic only).
public enum StrapMount: String, Codable, CaseIterable, Sendable {
    case pins, headstock
}

public struct RGB: Codable, Hashable, Sendable {
    public var r: Double
    public var g: Double
    public var b: Double
    public init(r: Double, g: Double, b: Double) {
        self.r = r
        self.g = g
        self.b = b
    }
}

public struct PinPair: Codable, Hashable, Sendable {
    public var bottom: Pt
    public var top: Pt
    public init(bottom: Pt, top: Pt) {
        self.bottom = bottom
        self.top = top
    }
}

/// Metadata kept for re-editing; the photo and mask files are stored separately.
public struct GuitarSource: Codable, Hashable, Sendable {
    /// Pin positions in original photo coordinates.
    public var pins: PinPair
    public init(pins: PinPair) { self.pins = pins }
}

public struct Guitar: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var kind: GuitarKind
    public var mount: StrapMount
    /// Cutout coordinates: pin below the body.
    public var pinBottom: Pt
    /// Cutout coordinates: upper pin, or the headstock tie point.
    public var pinTop: Pt
    public var lengthCm: Double
    /// Average color of the photo background (used to match strap lighting).
    public var ambient: RGB?
    /// Long axis in cutout coordinates.
    public var axis: Axis
    public var src: GuitarSource?
    /// Milliseconds since 1970 (same unit as the web app).
    public var createdAt: Double

    public init(id: String, name: String, kind: GuitarKind, mount: StrapMount, pinBottom: Pt, pinTop: Pt, lengthCm: Double,
                ambient: RGB? = nil, axis: Axis, src: GuitarSource? = nil, createdAt: Double) {
        self.id = id
        self.name = name
        self.kind = kind
        self.mount = mount
        self.pinBottom = pinBottom
        self.pinTop = pinTop
        self.lengthCm = lengthCm
        self.ambient = ambient
        self.axis = axis
        self.src = src
        self.createdAt = createdAt
    }
}

public enum FillMode: String, Codable, CaseIterable, Sendable {
    /// Tile the straightened pattern along the strap ("repeat" in the web app).
    case tile = "repeat"
    case stretch
}

public let STRAP_WIDTHS: [Double] = [5, 6, 7.5]
public let BRIGHTNESS_RANGE = -30.0...30.0

/// Center line of a strap traced by finger, and its width (source photo px).
public struct TracedPath: Codable, Hashable, Sendable {
    public var pts: [Pt]
    public var width: Double
    public init(pts: [Pt], width: Double) {
        self.pts = pts
        self.width = width
    }
}

public struct Strap: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var price: String
    public var url: String
    public var widthCm: Double
    public var mode: FillMode
    /// Four corners (clockwise) in the source capture. Used for re-cropping.
    public var quad: [Pt]
    /// When traced by finger: replaces `quad`.
    public var path: TracedPath?
    /// Background color of the capture (for automatic lighting correction).
    public var bg: RGB
    /// Manual tweak, -30...30.
    public var brightness: Double
    public var warmth: Double
    public var createdAt: Double

    public init(id: String, name: String, price: String = "", url: String = "", widthCm: Double = 5, mode: FillMode = .tile,
                quad: [Pt] = [], path: TracedPath? = nil, bg: RGB, brightness: Double = 0, warmth: Double = 0, createdAt: Double) {
        self.id = id
        self.name = name
        self.price = price
        self.url = url
        self.widthCm = widthCm
        self.mode = mode
        self.quad = quad
        self.path = path
        self.bg = bg
        self.brightness = brightness
        self.warmth = warmth
        self.createdAt = createdAt
    }
}
