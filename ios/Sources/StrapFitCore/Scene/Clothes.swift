// Port of the data and geometry parts of src/render/clothes.ts.
// The flannel/denim tile images are drawn by the app layer (the web app draws them procedurally).
import Foundation

public enum PatternId: String, Codable, CaseIterable, Sendable { case flannel, denim }

public enum Outfit: Codable, Hashable, Sendable {
    case solid(color: String)
    case pattern(PatternId)
}

public struct SolidPreset: Sendable {
    public let id: String
    public let color: String
}

/// SPEC 4-5: eight solid colors.
public let SOLID_PRESETS: [SolidPreset] = [
    SolidPreset(id: "black", color: "#1f1f21"),
    SolidPreset(id: "white", color: "#f1f0ec"),
    SolidPreset(id: "heather", color: "#9b9a98"),
    SolidPreset(id: "navy", color: "#1e2943"),
    SolidPreset(id: "indigo", color: "#304a6e"),
    SolidPreset(id: "olive", color: "#646238"),
    SolidPreset(id: "ecru", color: "#e6dcc6"),
    SolidPreset(id: "burgundy", color: "#6a1e2b"),
]
public let PATTERNS: [PatternId] = [.flannel, .denim]
public let DEFAULT_OUTFIT: Outfit = .solid(color: SOLID_PRESETS[0].color)

/// How wide one pattern tile is in real life (cm).
public let PATTERN_TILE_CM: [PatternId: Double] = [.flannel: 11, .denim: 4]

/// "#rrggbb" (case-insensitive).
public func isHexColor(_ v: String) -> Bool {
    guard v.count == 7, v.hasPrefix("#") else { return false }
    return v.dropFirst().allSatisfy { $0.isHexDigit }
}

/// Lighter clothes get weaker shading.
public func luminance(_ o: Outfit) -> Double {
    switch o {
    case .pattern: return 0.3
    case .solid(let color):
        guard let c = Color(hex: color) else { return 0 }
        return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255
    }
}

public func outfitPaint(_ o: Outfit) -> Paint {
    switch o {
    case .solid(let color): return .color(Color(hex: color) ?? Color(85, 85, 85))
    case .pattern(let p): return .pattern(p, tileCm: PATTERN_TILE_CM[p]!)
    }
}

private func shadeCommand(_ H: Double, _ o: Outfit, _ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double) -> DrawCommand {
    let dark = 0.18 + (1 - luminance(o)) * 0.1
    let g = Paint.linear(from: Pt(-0.15 * H, 0), to: Pt(0.15 * H, 0), stops: [
        GradientStop(0, Color(0, 0, 0, dark + 0.08)),
        GradientStop(0.45, Color(255, 255, 255, 0.05)),
        GradientStop(1, Color(0, 0, 0, dark + 0.12)),
    ])
    return .fill(.rect(x0: x0, y0: y0, x1: x1, y1: y1), g)
}

private func edgeColor(_ o: Outfit) -> Color { luminance(o) > 0.6 ? Color(0, 0, 0, 0.22) : Color(0, 0, 0, 0.4) }

/// Shirt torso part (above the torso, below the arms) for the vector mannequin.
public func shirtBodyCommands(_ b: Body, _ o: Outfit) -> [DrawCommand] {
    let H = b.H, s = b.s
    func X(_ r: Double) -> Double { r * H }
    let hemY = b.y(0.485)
    let nx = X(s.neck * 1.22)
    let neckTop = b.y(0.846), neckLow = b.y(0.824)
    let ctrl = Pt(0, neckLow - (neckTop - neckLow) * 0.9)
    var cover = Path()
    cover.move(Pt(-H, hemY))
    cover.line(Pt(H, hemY))
    cover.line(Pt(H, b.y(0.95)))
    cover.line(Pt(nx, b.y(0.95)))
    cover.line(Pt(nx, neckTop))
    cover.quad(ctrl, Pt(-nx, neckTop))
    cover.line(Pt(-nx, b.y(0.95)))
    cover.line(Pt(-H, b.y(0.95)))
    cover.close()
    var neck = Path()
    neck.move(Pt(nx, neckTop))
    neck.quad(ctrl, Pt(-nx, neckTop))
    let hem = Path.polyline([Pt(-H, hemY - 0.15), Pt(H, hemY - 0.15)])
    let inner: [DrawCommand] = [
        .fill(.rect(x0: -H, y0: b.y(0.95), x1: H, y1: hemY), outfitPaint(o)),
        shadeCommand(H, o, -H, H, b.y(0.95), hemY),
    ]
    return [.clip(Path.smooth(torsoAndLegs(b), closed: true), [
        .clip(cover, inner),
        .stroke(neck, .color(edgeColor(o)), StrokeStyle(width: 0.9)),
        .stroke(hem, .color(edgeColor(o)), StrokeStyle(width: 0.35)),
    ])]
}

/// Short sleeves (over the arms) for the vector mannequin.
public func sleeveCommands(_ b: Body, _ o: Outfit) -> [DrawCommand] {
    let H = b.H
    var out: [DrawCommand] = []
    for side in [1, -1] {
        let sd = Double(side)
        let inner = sd * 0.09 * H, outer = sd * 0.16 * H
        let endIn = b.y(0.708), endOut = b.y(0.718)
        let quad = Path.polyline([Pt(inner, b.y(0.9)), Pt(outer, b.y(0.9)), Pt(outer, endOut), Pt(inner, endIn)], closed: true)
        let y0 = b.y(0.9)
        out.append(.clip(Path.smooth(arm(b, side: side), closed: true), [
            .clip(quad, [
                .fill(.rect(x0: -H, y0: y0, x1: H, y1: endOut + 1), outfitPaint(o)),
                shadeCommand(H, o, -H, H, y0, endOut + 1),
            ]),
            .stroke(Path.polyline([Pt(inner, endIn), Pt(outer, endOut)]), .color(edgeColor(o)), StrokeStyle(width: 0.4)),
        ]))
    }
    return out
}
