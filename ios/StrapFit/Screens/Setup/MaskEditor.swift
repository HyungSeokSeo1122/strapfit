// Mask editing state for the cutout step: erase/restore brush with undo, red-stripe veil, edge outline.
// Port of the canvas logic in src/screens/setup/CutoutStep.tsx, on CPU buffers.
import Foundation
import CoreGraphics
import StrapFitCore

@MainActor
final class MaskEditor: ObservableObject {
    static let undoLimit = 4
    /// Edge outline color (ACCENT in CutoutStep.tsx).
    private static let accent: (UInt8, UInt8, UInt8) = (0xf5, 0xc2, 0x6b)

    let photo: PixelBuffer
    let width: Int
    let height: Int

    /// 0 = erased, 255 = kept. One byte per pixel.
    private(set) var alpha: [UInt8]
    private(set) var hasMask = false
    private(set) var image: CGImage?
    @Published private(set) var revision = 0
    @Published private(set) var canUndo = false
    private(set) var resultOnly = false

    private var disp: PixelBuffer
    private var edge: [Bool]
    private var undoStack: [[UInt8]] = []
    private var stroke: (base: [UInt8], hit: [UInt8])?

    init(photo: PixelBuffer) {
        self.photo = photo
        width = photo.width
        height = photo.height
        alpha = [UInt8](repeating: 0, count: photo.width * photo.height)
        disp = photo
        edge = [Bool](repeating: false, count: photo.width * photo.height)
    }

    // MARK: Setting the mask

    /// Mask from the background remover (white pixels, alpha = subject).
    func setMask(from mask: PixelBuffer) {
        let m = (mask.width == width && mask.height == height) ? mask : mask.resized(width: width, height: height)
        for i in 0..<(width * height) { alpha[i] = m.data[i * 4 + 3] }
        finishSet()
    }

    /// Mask from a stored PNG (editing a saved guitar).
    func setMask(fromPNG buf: PixelBuffer) { setMask(from: buf) }

    /// Manual start: keep everything, then erase.
    func keepAll() {
        alpha = [UInt8](repeating: 255, count: width * height)
        finishSet()
    }

    private func finishSet() {
        hasMask = true
        undoStack = []
        canUndo = false
        refreshEdge()
        refresh(0, 0, width, height)
    }

    func setResultOnly(_ v: Bool) {
        resultOnly = v
        refresh(0, 0, width, height)
    }

    /// White pixels, alpha = kept area (same shape the Vision remover returns).
    func maskBuffer() -> PixelBuffer {
        var d = [UInt8](repeating: 255, count: width * height * 4)
        for i in 0..<(width * height) { d[i * 4 + 3] = alpha[i] }
        return PixelBuffer(width: width, height: height, data: d)
    }

    // MARK: Brush

    func beginStroke() {
        undoStack.append(alpha)
        if undoStack.count > Self.undoLimit { undoStack.removeFirst() }
        canUndo = true
        stroke = (alpha, [UInt8](repeating: 0, count: alpha.count))
    }

    /// `radius` in photo pixels, `soft` 0...100 (edge softness).
    func paint(from: Pt, to: Pt, radius r: Double, soft: Double, erase: Bool) {
        guard var st = stroke else { return }
        let W = width, H = height
        let fade = max(1, r * (soft / 100))
        let x0 = max(0, Int((min(from.x, to.x) - r - 1).rounded(.down)))
        let y0 = max(0, Int((min(from.y, to.y) - r - 1).rounded(.down)))
        let x1 = min(W, Int((max(from.x, to.x) + r + 1).rounded(.up)))
        let y1 = min(H, Int((max(from.y, to.y) + r + 1).rounded(.up)))
        if x1 <= x0 || y1 <= y0 { return }
        let dx = to.x - from.x, dy = to.y - from.y
        let ll = dx * dx + dy * dy
        for y in y0..<y1 {
            let py = Double(y) + 0.5
            for x in x0..<x1 {
                let px = Double(x) + 0.5
                var tt = ll > 0 ? ((px - from.x) * dx + (py - from.y) * dy) / ll : 0
                tt = tt < 0 ? 0 : tt > 1 ? 1 : tt
                let ex = px - (from.x + dx * tt), ey = py - (from.y + dy * tt)
                let dist = (ex * ex + ey * ey).squareRoot()
                if dist >= r { continue }
                var v = (r - dist) / fade
                if v > 1 { v = 1 }
                v = v * v * (3 - 2 * v)
                let gi = y * W + x
                let hv = Int((v * 255).rounded())
                if hv <= Int(st.hit[gi]) { continue }
                st.hit[gi] = UInt8(hv)
                let b = Int(st.base[gi])
                let a = erase ? (b * (255 - hv)) / 255 : b + ((255 - b) * hv) / 255
                alpha[gi] = UInt8(max(0, min(255, a)))
            }
        }
        stroke = st
        refresh(x0, y0, x1, y1)
    }

    func endStroke() {
        stroke = nil
        refreshEdge()
        refresh(0, 0, width, height)
    }

    /// A second finger arrived: undo the stroke in progress.
    func cancelStroke() {
        stroke = nil
        if let snap = undoStack.popLast() {
            alpha = snap
            refreshEdge()
            refresh(0, 0, width, height)
        }
        canUndo = !undoStack.isEmpty
    }

    func undo() {
        guard let snap = undoStack.popLast() else { return }
        alpha = snap
        canUndo = !undoStack.isEmpty
        refreshEdge()
        refresh(0, 0, width, height)
    }

    // MARK: Display

    /// Photo with the erased area covered by red stripes, plus the outline of the kept area.
    private func refresh(_ x0: Int, _ y0: Int, _ x1: Int, _ y1: Int) {
        let W = width
        for y in y0..<y1 {
            for x in x0..<x1 {
                let i = y * W + x
                let o = i * 4
                let m = Int(alpha[i])
                let pr = photo.data[o], pg = photo.data[o + 1], pb = photo.data[o + 2]
                if resultOnly {
                    disp.data[o] = pr; disp.data[o + 1] = pg; disp.data[o + 2] = pb; disp.data[o + 3] = alpha[i]
                    continue
                }
                if edge[i] {
                    disp.data[o] = Self.accent.0; disp.data[o + 1] = Self.accent.1; disp.data[o + 2] = Self.accent.2; disp.data[o + 3] = 255
                    continue
                }
                if m == 255 {
                    disp.data[o] = pr; disp.data[o + 1] = pg; disp.data[o + 2] = pb; disp.data[o + 3] = 255
                    continue
                }
                // Stripe pattern: 16px tile, diagonal lines 3px wide.
                let d = (x + y) & 15
                let isLine = d <= 1 || d >= 15
                let sr: Double = isLine ? 235 : 20, sg: Double = isLine ? 80 : 8, sb: Double = isLine ? 66 : 8
                let sa: Double = isLine ? 0.8 : 0.55
                let mf = Double(m) / 255
                let a = mf + sa * (1 - mf)
                disp.data[o] = UInt8(max(0, min(255, (Double(pr) * mf + sr * sa * (1 - mf)) / a)))
                disp.data[o + 1] = UInt8(max(0, min(255, (Double(pg) * mf + sg * sa * (1 - mf)) / a)))
                disp.data[o + 2] = UInt8(max(0, min(255, (Double(pb) * mf + sb * sa * (1 - mf)) / a)))
                disp.data[o + 3] = UInt8(max(0, min(255, a * 255)))
            }
        }
        image = ImageBridge.cgImage(from: disp)
        revision &+= 1
    }

    /// The outline is the ring of erased pixels within k px of the kept area.
    private func refreshEdge() {
        let W = width, H = height
        let kept = alpha.map { $0 >= 128 }
        let k = max(2, Int((Double(max(W, H)) / 320).rounded()))
        let grown = Self.dilate(Self.dilate(kept, w: W, h: H, k: k, horizontal: true), w: W, h: H, k: k, horizontal: false)
        for i in 0..<(W * H) { edge[i] = grown[i] && !kept[i] }
    }

    private static func dilate(_ b: [Bool], w: Int, h: Int, k: Int, horizontal: Bool) -> [Bool] {
        var out = [Bool](repeating: false, count: w * h)
        let lines = horizontal ? h : w, len = horizontal ? w : h
        func idx(_ line: Int, _ t: Int) -> Int { horizontal ? line * w + t : t * w + line }
        for line in 0..<lines {
            var last = -k - 1
            for t in 0..<len {
                if b[idx(line, t)] { last = t }
                if t - last <= k { out[idx(line, t)] = true }
            }
            var next = len + k + 1
            for t in stride(from: len - 1, through: 0, by: -1) {
                if b[idx(line, t)] { next = t }
                if next - t <= k { out[idx(line, t)] = true }
            }
        }
        return out
    }
}
