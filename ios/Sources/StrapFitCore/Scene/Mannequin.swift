// Port of src/render/mannequin.ts (geometry) and the geometric parts of photoBody.ts.
// Units are cm. x: right +, y: down +, origin: floor between the feet.
import Foundation

public enum Gender: String, Codable, CaseIterable, Sendable { case male, female }

public let DEFAULT_HEIGHT_CM: [Gender: Double] = [.male: 174, .female: 161]
public let HEIGHT_RANGE = (min: 150.0, max: 195.0)

/// Body proportions as ratios of height.
public struct BodyShape: Hashable, Sendable {
    public var neck, trap, shoulderTip, deltoid, chest, waist, hip, thigh, waistY: Double
}

let SHAPES: [Gender: BodyShape] = [
    .male: BodyShape(neck: 0.036, trap: 0.08, shoulderTip: 0.121, deltoid: 0.132, chest: 0.1, waist: 0.084, hip: 0.096, thigh: 0.094, waistY: 0.61),
    .female: BodyShape(neck: 0.031, trap: 0.07, shoulderTip: 0.106, deltoid: 0.116, chest: 0.094, waist: 0.074, hip: 0.106, thigh: 0.102, waistY: 0.62),
]

public struct Body: Sendable {
    public var H: Double
    public var gender: Gender
    public var s: BodyShape
    /// Height ratio from the floor -> y coordinate.
    public func y(_ ratio: Double) -> Double { -ratio * H }
}

public func makeBody(_ gender: Gender, heightCm: Double) -> Body {
    Body(H: heightCm, gender: gender, s: SHAPES[gender]!)
}

public struct Landmarks: Sendable {
    /// Over the shoulder (top of the trapezius) where the strap passes.
    public var shoulderStrap: Pt
    /// Waist side line on the lower pin side (where the strap goes behind the body).
    public var waistEdge: Pt
    public var waistY, hipY, chestY, shoulderY: Double
}

/// side: 1 right-handed, -1 left-handed (the shoulder the strap hangs on).
public func landmarks(_ b: Body, side: Int) -> Landmarks {
    let H = b.H, s = b.s
    let sd = Double(side)
    return Landmarks(
        shoulderStrap: b.gender == .male ? Pt(sd * 0.069 * H, b.y(0.846)) : Pt(sd * 0.064 * H, b.y(0.845)),
        waistEdge: Pt(-sd * s.waist * H, b.y(s.waistY - 0.015)),
        waistY: b.y(s.waistY), hipY: b.y(0.53), chestY: b.y(0.72), shoulderY: b.y(0.81))
}

func mirror(_ pts: [Pt]) -> [Pt] { pts.map { Pt(-$0.x, $0.y) } }

public func torsoAndLegs(_ b: Body) -> [Pt] {
    let H = b.H, s = b.s
    func X(_ r: Double) -> Double { r * H }
    let right: [Pt] = [
        Pt(X(s.neck), b.y(0.872)),
        Pt(X(s.neck * 1.05), b.y(0.838)),
        Pt(X(s.trap), b.y(0.826)),
        Pt(X(s.shoulderTip), b.y(0.806)),
        Pt(X(s.chest * 1.02), b.y(0.74)),
        Pt(X(s.chest * 0.98), b.y(0.69)),
        Pt(X(s.waist), b.y(s.waistY)),
        Pt(X(s.hip), b.y(0.53)),
        Pt(X(s.thigh), b.y(0.475)),
        Pt(X(s.thigh * 0.84), b.y(0.4)),
        Pt(X(0.058), b.y(0.285)),
        Pt(X(0.054), b.y(0.2)),
        Pt(X(0.035), b.y(0.05)),
        Pt(X(0.046), b.y(0.008)),
        Pt(X(0.04), b.y(0)),
        Pt(X(0.013), b.y(0)),
        Pt(X(0.016), b.y(0.05)),
        Pt(X(0.02), b.y(0.2)),
        Pt(X(0.021), b.y(0.285)),
        Pt(X(0.011), b.y(0.42)),
        Pt(X(0.003), b.y(0.468)),
    ]
    return right + mirror(right).reversed()
}

public func arm(_ b: Body, side: Int) -> [Pt] {
    let H = b.H, s = b.s
    let d = s.deltoid * H
    let pts: [Pt] = [
        Pt(s.shoulderTip * 0.88 * H, b.y(0.818)),
        Pt(d, b.y(0.79)),
        Pt(d * 1.0, b.y(0.73)),
        Pt(d * 0.98, b.y(0.62)),
        Pt(d * 0.95, b.y(0.49)),
        Pt(d * 0.97, b.y(0.445)),
        Pt(d * 0.88, b.y(0.39)),
        Pt(d * 0.77, b.y(0.425)),
        Pt(d * 0.77, b.y(0.49)),
        Pt(d * 0.79, b.y(0.62)),
        Pt(s.chest * 1.0 * H, b.y(0.735)),
    ]
    return side == 1 ? pts : mirror(pts)
}

private let SKIN = Color(hex: "#b8b3ad")!
private let SKIN_DARK = Color(hex: "#a29d97")!
private let LINE = Color(70, 66, 62, 0.35)

private func fillShape(_ pts: [Pt], _ H: Double, _ fill: Color) -> [DrawCommand] {
    let path = Path.smooth(pts, closed: true)
    let g = Paint.linear(from: Pt(-0.15 * H, 0), to: Pt(0.15 * H, 0),
                         stops: [GradientStop(0, fill.shaded(-14)), GradientStop(0.45, fill.shaded(6)), GradientStop(1, fill.shaded(-18))])
    return [.fill(path, g), .stroke(path, .color(LINE), StrokeStyle(width: 0.25))]
}

/// Vector fallback mannequin: torso, legs and head (no arms).
public func torsoCommands(_ b: Body) -> [DrawCommand] {
    let H = b.H
    var out = fillShape(torsoAndLegs(b), H, SKIN)
    let head = Path.ellipse(center: Pt(0, b.y(0.932)), rx: 0.047 * H, ry: 0.064 * H)
    let g = Paint.radial(c0: Pt(-0.015 * H, b.y(0.95)), r0: 0.01 * H, c1: Pt(0, b.y(0.932)), r1: 0.07 * H,
                         stops: [GradientStop(0, SKIN.shaded(10)), GradientStop(1, SKIN.shaded(-16))])
    out.append(.fill(head, g))
    out.append(.stroke(head, .color(LINE), StrokeStyle(width: 0.25)))
    return out
}

/// Both arms of the vector fallback mannequin.
public func armsCommands(_ b: Body) -> [DrawCommand] {
    fillShape(arm(b, side: 1), b.H, SKIN_DARK) + fillShape(arm(b, side: -1), b.H, SKIN_DARK)
}

// MARK: photo mannequin (assets live in the app bundle)

public struct PhotoBodySpec: Sendable {
    /// Measured in the image (px, 1x units): center x, sole y, height.
    public var cx, feet, height: Double
    /// Reference height (cm) that sets the cloth pattern scale.
    public var cm: Double
    /// Shoulder top line (px, neck -> shoulder tip). The strap goes behind the back here.
    public var shoulder: [Pt]
}

public let PHOTO_BODY_SPECS: [Gender: PhotoBodySpec] = [
    .male: PhotoBodySpec(cx: 232, feet: 1426, height: 1423, cm: 174,
                         shoulder: [Pt(250, 196), Pt(288, 200), Pt(300, 207), Pt(340, 227), Pt(380, 243), Pt(405, 262)]),
    .female: PhotoBodySpec(cx: 229.5, feet: 1439, height: 1435, cm: 161,
                           shoulder: [Pt(248, 196), Pt(279, 204), Pt(297, 215), Pt(319, 225), Pt(350, 235), Pt(371, 245), Pt(386, 265)]),
]

/// Rows of the photo mannequin image (1x units) that are repainted with the outfit.
public let PHOTO_SHIRT_HEIGHT = 700.0
/// Image file scale versus the 1x units above.
public let PHOTO_BODY_RES = 2.0

/// Shoulder top line in scene cm for the given side.
public func shoulderLine(_ b: Body, side: Int) -> [Pt] {
    let M = PHOTO_BODY_SPECS[b.gender]!
    let k = b.H / M.height
    return M.shoulder.map { Pt(Double(side) * ($0.x - M.cx) * k, ($0.y - M.feet) * k - 0.35) }
}

public func photoBodyPlacement(_ b: Body, outfit: Outfit?) -> PhotoBodyPlacement {
    let M = PHOTO_BODY_SPECS[b.gender]!
    let k = b.H / M.height
    return PhotoBodyPlacement(gender: b.gender, outfit: outfit, scale: k, tx: -M.cx * k, ty: -M.feet * k)
}
