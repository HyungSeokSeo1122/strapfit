// Port of src/strap/texture.ts: builds the strap strip image (repeat / stretch) with lighting correction.
import Foundation

let stripHeight = 160.0
let maxStripWidth = 8192.0

private func luma(_ c: RGB) -> Double { 0.299 * c.r + 0.587 * c.g + 0.114 * c.b }

/// Gain / warmth that reduce the lighting gap between the shop photo and the guitar photo (auto + manual tweak).
public func lightCorrection(strap: Strap, ambient: RGB?) -> (gain: Double, warm: Double) {
    var gain = 1.0, warm = 0.0
    if let ambient {
        let lg = max(1, luma(ambient)), ls = max(1, luma(strap.bg))
        gain = clamp((lg / ls).squareRoot(), 0.82, 1.03)
        let wg = (ambient.r - ambient.b) / lg, ws = (strap.bg.r - strap.bg.b) / ls
        warm = clamp((wg - ws) * 0.25, -0.06, 0.06)
    }
    gain *= 1 + strap.brightness / 100
    warm += strap.warmth / 300
    return (gain, warm)
}

private func corrected(_ src: PixelBuffer, _ gain: Double, _ warm: Double) -> PixelBuffer {
    if abs(gain - 1) < 0.002 && abs(warm) < 0.002 { return src }
    var out = src
    let gr = gain * (1 + warm), gb = gain * (1 - warm)
    var i = 0
    while i < out.data.count {
        out.data[i] = UInt8(clamp((Double(out.data[i]) * gr).rounded(), 0, 255))
        out.data[i + 1] = UInt8(clamp((Double(out.data[i + 1]) * gain).rounded(), 0, 255))
        out.data[i + 2] = UInt8(clamp((Double(out.data[i + 2]) * gb).rounded(), 0, 255))
        i += 4
    }
    return out
}

/// Evens out brightness differences along the length caused by folds and shadows.
func flattenShading(_ tex: PixelBuffer) -> PixelBuffer {
    let W = tex.width, H = tex.height
    let win = Int(jsRound(Double(H) * 1.5))
    if W < win * 2 { return tex }
    var out = tex
    var col = [Double](repeating: 0, count: W)
    for x in 0..<W {
        var s = 0.0
        for y in 0..<H {
            let i = (y * W + x) * 4
            s += 0.299 * Double(tex.data[i]) + 0.587 * Double(tex.data[i + 1]) + 0.114 * Double(tex.data[i + 2])
        }
        col[x] = s / Double(H)
    }
    var pre = [Double](repeating: 0, count: W + 1)
    for x in 0..<W { pre[x + 1] = pre[x] + col[x] }
    let mean = pre[W] / Double(W)
    if mean < 8 { return tex }
    for x in 0..<W {
        let a = max(0, x - win), b = min(W, x + win + 1)
        let local = (pre[b] - pre[a]) / Double(b - a)
        let f = clamp(mean / max(1, local), 0.75, 1.35)
        if abs(f - 1) < 0.01 { continue }
        for y in 0..<H {
            let i = (y * W + x) * 4
            for c in 0..<3 { out.data[i + c] = UInt8(clamp((Double(out.data[i + c]) * f).rounded(), 0, 255)) }
        }
    }
    return out
}

/// Cross-fades the tile end into its start so repeats show fewer seams.
func seamlessTile(_ tile: PixelBuffer) -> PixelBuffer {
    let W = tile.width, H = tile.height
    let b = max(2, Int(jsRound(Double(W) * 0.14)))
    if W - b < 8 { return tile }
    guard var out = tile.cropped(x: 0, y: 0, width: W - b, height: H) else { return tile }
    for y in 0..<H {
        for x in 0..<b {
            // tail pixel alpha goes 1 -> 0 left to right
            let alpha = 1 - Double(x) / Double(b)
            let ti = (y * W + (W - b + x)) * 4
            let oi = (y * out.width + x) * 4
            for c in 0..<3 {
                let v = Double(tile.data[ti + c]) * alpha + Double(out.data[oi + c]) * (1 - alpha)
                out.data[oi + c] = UInt8(clamp(v.rounded(), 0, 255))
            }
        }
    }
    return out
}

public struct Strip: Sendable {
    public var image: PixelBuffer
    /// Strip pixels per cm of strap length.
    public var pxPerCm: Double
    /// Identifies the inputs this strip was built from (strap, texture, lighting, length). Equal values mean equal images.
    public var signature: Int
}

/// Caches, like `cache` / `tiles` in texture.ts: the length independent texture and the finished strips.
private final class StripCache: @unchecked Sendable {
    static let shared = StripCache()
    private let lock = NSLock()
    private var prepared: [(key: Int, tex: PixelBuffer)] = []
    private var strips: [(key: Int, strip: Strip)] = []

    func prepared(_ key: Int) -> PixelBuffer? {
        lock.lock(); defer { lock.unlock() }
        return prepared.first { $0.key == key }?.tex
    }

    func storePrepared(_ key: Int, _ tex: PixelBuffer) {
        lock.lock(); defer { lock.unlock() }
        prepared.removeAll { $0.key == key }
        prepared.append((key, tex))
        if prepared.count > 6 { prepared.removeFirst() }
    }

    func strip(_ key: Int) -> Strip? {
        lock.lock(); defer { lock.unlock() }
        return strips.first { $0.key == key }?.strip
    }

    func storeStrip(_ key: Int, _ strip: Strip) {
        lock.lock(); defer { lock.unlock() }
        strips.removeAll { $0.key == key }
        strips.append((key, strip))
        if strips.count > 4 { strips.removeFirst() }
    }
}

/// Cheap fingerprint of the texture pixels (dimensions plus a sparse byte sample).
private func textureFingerprint(_ t: PixelBuffer) -> Int {
    var h = Hasher()
    h.combine(t.width)
    h.combine(t.height)
    var i = 0
    while i < t.data.count {
        h.combine(t.data[i])
        i += 997
    }
    return h.finalize()
}

/// Strip image for a strap of `totalCm` overall length. `texture` is the straightened strap (long side horizontal).
public func buildStrip(strap: Strap, texture: PixelBuffer, totalCm: Double, ambient: RGB?) -> Strip {
    let (gain, warm) = lightCorrection(strap: strap, ambient: ambient)
    var base = Hasher()
    base.combine(strap.id)
    base.combine(strap.mode == .stretch)
    base.combine(gain)
    base.combine(warm)
    base.combine(textureFingerprint(texture))
    let prepKey = base.finalize()
    var full = Hasher()
    full.combine(prepKey)
    full.combine(strap.widthCm)
    full.combine(totalCm)
    let key = full.finalize()
    if let hit = StripCache.shared.strip(key) { return hit }

    var tex: PixelBuffer
    if let p = StripCache.shared.prepared(prepKey) {
        tex = p
    } else {
        tex = corrected(texture, gain, warm)
        if strap.mode != .stretch { tex = seamlessTile(flattenShading(tex)) }
        StripCache.shared.storePrepared(prepKey, tex)
    }
    var pxPerCm = stripHeight / strap.widthCm
    var W = (totalCm * pxPerCm).rounded(.up)
    if W > maxStripWidth {
        pxPerCm *= maxStripWidth / W
        W = maxStripWidth
    }
    let Wi = max(1, Int(W)), Hi = max(1, Int(jsRound(strap.widthCm * pxPerCm)))
    var canvas = PixelBuffer.blank(width: Wi, height: Hi)
    if strap.mode == .stretch {
        canvas = tex.resized(width: Wi, height: Hi)
    } else {
        let tw = max(4, Double(tex.width) * Double(Hi) / Double(tex.height))
        let tile = tex.resized(width: max(1, Int(jsRound(tw + 0.5))), height: Hi)
        var x = 0.0
        while x < Double(Wi) {
            canvas.blit(tile, x: Int(jsRound(x)), y: 0)
            x += tw
        }
    }
    let out = Strip(image: canvas, pxPerCm: pxPerCm, signature: key)
    StripCache.shared.storeStrip(key, out)
    return out
}
