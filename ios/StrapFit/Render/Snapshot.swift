// Composes one or more scene renders into a shareable image. Port of src/lib/snapshot.ts.
// Made on device, never uploaded.
import UIKit

struct ShotCell {
    var image: UIImage
    /// Strap name and price (not shown when nil).
    var info: String?
}

struct ShotOptions {
    var showInfo: Bool = true
    var showAppName: Bool = true
}

enum Snapshot {
    static let appName = "StrapFit"
    /// config.ts BACKGROUND_COLOR
    static let background = UIColor(red: 0x1c / 255, green: 0x1b / 255, blue: 0x1a / 255, alpha: 1)
    private static let maxW: CGFloat = 2160
    private static let singleW: CGFloat = 1440

    static func compose(_ cells: [ShotCell], options o: ShotOptions) -> UIImage {
        let n = max(1, cells.count)
        let W = n == 1 ? singleW : maxW
        let pad = (W * 0.02).rounded()
        let cellW = (W - pad * CGFloat(n + 1)) / CGFloat(n)
        let aspect = cells.map { $0.image.size.height / max(1, $0.image.size.width) }.max() ?? 1
        let cellH = (cellW * aspect).rounded()
        let font = (max(26, min(64, cellW * 0.058))).rounded()
        let hasInfo = o.showInfo && cells.contains { ($0.info ?? "").isEmpty == false }
        let infoH = hasInfo ? (font * 2.2).rounded() : 0
        let H = pad * 2 + cellH + infoH

        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1
        fmt.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: W, height: H), format: fmt).image { r in
            background.setFill()
            r.cgContext.fill(CGRect(x: 0, y: 0, width: W, height: H))
            r.cgContext.interpolationQuality = .high

            for (i, c) in cells.enumerated() {
                let x = pad + CGFloat(i) * (cellW + pad)
                // Cells with a slightly different aspect are centered.
                let k = min(cellW / c.image.size.width, cellH / c.image.size.height)
                let dw = c.image.size.width * k, dh = c.image.size.height * k
                c.image.draw(in: CGRect(x: x + (cellW - dw) / 2, y: pad + (cellH - dh) / 2, width: dw, height: dh))
                if hasInfo, let info = c.info, !info.isEmpty {
                    let style = NSMutableParagraphStyle()
                    style.alignment = .center
                    style.lineBreakMode = .byTruncatingTail
                    let attrs: [NSAttributedString.Key: Any] = [
                        .font: UIFont.systemFont(ofSize: font, weight: .medium),
                        .foregroundColor: UIColor(red: 244 / 255, green: 239 / 255, blue: 232 / 255, alpha: 0.85),
                        .paragraphStyle: style,
                    ]
                    let h = UIFont.systemFont(ofSize: font, weight: .medium).lineHeight
                    (info as NSString).draw(in: CGRect(x: x, y: pad + cellH + (infoH - h) / 2, width: cellW, height: h), withAttributes: attrs)
                }
            }

            if o.showAppName {
                // Small and translucent in the corner.
                let f = max(24, W * 0.022).rounded()
                let style = NSMutableParagraphStyle()
                style.alignment = .right
                let attrs: [NSAttributedString.Key: Any] = [
                    .font: UIFont.systemFont(ofSize: f, weight: .bold),
                    .foregroundColor: UIColor(white: 1, alpha: 0.38),
                    .paragraphStyle: style,
                ]
                let h = UIFont.systemFont(ofSize: f, weight: .bold).lineHeight
                let right = W - pad * 1.2
                let bottom = pad + cellH - pad * 0.4
                (appName as NSString).draw(in: CGRect(x: right - 400, y: bottom - h, width: 400, height: h), withAttributes: attrs)
            }
        }
    }

    static func filename(_ date: Date = Date()) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        func p(_ n: Int?) -> String { String(format: "%02d", n ?? 0) }
        return "strapfit-\(c.year ?? 0)\(p(c.month))\(p(c.day))-\(p(c.hour))\(p(c.minute)).jpg"
    }
}
