// Port of src/strap/warp.ts: perspective correction of a quad / straightening of a traced curve.
import Foundation

let warpMaxLong = 2400.0
let warpMaxShort = 360.0

/// Solves the 8x8 system for the rectangle -> quad homography. Returns 9 values (last = 1).
func homography(_ dst: [Pt], _ W: Double, _ H: Double) -> [Double] {
    let src = [Pt(0, 0), Pt(W, 0), Pt(W, H), Pt(0, H)]
    var A: [[Double]] = []
    for i in 0..<4 {
        let x = src[i].x, y = src[i].y
        let u = dst[i].x, v = dst[i].y
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y, v])
    }
    for c in 0..<8 {
        var p = c
        for r in (c + 1)..<8 where abs(A[r][c]) > abs(A[p][c]) { p = r }
        A.swapAt(c, p)
        var d = A[c][c]
        if d == 0 { d = 1e-12 }
        for k in c..<9 { A[c][k] /= d }
        for r in 0..<8 where r != c {
            let f = A[r][c]
            for k in c..<9 { A[r][k] -= f * A[c][k] }
        }
    }
    return A.map { $0[8] } + [1]
}

/// Smoothly reads the source color at (u, v), writing opaque RGBA to `out` at offset `o`.
func sampleInto(_ src: PixelBuffer, _ u: Double, _ v: Double, _ out: inout [UInt8], _ o: Int) {
    let sw = src.width, sh = src.height
    let x0 = max(0, min(sw - 2, Int(u.rounded(.down)))), y0 = max(0, min(sh - 2, Int(v.rounded(.down))))
    let x1 = min(sw - 1, x0 + 1), y1 = min(sh - 1, y0 + 1)
    let fx = clamp(u - Double(x0), 0, 1), fy = clamp(v - Double(y0), 0, 1)
    let sd = src.data
    for c in 0..<3 {
        let a = Double(sd[(y0 * sw + x0) * 4 + c]), b = Double(sd[(y0 * sw + x1) * 4 + c])
        let d = Double(sd[(y1 * sw + x0) * 4 + c]), e = Double(sd[(y1 * sw + x1) * 4 + c])
        let val = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy
        out[o + c] = UInt8(clamp(val.rounded(), 0, 255))
    }
    out[o + 3] = 255
}

/// quad: four corners clockwise (source coordinates). The long side becomes the width of the result.
public func warpQuad(_ source: PixelBuffer, quad: [Pt]) -> PixelBuffer {
    var q = quad
    func side(_ i: Int) -> Double { len(sub(q[(i + 1) % 4], q[i])) }
    if side(0) + side(2) < side(1) + side(3) { q = [q[1], q[2], q[3], q[0]] }
    let longPx = (len(sub(q[1], q[0])) + len(sub(q[2], q[3]))) / 2
    let shortPx = (len(sub(q[3], q[0])) + len(sub(q[2], q[1]))) / 2
    let k = min(1, warpMaxLong / longPx, warpMaxShort / shortPx)
    let W = max(8, Int(jsRound(longPx * k)))
    let H = max(4, Int(jsRound(shortPx * k)))
    let m = homography(q, Double(W), Double(H))
    var od = [UInt8](repeating: 0, count: W * H * 4)
    for y in 0..<H {
        for x in 0..<W {
            let X = Double(x) + 0.5, Y = Double(y) + 0.5
            let z = m[6] * X + m[7] * Y + m[8]
            sampleInto(source, (m[0] * X + m[1] * Y + m[2]) / z - 0.5, (m[3] * X + m[4] * Y + m[5]) / z - 0.5, &od, (y * W + x) * 4)
        }
    }
    return PixelBuffer(width: W, height: H, data: od)
}

/// Straightens the band of `width` along a center line into a flat strip.
public func warpPath(_ source: PixelBuffer, pts: [Pt], width: Double) -> PixelBuffer {
    var cum = [0.0]
    for i in 1..<pts.count { cum.append(cum[i - 1] + len(sub(pts[i], pts[i - 1]))) }
    let L = cum[cum.count - 1]
    let k = min(1, warpMaxLong / L, warpMaxShort / width)
    let W = max(8, Int(jsRound(L * k)))
    let H = max(4, Int(jsRound(width * k)))
    let tan = pts.indices.map { i in norm(sub(pts[min(pts.count - 1, i + 1)], pts[max(0, i - 1)])) }
    var od = [UInt8](repeating: 0, count: W * H * 4)
    var seg = 0
    for x in 0..<W {
        let s = (Double(x) + 0.5) / Double(W) * L
        while seg < pts.count - 2 && cum[seg + 1] < s { seg += 1 }
        let denom = cum[seg + 1] - cum[seg]
        let t = clamp((s - cum[seg]) / (denom == 0 ? 1 : denom), 0, 1)
        let P = add(pts[seg], mul(sub(pts[seg + 1], pts[seg]), t))
        let n = perp(norm(add(mul(tan[seg], 1 - t), mul(tan[seg + 1], t))))
        for y in 0..<H {
            let v = ((Double(y) + 0.5) / Double(H) - 0.5) * width
            sampleInto(source, P.x + n.x * v - 0.5, P.y + n.y * v - 0.5, &od, (y * W + x) * 4)
        }
    }
    return PixelBuffer(width: W, height: H, data: od)
}
