// Automatic background removal + erase/restore brush. Port of src/screens/setup/CutoutStep.tsx.
import SwiftUI
import StrapFitCore

struct CutoutStep: View {
    @ObservedObject var editor: MaskEditor
    var remover: any BackgroundRemover = VisionBackgroundRemover()
    var photoImage: CGImage
    var onNext: () -> Void

    private enum Status { case idle, working, error }
    private enum Tool: Hashable { case erase, restore }

    @StateObject private var zoom: PanZoom
    @State private var status: Status = .idle
    @State private var tool: Tool = .erase
    /// Brush radius in screen points.
    @State private var brush: Double = 22
    /// Edge softness 0...100.
    @State private var soft: Double = 0
    @State private var cursor: CGPoint?
    @State private var last: Pt?
    @State private var started = false

    init(editor: MaskEditor, photoImage: CGImage, onNext: @escaping () -> Void) {
        self.editor = editor
        self.photoImage = photoImage
        self.onNext = onNext
        _zoom = StateObject(wrappedValue: PanZoom(content: CGSize(width: editor.width, height: editor.height)))
    }

    private var resultOnly: Binding<Bool> {
        Binding(get: { editor.resultOnly }, set: { editor.setResultOnly($0) })
    }

    var body: some View {
        VStack(spacing: 10) {
            Text(key: "setup.cutout.heading").font(.title3.bold())
            Text(key: status == .working ? "setup.cutout.working" : "setup.cutout.hint")
                .font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
            ZStack {
                PanZoomSurface(model: zoom, version: editor.revision, onTool: onTool) { gc, size, view in
                    drawChecker(&gc, size: size)
                    if let cg = editor.image {
                        drawContent(&gc, image: gc.resolve(Image(decorative: cg, scale: 1)), view: view)
                    }
                    if let c = cursor, editor.hasMask {
                        let r = CGFloat(brush)
                        gc.stroke(SwiftUI.Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: r * 2, height: r * 2)),
                                  with: .color(tool == .erase ? .red : .green), lineWidth: 2)
                    }
                }
                if status == .working {
                    ProgressView().controlSize(.large).padding(24).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
                }
            }
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))

            if status == .error {
                ErrorText(text: "\(tr("setup.cutout.error")). \(tx("cutout.autoFail"))")
                HStack {
                    Button { Task { await runAuto() } } label: { Text(key: "common.retry") }.buttonStyle(SecondaryButtonStyle())
                    Button { editor.keepAll(); status = .idle } label: { Text(key: "setup.cutout.skipAuto") }.buttonStyle(SecondaryButtonStyle())
                }
            }

            VStack(spacing: 8) {
                Picker("", selection: $tool) {
                    Text(key: "setup.cutout.erase").tag(Tool.erase)
                    Text(key: "setup.cutout.restore").tag(Tool.restore)
                }
                .pickerStyle(.segmented)
                HStack {
                    Text(key: "setup.cutout.brushSize").font(.caption).frame(width: 90, alignment: .leading)
                    Slider(value: $brush, in: 8...60)
                }
                HStack {
                    Text(key: "setup.cutout.brushSoft").font(.caption).frame(width: 90, alignment: .leading)
                    Slider(value: $soft, in: 0...100, step: 1)
                    Text("\(Int(soft))").font(.caption.monospacedDigit()).frame(width: 30)
                }
                HStack {
                    Button { editor.undo() } label: { Label(tr("setup.cutout.undo"), systemImage: "arrow.uturn.backward") }
                        .buttonStyle(SecondaryButtonStyle())
                        .disabled(!editor.canUndo)
                    Toggle(tr("setup.cutout.resultOnly"), isOn: resultOnly).font(.footnote)
                }
                Button(action: onNext) { Text(key: "common.next") }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!editor.hasMask || status != .idle)
            }
            .disabled(status == .working)
        }
        .padding(.horizontal, 16)
        .foregroundStyle(Theme.text)
        .task {
            guard !started else { return }
            started = true
            if !editor.hasMask { await runAuto() }
        }
    }

    private func runAuto() async {
        status = .working
        do {
            let maskImage = try await remover.mask(for: photoImage)
            guard let buf = ImageBridge.pixelBuffer(from: maskImage) else { throw CutoutError.imageCreationFailed }
            editor.setMask(from: buf)
            status = .idle
        } catch {
            status = .error
        }
    }

    private func onTool(_ phase: ToolPhase, _ p: CGPoint, _ screen: CGPoint) {
        guard editor.hasMask, status == .idle else { return }
        let pt = Pt(Double(p.x), Double(p.y))
        let radius = brush / Double(zoom.s)
        switch phase {
        case .start:
            editor.beginStroke()
            last = pt
            editor.paint(from: pt, to: pt, radius: radius, soft: soft, erase: tool == .erase)
            cursor = screen
        case .move:
            if let l = last {
                editor.paint(from: l, to: pt, radius: radius, soft: soft, erase: tool == .erase)
                last = pt
            }
            cursor = screen
        case .end:
            editor.endStroke()
            last = nil
            cursor = nil
        case .cancel:
            editor.cancelStroke()
            last = nil
            cursor = nil
        }
    }
}
