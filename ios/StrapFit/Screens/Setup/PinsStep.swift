// Tap the two strap pin positions. Port of src/screens/setup/PinsStep.tsx.
// Order does not matter: the point closer to the body (wider end of the long axis) becomes the bottom pin.
import SwiftUI
import StrapFitCore

struct PinSet: Equatable {
    var bottom: Pt?
    var top: Pt?
}

/// Unit vector along the long axis pointing at the body end, and the axis center. nil when it cannot be measured.
func bodyDirection(_ cutout: PixelBuffer) -> (center: Pt, dir: Pt)? {
    guard let ax = principalAxis(cutout) else { return nil }
    // Compare the area of the two end quarters: the wider end is the body.
    let band = (ax.maxP - ax.minP) * 0.25
    var low = 0, high = 0
    for y in stride(from: 0, to: cutout.height, by: 2) {
        for x in stride(from: 0, to: cutout.width, by: 2) where cutout.alpha(x, y) > 128 {
            let p = (Double(x) - ax.center.x) * ax.dir.x + (Double(y) - ax.center.y) * ax.dir.y
            if p < ax.minP + band { low += 1 } else if p > ax.maxP - band { high += 1 }
        }
    }
    let k = high >= low ? 1.0 : -1.0
    return (ax.center, Pt(ax.dir.x * k, ax.dir.y * k))
}

struct PinsStep: View {
    var cutout: PixelBuffer
    var mount: StrapMount
    @Binding var pins: PinSet
    /// Where the top pin ends up after snapping inside the guitar (cutout coordinates). nil when unknown.
    var snappedTop: Pt?
    var nextLabel: String?
    var busy = false
    var error: String?
    var onNext: () -> Void

    @StateObject private var zoom: PanZoom
    @State private var cgImage: CGImage?
    @State private var body_: (center: Pt, dir: Pt)?
    @State private var dragging: Which?
    @State private var probe: (screen: CGPoint, content: CGPoint)?
    @State private var version = 0

    private enum Which { case bottom, top }

    init(cutout: PixelBuffer, mount: StrapMount, pins: Binding<PinSet>, snappedTop: Pt?, nextLabel: String? = nil,
         busy: Bool = false, error: String? = nil, onNext: @escaping () -> Void) {
        self.cutout = cutout
        self.mount = mount
        _pins = pins
        self.snappedTop = snappedTop
        self.nextLabel = nextLabel
        self.busy = busy
        self.error = error
        self.onNext = onNext
        _zoom = StateObject(wrappedValue: PanZoom(content: CGSize(width: cutout.width, height: cutout.height)))
    }

    private var both: Bool { pins.bottom != nil && pins.top != nil }

    private var prompt: String {
        if pins.bottom == nil { return tr(mount == .headstock ? "setup.pins.firstHead" : "setup.pins.first") }
        if pins.top == nil { return tr("setup.pins.second") }
        return tr("setup.pins.adjust")
    }

    var body: some View {
        VStack(spacing: 10) {
            Text(key: "setup.pins.heading").font(.title3.bold())
            Text(prompt).font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            PanZoomSurface(model: zoom, version: version, onTool: onTool) { gc, size, view in
                drawChecker(&gc, size: size)
                guard let cg = cgImage else { return }
                let img = gc.resolve(Image(decorative: cg, scale: 1))
                drawContent(&gc, image: img, view: view)

                if mount == .pins, both, let snap = snappedTop, let top = pins.top, hypot(snap.x - top.x, snap.y - top.y) > 2 {
                    let c = view.toScreen(snap)
                    gc.stroke(SwiftUI.Path(ellipseIn: CGRect(x: c.x - 11, y: c.y - 11, width: 22, height: 22)), with: .color(.white),
                              style: SwiftUI.StrokeStyle(lineWidth: 2, dash: [4, 3]))
                }
                let shownBottom = dragging == .bottom && probe != nil ? Pt(Double(probe!.content.x), Double(probe!.content.y)) : pins.bottom
                let shownTop = dragging == .top && probe != nil ? Pt(Double(probe!.content.x), Double(probe!.content.y)) : pins.top
                marker(&gc, view, shownBottom, tr("setup.pins.labelBottom"), SwiftUI.Color(red: 0xe0 / 255, green: 0x70 / 255, blue: 0x3f / 255))
                marker(&gc, view, shownTop, tr(mount == .headstock ? "setup.pins.labelHead" : "setup.pins.labelTop"),
                       SwiftUI.Color(red: 0x3f / 255, green: 0x8f / 255, blue: 0xe0 / 255))
                if let pr = probe {
                    let color: SwiftUI.Color = !both ? SwiftUI.Color(white: 0.53) : dragging == .top ? SwiftUI.Color(red: 0x3f / 255, green: 0x8f / 255, blue: 0xe0 / 255)
                        : SwiftUI.Color(red: 0xe0 / 255, green: 0x70 / 255, blue: 0x3f / 255)
                    drawLoupe(&gc, image: img, view: view, screen: pr.screen, content: pr.content, color: color)
                }
            }
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
            if mount == .pins, both, let snap = snappedTop, let top = pins.top, hypot(snap.x - top.x, snap.y - top.y) > 2 {
                Text(tx("pins.snapHint")).font(.caption).foregroundStyle(Theme.muted)
            }
            HStack {
                Button { pins = PinSet(bottom: nil, top: nil); version += 1 } label: { Text(key: "setup.pins.reset") }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(pins.bottom == nil)
                Button(action: onNext) { Text(nextLabel ?? tr("common.next")) }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!both || busy)
            }
            if let error { ErrorText(text: error) }
        }
        .padding(.horizontal, 16)
        .foregroundStyle(Theme.text)
        .task {
            cgImage = ImageBridge.cgImage(from: cutout)
            body_ = bodyDirection(cutout)
        }
    }

    private func marker(_ gc: inout GraphicsContext, _ view: PanZoom, _ q: Pt?, _ label: String, _ color: SwiftUI.Color) {
        guard let q else { return }
        // Before both are set we do not know which is which: plain gray dot.
        let c = view.toScreen(q)
        let fill: SwiftUI.Color = both ? color : SwiftUI.Color(white: 0.53)
        let dot = SwiftUI.Path(ellipseIn: CGRect(x: c.x - 9, y: c.y - 9, width: 18, height: 18))
        gc.fill(dot, with: .color(fill))
        gc.stroke(dot, with: .color(.white), lineWidth: 2)
        if both {
            let text = Text(label).font(.system(size: 12, weight: .semibold))
            gc.draw(text.foregroundColor(.black.opacity(0.75)), at: CGPoint(x: c.x + 15, y: c.y + 5), anchor: .leading)
            gc.draw(text.foregroundColor(.white), at: CGPoint(x: c.x + 14, y: c.y + 4), anchor: .leading)
        }
    }

    /// With two points set, the one closer to the body becomes the bottom pin.
    private func sorted(_ p: PinSet) -> PinSet {
        guard let b = p.bottom, let t = p.top, let body = body_ else { return p }
        func proj(_ q: Pt) -> Double { (q.x - body.center.x) * body.dir.x + (q.y - body.center.y) * body.dir.y }
        return proj(b) >= proj(t) ? p : PinSet(bottom: t, top: b)
    }

    private func onTool(_ phase: ToolPhase, _ p: CGPoint, _ screen: CGPoint) {
        let pt = Pt(Double(p.x), Double(p.y))
        if phase == .start {
            // Near an existing point: move it. Otherwise place the missing one.
            let s = Double(zoom.s)
            func near(_ q: Pt?) -> Bool { q.map { hypot($0.x - pt.x, $0.y - pt.y) * s < 32 } ?? false }
            dragging = near(pins.top) ? .top : near(pins.bottom) ? .bottom : pins.bottom == nil ? .bottom : pins.top == nil ? .top : nil
        }
        guard let target = dragging else {
            probe = nil
            return
        }
        switch phase {
        case .cancel:
            probe = nil
            dragging = nil
        case .end:
            probe = nil
            dragging = nil
            var next = pins
            if target == .bottom { next.bottom = pt } else { next.top = pt }
            pins = sorted(next)
        default:
            probe = (screen, p)
        }
        version += 1
    }
}
