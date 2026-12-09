// Port of src/strap/detect.ts: finds the strap outline in a shop capture by flood-filling the background.
import Foundation

public let detectAnalysisPx = 640

public struct IntBox: Hashable, Sendable {
    public var x0: Int, y0: Int, x1: Int, y1: Int
    public init(x0: Int, y0: Int, x1: Int, y1: Int) {
        self.x0 = x0
        self.y0 = y0
        self.x1 = x1
        self.y1 = y1
    }
}

public struct DetectBox: Hashable, Sendable {
    public var x: Double, y: Double, w: Double, h: Double
    public init(x: Double, y: Double, w: Double, h: Double) {
        self.x = x
        self.y = y
        self.w = w
        self.h = h
    }
}

/// Downscaled copy used for analysis. `k` is the scale from source to analysis coordinates.
public struct AnalysisImage: Sendable {
    public var k: Double
    public var w: Int
    public var h: Int
    public var data: [UInt8]
}

public func analysisData(_ src: PixelBuffer, maxPx: Int = detectAnalysisPx) -> AnalysisImage {
    let k = min(1, Double(maxPx) / Double(max(src.width, src.height)))
    let w = max(1, Int(jsRound(Double(src.width) * k)))
    let h = max(1, Int(jsRound(Double(src.height) * k)))
    let r = src.resized(width: w, height: h)
    return AnalysisImage(k: k, w: w, h: h, data: r.data)
}

func median(_ a: [Double]) -> Double {
    if a.isEmpty { return 0 }
    let s = a.sorted()
    return s[s.count / 2]
}

/// Median color along the image border (the background).
public func borderColor(_ src: PixelBuffer) -> RGB {
    let a = analysisData(src)
    var rs: [Double] = [], gs: [Double] = [], bs: [Double] = []
    func push(_ x: Int, _ y: Int) {
        let i = (y * a.w + x) * 4
        rs.append(Double(a.data[i]))
        gs.append(Double(a.data[i + 1]))
        bs.append(Double(a.data[i + 2]))
    }
    for x in stride(from: 0, to: a.w, by: 2) {
        push(x, 0)
        push(x, a.h - 1)
    }
    for y in stride(from: 0, to: a.h, by: 2) {
        push(0, y)
        push(a.w - 1, y)
    }
    return RGB(r: median(rs), g: median(gs), b: median(bs))
}

func convexHull(_ pts: [Pt]) -> [Pt] {
    let p = pts.sorted { $0.x != $1.x ? $0.x < $1.x : $0.y < $1.y }
    if p.count < 3 { return p }
    func cross(_ o: Pt, _ a: Pt, _ b: Pt) -> Double { (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x) }
    var lower: [Pt] = []
    for q in p {
        while lower.count >= 2 && cross(lower[lower.count - 2], lower[lower.count - 1], q) <= 0 { lower.removeLast() }
        lower.append(q)
    }
    var upper: [Pt] = []
    for q in p.reversed() {
        while upper.count >= 2 && cross(upper[upper.count - 2], upper[upper.count - 1], q) <= 0 { upper.removeLast() }
        upper.append(q)
    }
    return Array(lower.dropLast()) + Array(upper.dropLast())
}

/// Smallest rotated rectangle around a convex hull.
func minAreaRect(_ hull: [Pt]) -> [Pt] {
    var best: [Pt] = []
    var bestArea = Double.infinity
    for i in 0..<hull.count {
        let a = hull[i], b = hull[(i + 1) % hull.count]
        let l = hypot(b.x - a.x, b.y - a.y)
        if l < 1e-6 { continue }
        let ux = (b.x - a.x) / l, uy = (b.y - a.y) / l
        var minU = Double.infinity, maxU = -Double.infinity, minV = Double.infinity, maxV = -Double.infinity
        for p in hull {
            let u = p.x * ux + p.y * uy
            let v = -p.x * uy + p.y * ux
            minU = min(minU, u)
            maxU = max(maxU, u)
            minV = min(minV, v)
            maxV = max(maxV, v)
        }
        let area = (maxU - minU) * (maxV - minV)
        if area < bestArea {
            bestArea = area
            func at(_ u: Double, _ v: Double) -> Pt { Pt(u * ux - v * uy, u * uy + v * ux) }
            best = [at(minU, minV), at(maxU, minV), at(maxU, maxV), at(minU, maxV)]
        }
    }
    return best
}

func polyArea(_ q: [Pt]) -> Double {
    var s = 0.0
    for i in 0..<q.count {
        let a = q[i], b = q[(i + 1) % q.count]
        s += a.x * b.y - b.x * a.y
    }
    return abs(s) / 2
}

/// Clockwise, starting from the point closest to the top-left.
public func orderQuad(_ q: [Pt]) -> [Pt] {
    let cx = q.reduce(0) { $0 + $1.x } / Double(q.count)
    let cy = q.reduce(0) { $0 + $1.y } / Double(q.count)
    let sorted = q.sorted { atan2($0.y - cy, $0.x - cx) < atan2($1.y - cy, $1.x - cx) }
    var start = 0
    var best = Double.infinity
    for (i, p) in sorted.enumerated() {
        let d = p.x + p.y
        if d < best {
            best = d
            start = i
        }
    }
    return Array(sorted[start...]) + Array(sorted[..<start])
}

/// Flood-fills the background from the border (or box border). Returns 1 for background cells.
public func backgroundMask(data: [UInt8], w: Int, h: Int, box: IntBox? = nil, T: Double = 34) -> [UInt8] {
    let N = w * h
    let bx0 = box?.x0 ?? 0, by0 = box?.y0 ?? 0, bx1 = box?.x1 ?? w - 1, by1 = box?.y1 ?? h - 1
    var seeds: [Int] = []
    for x in bx0...bx1 {
        seeds.append(by0 * w + x)
        seeds.append(by1 * w + x)
    }
    for y in by0...by1 {
        seeds.append(y * w + bx0)
        seeds.append(y * w + bx1)
    }
    let bgR = median(seeds.map { Double(data[$0 * 4]) })
    let bgG = median(seeds.map { Double(data[$0 * 4 + 1]) })
    let bgB = median(seeds.map { Double(data[$0 * 4 + 2]) })
    func distBg(_ i: Int) -> Double {
        hypot(hypot(Double(data[i * 4]) - bgR, Double(data[i * 4 + 1]) - bgG), Double(data[i * 4 + 2]) - bgB)
    }
    func distPx(_ i: Int, _ j: Int) -> Double {
        hypot(hypot(Double(data[i * 4]) - Double(data[j * 4]), Double(data[i * 4 + 1]) - Double(data[j * 4 + 1])),
              Double(data[i * 4 + 2]) - Double(data[j * 4 + 2]))
    }
    var isBg = [UInt8](repeating: 0, count: N)
    if box != nil {
        for y in 0..<h {
            for x in 0..<w where !(x >= bx0 && x <= bx1 && y >= by0 && y <= by1) { isBg[y * w + x] = 1 }
        }
    }
    var queue = [Int](repeating: 0, count: N)
    var qh = 0, qt = 0
    for s in seeds where isBg[s] == 0 && distBg(s) < T * 1.6 {
        isBg[s] = 1
        queue[qt] = s
        qt += 1
    }
    while qh < qt {
        let i = queue[qh]
        qh += 1
        let x = i % w, y = i / w
        let nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
        for j in nb {
            if j < 0 || isBg[j] != 0 { continue }
            let d = distBg(j)
            if d < T || (d < T * 2 && distPx(i, j) < 7) {
                isBg[j] = 1
                queue[qt] = j
                qt += 1
            }
        }
    }
    return isBg
}

/// Suggests four corners (original coordinates, clockwise) for the strap the user tapped or boxed. nil if not found.
public func detectStrapQuad(source: PixelBuffer, tap: Pt? = nil, box: DetectBox? = nil) -> [Pt]? {
    let a = analysisData(source)
    let k = a.k, w = a.w, h = a.h
    let N = w * h
    let bx0 = box.map { max(0, Int(($0.x * k).rounded(.down))) } ?? 0
    let by0 = box.map { max(0, Int(($0.y * k).rounded(.down))) } ?? 0
    let bx1 = box.map { min(w - 1, Int((($0.x + $0.w) * k).rounded(.up))) } ?? w - 1
    let by1 = box.map { min(h - 1, Int((($0.y + $0.h) * k).rounded(.up))) } ?? h - 1
    if bx1 - bx0 < 8 || by1 - by0 < 8 { return nil }

    let isBg = backgroundMask(data: a.data, w: w, h: h, box: box != nil ? IntBox(x0: bx0, y0: by0, x1: bx1, y1: by1) : nil)
    var queue = [Int](repeating: 0, count: N)
    var label = [Int](repeating: -1, count: N)
    func grow(_ start: Int, _ id: Int) -> Int {
        var qa = 0, qb = 0
        queue[qb] = start
        qb += 1
        label[start] = id
        while qa < qb {
            let i = queue[qa]
            qa += 1
            let x = i % w, y = i / w
            let nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
            for j in nb where j >= 0 && isBg[j] == 0 && label[j] < 0 {
                label[j] = id
                queue[qb] = j
                qb += 1
            }
        }
        return qb
    }

    var comp = -1
    if let tap {
        let tx = Int(jsRound(tap.x * k)), ty = Int(jsRound(tap.y * k))
        var bestD = Int.max, bestI = -1
        let R = 18
        for dy in -R...R {
            for dx in -R...R {
                let x = tx + dx, y = ty + dy
                if x < 0 || y < 0 || x >= w || y >= h { continue }
                let i = y * w + x
                if isBg[i] == 0 && dx * dx + dy * dy < bestD {
                    bestD = dx * dx + dy * dy
                    bestI = i
                }
            }
        }
        if bestI < 0 { return nil }
        _ = grow(bestI, 0)
        comp = 0
    } else {
        var id = 0, bestSize = 0
        for i in 0..<N where isBg[i] == 0 && label[i] < 0 {
            let size = grow(i, id)
            if size > bestSize {
                bestSize = size
                comp = id
            }
            id += 1
        }
        if comp < 0 { return nil }
    }

    var edge: [Pt] = []
    var area = 0
    for y in 0..<h {
        for x in 0..<w {
            let i = y * w + x
            if label[i] != comp { continue }
            area += 1
            if x == 0 || y == 0 || x == w - 1 || y == h - 1 || label[i - 1] != comp || label[i + 1] != comp || label[i - w] != comp || label[i + w] != comp {
                edge.append(Pt(Double(x) + 0.5, Double(y) + 0.5))
            }
        }
    }
    let total = (bx1 - bx0 + 1) * (by1 - by0 + 1)
    if area < 200 || Double(area) > Double(total) * 0.92 { return nil }
    let hull = convexHull(edge)
    if hull.count < 3 { return nil }
    let rect = minAreaRect(hull)
    if rect.isEmpty { return nil }

    let refined: [Pt] = rect.map { c in
        var best = hull[0]
        var bd = Double.infinity
        for p in hull {
            let d = (p.x - c.x) * (p.x - c.x) + (p.y - c.y) * (p.y - c.y)
            if d < bd {
                bd = d
                best = p
            }
        }
        return best
    }
    let quad = polyArea(refined) > polyArea(rect) * 0.8 ? refined : rect
    return orderQuad(quad.map { Pt($0.x / k, $0.y / k) })
}
