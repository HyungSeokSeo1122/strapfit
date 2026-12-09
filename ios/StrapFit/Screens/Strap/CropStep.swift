// Pick the pattern area: tap to auto-detect, drag the 4 corners, or trace the strap with a finger.
// Port of src/screens/strap/CropStep.tsx.
import SwiftUI
import StrapFitCore

struct CropStep: View {
    var source: PixelBuffer
    var sourceImage: CGImage
    @Binding var quad: [Pt]?
    @Binding var path: TracedPath?
    var notice: String?
    var onNext: () -> Void

    private enum Mode { case find, adjust, trace, traced }
    private enum Drag {
        case box(start: Pt, startScreen: CGPoint, cur: Pt)
        case corner(i: Int, cur: Pt)
        case trace(pts: [Pt])
    }

    private let accent = Theme.accent

    @StateObject private var zoom: PanZoom
    @State private var mode: Mode
    @State private var notFound = false
    @State private var traceFail = false
    @State private var found = false
    @State private var drag: Drag?
    @State private var probe: (screen: CGPoint, content: CGPoint)?
    @State private var version = 0
    @State private var analyzer: StrapAnalyzer?

    init(source: PixelBuffer, sourceImage: CGImage, quad: Binding<[Pt]?>, path: Binding<TracedPath?>, notice: String? = nil,
         onNext: @escaping () -> Void) {
        self.source = source
        self.sourceImage = sourceImage
        _quad = quad
        _path = path
        self.notice = notice
        self.onNext = onNext
        _zoom = StateObject(wrappedValue: PanZoom(content: CGSize(width: source.width, height: source.height)))
        _mode = State(initialValue: path.wrappedValue != nil ? .traced : quad.wrappedValue != nil ? .adjust : .find)
    }

    private var prompt: String {
        switch mode {
        case .find: return notice ?? tr("strap.crop.find")
        case .adjust: return notFound ? tr("strap.crop.notFound") : found ? tr("strap.crop.found") : tr("strap.crop.adjust")
        case .trace: return traceFail ? tr("strap.crop.traceFail") : tr("strap.crop.trace")
        case .traced: return tr("strap.crop.traced")
        }
    }

    private var canNext: Bool { (mode == .adjust && quad != nil) || (mode == .traced && path != nil) }

    var body: some View {
        VStack(spacing: 10) {
            Text(key: "strap.crop.heading").font(.title3.bold())
            Text(prompt).font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            PanZoomSurface(model: zoom, version: version, onTool: onTool) { gc, size, view in
                drawChecker(&gc, size: size)
                let img = gc.resolve(Image(decorative: sourceImage, scale: 1))
                drawContent(&gc, image: img, view: view)
                drawOverlay(&gc, size: size, view: view)
                if let pr = probe { drawLoupe(&gc, image: img, view: view, screen: pr.screen, content: pr.content, color: accent) }
            }
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
            HStack {
                Button { reset(.find) } label: { Text(key: "strap.crop.refind") }
                    .buttonStyle(SecondaryButtonStyle())
                    .opacity(mode == .find || mode == .adjust ? 1 : 0.6)
                Button { reset(.trace) } label: { Text(key: "strap.crop.traceBtn") }
                    .buttonStyle(SecondaryButtonStyle())
                    .opacity(mode == .trace || mode == .traced ? 1 : 0.6)
            }
            Button(action: onNext) { Text(key: "common.next") }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(!canNext)
        }
        .padding(.horizontal, 16)
        .foregroundStyle(Theme.text)
        .task { analyzer = StrapAnalyzer(source: source) }
    }

    // MARK: Drawing

    private func drawOverlay(_ gc: inout GraphicsContext, size: CGSize, view: PanZoom) {
        var shown = quad
        if let q = quad, case .corner(let i, let cur)? = drag {
            var n = q
            n[i] = cur
            shown = n
        }
        if mode == .adjust, let q = shown, q.count == 4 {
            let pts = q.map(view.toScreen)
            var dim = SwiftUI.Path(CGRect(origin: .zero, size: size))
            dim.move(to: pts[0])
            for i in stride(from: 3, through: 0, by: -1) { dim.addLine(to: pts[i]) }
            dim.closeSubpath()
            gc.fill(dim, with: .color(.black.opacity(0.45)), style: FillStyle(eoFill: true))
            var outline = SwiftUI.Path()
            outline.move(to: pts[0])
            pts.dropFirst().forEach { outline.addLine(to: $0) }
            outline.closeSubpath()
            gc.stroke(outline, with: .color(accent), lineWidth: 2)
            var minSide = CGFloat.infinity
            for i in 0..<4 { minSide = min(minSide, hypot(pts[(i + 1) % 4].x - pts[i].x, pts[(i + 1) % 4].y - pts[i].y)) }
            let rad = max(5, min(10, minSide / 4))
            for c in pts {
                let dot = SwiftUI.Path(ellipseIn: CGRect(x: c.x - rad, y: c.y - rad, width: rad * 2, height: rad * 2))
                gc.fill(dot, with: .color(.white.opacity(0.9)))
                gc.stroke(dot, with: .color(accent), lineWidth: 3)
            }
        }
        var tracing = false
        if case .trace? = drag { tracing = true }
        if mode == .traced, let p = path, !tracing {
            var line = SwiftUI.Path()
            for (i, c) in p.pts.map(view.toScreen).enumerated() { if i == 0 { line.move(to: c) } else { line.addLine(to: c) } }
            gc.drawLayer { layer in
                layer.fill(SwiftUI.Path(CGRect(origin: .zero, size: size)), with: .color(.black.opacity(0.45)))
                layer.stroke(line, with: .color(accent), style: SwiftUI.StrokeStyle(lineWidth: p.width * view.s + 4, lineCap: .butt, lineJoin: .round))
                layer.blendMode = .destinationOut
                layer.stroke(line, with: .color(.black), style: SwiftUI.StrokeStyle(lineWidth: p.width * view.s, lineCap: .butt, lineJoin: .round))
            }
        }
        if case .trace(let pts)? = drag {
            var line = SwiftUI.Path()
            for (i, c) in pts.map(view.toScreen).enumerated() { if i == 0 { line.move(to: c) } else { line.addLine(to: c) } }
            gc.stroke(line, with: .color(accent), style: SwiftUI.StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
        }
        if case .box(let start, _, let cur)? = drag {
            let a = view.toScreen(start), b = view.toScreen(cur)
            let r = CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(b.x - a.x), height: abs(b.y - a.y))
            gc.stroke(SwiftUI.Path(r), with: .color(accent), style: SwiftUI.StrokeStyle(lineWidth: 2, dash: [6, 4]))
        }
    }

    // MARK: Interaction

    private func defaultQuad(_ c: Pt) -> [Pt] {
        let m = Double(min(source.width, source.height))
        let hw = min(m * 0.2, Double(source.width) / 2), hh = min(m * 0.075, Double(source.height) / 2)
        let x = max(hw, min(Double(source.width) - hw, c.x)), y = max(hh, min(Double(source.height) - hh, c.y))
        return [Pt(x - hw, y - hh), Pt(x + hw, y - hh), Pt(x + hw, y + hh), Pt(x - hw, y + hh)]
    }

    private func reset(_ m: Mode) {
        quad = nil
        path = nil
        notFound = false
        traceFail = false
        found = false
        mode = m
        version += 1
    }

    private func onTool(_ phase: ToolPhase, _ p: CGPoint, _ screen: CGPoint) {
        let pt = Pt(Double(p.x), Double(p.y))
        if phase == .cancel {
            drag = nil
            probe = nil
            version += 1
            return
        }
        if phase == .start {
            switch mode {
            case .find:
                drag = .box(start: pt, startScreen: screen, cur: pt)
            case .adjust:
                if let q = quad {
                    let s = Double(zoom.s)
                    var best = -1
                    var bd = 36.0
                    for (i, c) in q.enumerated() {
                        let d = hypot(c.x - pt.x, c.y - pt.y) * s
                        if d < bd { bd = d; best = i }
                    }
                    drag = best >= 0 ? .corner(i: best, cur: pt) : .box(start: pt, startScreen: screen, cur: pt)
                }
            case .trace, .traced:
                drag = .trace(pts: [pt])
            }
        }
        guard let d = drag else { return }
        switch d {
        case .box(let s, let ss, _): drag = .box(start: s, startScreen: ss, cur: pt)
        case .corner(let i, _): drag = .corner(i: i, cur: pt)
        case .trace(var pts):
            if phase == .move { pts.append(pt) }
            drag = .trace(pts: pts)
        }
        var isBox = false
        if case .box = d { isBox = true }
        if isBox || phase == .end { probe = nil } else { probe = (screen, p) }

        if phase == .end {
            finish(d, at: pt, screen: screen)
            drag = nil
        }
        version += 1
    }

    private func finish(_ d: Drag, at pt: Pt, screen: CGPoint) {
        switch d {
        case .box(let start, let startScreen, _):
            let moved = hypot(screen.x - startScreen.x, screen.y - startScreen.y)
            var box: DetectBox?
            if moved >= 10 {
                box = DetectBox(x: min(start.x, pt.x), y: min(start.y, pt.y), w: abs(pt.x - start.x), h: abs(pt.y - start.y))
            }
            let a = analyzer ?? StrapAnalyzer(source: source)
            let q: [Pt]?
            if let box {
                q = detectStrapQuad(source: source, box: box)
            } else {
                q = a.findStraightPart(tap: start) ?? detectStrapQuad(source: source, tap: start)
            }
            quad = q ?? defaultQuad(box.map { Pt($0.x + $0.w / 2, $0.y + $0.h / 2) } ?? start)
            notFound = q == nil
            found = q != nil
            mode = .adjust
        case .corner(let i, _):
            if var q = quad {
                q[i] = pt
                quad = q
            }
        case .trace(let pts):
            let a = analyzer ?? StrapAnalyzer(source: source)
            let r = pts.count >= 2 ? a.tracePath(raw: pts) : nil
            path = r
            traceFail = r == nil
            mode = r != nil ? .traced : .trace
        }
    }
}
