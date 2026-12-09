// Pan/zoom surface with a one-finger tool callback. Port of src/ui/PanZoomCanvas.tsx and src/ui/zoom.ts.
// One finger = tool (paint, drag, tap). Two fingers = pan and pinch zoom.
import SwiftUI
import UIKit
import StrapFitCore

enum ToolPhase { case start, move, end, cancel }

/// View transform: screen = s * content + (tx, ty), in points.
@MainActor
final class PanZoom: ObservableObject {
    // Read from Canvas draw closures (nonisolated). Mutated only on the main actor.
    nonisolated(unsafe) private(set) var s: CGFloat = 1
    nonisolated(unsafe) private(set) var tx: CGFloat = 0
    nonisolated(unsafe) private(set) var ty: CGFloat = 0
    private(set) var viewSize: CGSize = .zero
    let content: CGSize
    let fitRect: CGRect
    private var fitScale: CGFloat = 1
    private let margin: CGFloat = 12

    init(content: CGSize, fitRect: CGRect? = nil) {
        self.content = content
        self.fitRect = fitRect ?? CGRect(origin: .zero, size: content)
    }

    /// Called from UIKit layout (not during a SwiftUI update).
    func layout(_ size: CGSize) {
        guard size != viewSize, size.width > 0, size.height > 0 else { return }
        viewSize = size
        reset()
    }

    func reset() {
        let fr = fitRect
        guard fr.width > 0, fr.height > 0 else { return }
        s = max(0.0001, min((viewSize.width - margin * 2) / fr.width, (viewSize.height - margin * 2) / fr.height))
        fitScale = s
        tx = (viewSize.width - fr.width * s) / 2 - fr.minX * s
        ty = (viewSize.height - fr.height * s) / 2 - fr.minY * s
        objectWillChange.send()
    }

    func toContent(_ p: CGPoint) -> CGPoint { CGPoint(x: (p.x - tx) / s, y: (p.y - ty) / s) }
    func toScreen(_ p: Pt) -> CGPoint { CGPoint(x: CGFloat(p.x) * s + tx, y: CGFloat(p.y) * s + ty) }

    func zoom(by factor: CGFloat, around c: CGPoint) {
        let ns = max(fitScale * 0.8, min(fitScale * 12, s * factor))
        let k = ns / s
        tx = c.x - (c.x - tx) * k
        ty = c.y - (c.y - ty) * k
        s = ns
        objectWillChange.send()
    }

    func pan(_ d: CGPoint) {
        tx += d.x
        ty += d.y
        objectWillChange.send()
    }
}

/// Checker background drawn in screen space.
func drawChecker(_ gc: inout GraphicsContext, size: CGSize) {
    gc.fill(SwiftUI.Path(CGRect(origin: .zero, size: size)), with: .color(SwiftUI.Color(white: 0.30)))
    let cell: CGFloat = 14
    var dark = SwiftUI.Path()
    var y: CGFloat = 0
    var row = 0
    while y < size.height {
        var x: CGFloat = row % 2 == 0 ? 0 : cell
        while x < size.width {
            dark.addRect(CGRect(x: x, y: y, width: cell, height: cell))
            x += cell * 2
        }
        y += cell
        row += 1
    }
    gc.fill(dark, with: .color(SwiftUI.Color(white: 0.24)))
}

/// Draws `image` (content coordinates 0..w, 0..h) under the view transform.
func drawContent(_ gc: inout GraphicsContext, image: GraphicsContext.ResolvedImage, view: PanZoom) {
    let r = CGRect(x: view.tx, y: view.ty, width: image.size.width * view.s, height: image.size.height * view.s)
    gc.draw(image, in: r)
}

/// Magnifier above the finger. Port of src/ui/loupe.ts.
func drawLoupe(_ gc: inout GraphicsContext, image: GraphicsContext.ResolvedImage, view: PanZoom,
               screen: CGPoint, content: CGPoint, color: SwiftUI.Color) {
    let R: CGFloat = 56, zoom: CGFloat = 3, offset: CGFloat = 96
    let cx = screen.x
    let cy = max(R + 8, screen.y - offset)
    let circle = SwiftUI.Path(ellipseIn: CGRect(x: cx - R, y: cy - R, width: R * 2, height: R * 2))
    gc.drawLayer { layer in
        layer.clip(to: circle)
        layer.fill(circle, with: .color(SwiftUI.Color(red: 0x2e / 255, green: 0x2c / 255, blue: 0x2a / 255)))
        let z = view.s * zoom
        layer.draw(image, in: CGRect(x: cx - content.x * z, y: cy - content.y * z, width: image.size.width * z, height: image.size.height * z))
    }
    gc.stroke(circle, with: .color(.white), lineWidth: 3)
    var cross = SwiftUI.Path()
    cross.move(to: CGPoint(x: cx - 10, y: cy))
    cross.addLine(to: CGPoint(x: cx + 10, y: cy))
    cross.move(to: CGPoint(x: cx, y: cy - 10))
    cross.addLine(to: CGPoint(x: cx, y: cy + 10))
    gc.stroke(cross, with: .color(color), lineWidth: 1.5)
}

/// Canvas + gesture layer. `draw` paints in screen points; `onTool` receives (phase, content point, screen point).
struct PanZoomSurface: View {
    @ObservedObject var model: PanZoom
    /// Changes whenever the caller's drawing state changes (forces a redraw).
    var version: Int = 0
    var onTool: ((ToolPhase, CGPoint, CGPoint) -> Void)?
    var draw: (inout GraphicsContext, CGSize, PanZoom) -> Void

    var body: some View {
        ZStack {
            Canvas { gc, size in
                _ = version
                draw(&gc, size, model)
            }
            GestureLayer(model: model, onTool: onTool)
        }
        .clipped()
    }
}

private struct GestureLayer: UIViewRepresentable {
    let model: PanZoom
    var onTool: ((ToolPhase, CGPoint, CGPoint) -> Void)?

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeUIView(context: Context) -> SizeReportingView {
        let v = SizeReportingView()
        v.backgroundColor = .clear
        v.isMultipleTouchEnabled = true
        let c = context.coordinator
        let tool = UILongPressGestureRecognizer(target: c, action: #selector(Coordinator.tool(_:)))
        tool.minimumPressDuration = 0
        tool.allowableMovement = .greatestFiniteMagnitude
        tool.numberOfTouchesRequired = 1
        tool.delegate = c
        let pinch = UIPinchGestureRecognizer(target: c, action: #selector(Coordinator.pinch(_:)))
        pinch.delegate = c
        let pan = UIPanGestureRecognizer(target: c, action: #selector(Coordinator.pan(_:)))
        pan.minimumNumberOfTouches = 2
        pan.maximumNumberOfTouches = 2
        pan.delegate = c
        [tool, pinch, pan].forEach(v.addGestureRecognizer)
        v.onSize = { [model] size in
            // Layout happens outside of SwiftUI's update pass, but publish on the next turn to be safe.
            DispatchQueue.main.async { model.layout(size) }
        }
        return v
    }

    func updateUIView(_ uiView: SizeReportingView, context: Context) {
        context.coordinator.onTool = onTool
    }

    final class SizeReportingView: UIView {
        var onSize: ((CGSize) -> Void)?
        override func layoutSubviews() {
            super.layoutSubviews()
            onSize?(bounds.size)
        }
    }

    @MainActor
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        let model: PanZoom
        var onTool: ((ToolPhase, CGPoint, CGPoint) -> Void)?
        private var toolActive = false
        private var lastScale: CGFloat = 1
        private var lastTranslation: CGPoint = .zero

        init(model: PanZoom) { self.model = model }

        nonisolated func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

        private func cancelTool(_ g: UIGestureRecognizer) {
            guard toolActive else { return }
            toolActive = false
            let screen = g.location(in: g.view)
            onTool?(.cancel, model.toContent(screen), screen)
        }

        @objc func tool(_ g: UILongPressGestureRecognizer) {
            let screen = g.location(in: g.view)
            let p = model.toContent(screen)
            switch g.state {
            case .began:
                toolActive = true
                onTool?(.start, p, screen)
            case .changed:
                if toolActive { onTool?(.move, p, screen) }
            case .ended:
                if toolActive { toolActive = false; onTool?(.end, p, screen) }
            case .cancelled, .failed:
                cancelTool(g)
            default:
                break
            }
        }

        @objc func pinch(_ g: UIPinchGestureRecognizer) {
            switch g.state {
            case .began:
                cancelTool(g)
                lastScale = 1
            case .changed:
                let f = g.scale / lastScale
                lastScale = g.scale
                if g.numberOfTouches >= 2 { model.zoom(by: f, around: g.location(in: g.view)) }
            default:
                break
            }
        }

        @objc func pan(_ g: UIPanGestureRecognizer) {
            switch g.state {
            case .began:
                cancelTool(g)
                lastTranslation = .zero
            case .changed:
                let t = g.translation(in: g.view)
                model.pan(CGPoint(x: t.x - lastTranslation.x, y: t.y - lastTranslation.y))
                lastTranslation = t
            default:
                break
            }
        }
    }
}
