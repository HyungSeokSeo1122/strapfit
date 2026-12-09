import XCTest
@testable import StrapFitCore

final class StrapTests: XCTestCase {
    /// 400x300 light background with a red horizontal strap from (60,120) to (340,170).
    private func strapImage() -> PixelBuffer {
        Synth.image(400, 300) { x, y in
            x >= 60 && x < 340 && y >= 120 && y < 170 ? RGBA8(170, 30, 40, 255) : nil
        }
    }

    func testOrderQuadClockwiseFromTopLeft() {
        let shuffled = [Pt(100, 80), Pt(0, 0), Pt(0, 80), Pt(100, 0)]
        let q = orderQuad(shuffled)
        XCTAssertEqual(q[0], Pt(0, 0))
        // clockwise on screen (y down): right, then down-right, then down-left
        XCTAssertEqual(q[1], Pt(100, 0))
        XCTAssertEqual(q[2], Pt(100, 80))
        XCTAssertEqual(q[3], Pt(0, 80))
    }

    func testBackgroundMaskMarksBackground() {
        let img = strapImage()
        let mask = backgroundMask(data: img.data, w: img.width, h: img.height)
        XCTAssertEqual(mask[0], 1)
        XCTAssertEqual(mask[150 * img.width + 200], 0)
        XCTAssertEqual(mask[10 * img.width + 10], 1)
    }

    func testBorderColor() {
        let c = borderColor(strapImage())
        XCTAssertEqual(c.r, 240, accuracy: 1)
        XCTAssertEqual(c.b, 235, accuracy: 1)
    }

    func testDetectStrapQuadFindsRectangle() throws {
        let quad = try XCTUnwrap(detectStrapQuad(source: strapImage()))
        XCTAssertEqual(quad.count, 4)
        let xs = quad.map { $0.x }, ys = quad.map { $0.y }
        XCTAssertEqual(xs.min()!, 60, accuracy: 4)
        XCTAssertEqual(xs.max()!, 340, accuracy: 4)
        XCTAssertEqual(ys.min()!, 120, accuracy: 4)
        XCTAssertEqual(ys.max()!, 170, accuracy: 4)
        // starts at top-left
        XCTAssertLessThan(quad[0].x, 100)
        XCTAssertLessThan(quad[0].y, 140)
    }

    func testDetectStrapQuadWithTap() throws {
        let quad = try XCTUnwrap(detectStrapQuad(source: strapImage(), tap: Pt(200, 145)))
        XCTAssertEqual(quad.map { $0.x }.max()!, 340, accuracy: 4)
        // tap far from the strap still finds the nearest blob within 18 analysis px only
        XCTAssertNil(detectStrapQuad(source: strapImage(), tap: Pt(200, 20)))
    }

    func testDetectReturnsNilForBlankImage() {
        XCTAssertNil(detectStrapQuad(source: Synth.image(200, 200)))
    }

    func testWarpQuadAxisAlignedKeepsSizeAndColor() {
        let img = strapImage()
        let quad = [Pt(60, 120), Pt(340, 120), Pt(340, 170), Pt(60, 170)]
        let out = warpQuad(img, quad: quad)
        XCTAssertEqual(out.width, 280)
        XCTAssertEqual(out.height, 50)
        let mid = out.pixel(140, 25)
        XCTAssertEqual(Int(mid.r), 170, accuracy: 2)
        XCTAssertEqual(Int(mid.g), 30, accuracy: 2)
        XCTAssertEqual(mid.a, 255)
    }

    func testWarpQuadRotatesLongSideToHorizontal() {
        let img = strapImage()
        // same strap given starting from another corner order
        let quad = [Pt(340, 120), Pt(340, 170), Pt(60, 170), Pt(60, 120)]
        let out = warpQuad(img, quad: quad)
        XCTAssertGreaterThan(out.width, out.height)
    }

    func testWarpPathStraightensLine() {
        let img = strapImage()
        let pts = stride(from: 70.0, through: 330.0, by: 10).map { Pt($0, 145) }
        let out = warpPath(img, pts: pts, width: 40)
        XCTAssertEqual(out.width, 260)
        XCTAssertEqual(out.height, 40)
        XCTAssertEqual(Int(out.pixel(100, 20).r), 170, accuracy: 2)
    }

    func testFindStraightPart() throws {
        let quad = try XCTUnwrap(findStraightPart(strapImage(), tap: Pt(200, 145)))
        XCTAssertEqual(quad.count, 4)
        let ys = quad.map { $0.y }
        // inside the strap with a small inset
        XCTAssertGreaterThan(ys.min()!, 118)
        XCTAssertLessThan(ys.max()!, 172)
        let xs = quad.map { $0.x }
        XCTAssertGreaterThan(xs.max()! - xs.min()!, 150)
    }

    func testTracePath() throws {
        let raw = stride(from: 80.0, through: 320.0, by: 8).map { Pt($0, 150) }
        let traced = try XCTUnwrap(tracePath(strapImage(), raw: raw))
        XCTAssertEqual(traced.width, 50 * 0.94, accuracy: 4)
        // snapped to the center of the strap (y = 145)
        let mid = traced.pts[traced.pts.count / 2]
        XCTAssertEqual(mid.y, 145, accuracy: 2.5)
    }

    func testLightCorrectionClampsAndAppliesTweaks() {
        var strap = Strap(id: "s", name: "s", bg: RGB(r: 250, g: 250, b: 250), createdAt: 0)
        let dark = RGB(r: 60, g: 60, b: 60)
        var c = lightCorrection(strap: strap, ambient: dark)
        XCTAssertEqual(c.gain, 0.82, accuracy: 1e-9)
        XCTAssertEqual(lightCorrection(strap: strap, ambient: nil).gain, 1, accuracy: 1e-9)
        strap.brightness = 30
        strap.warmth = 30
        c = lightCorrection(strap: strap, ambient: nil)
        XCTAssertEqual(c.gain, 1.3, accuracy: 1e-9)
        XCTAssertEqual(c.warm, 0.1, accuracy: 1e-9)
    }

    func testBuildStripSizeForBothModes() {
        var strap = Strap(id: "s", name: "s", widthCm: 5, mode: .tile, bg: RGB(r: 255, g: 255, b: 255), createdAt: 0)
        let tex = Synth.image(400, 40, bg: RGBA8(100, 50, 20, 255))
        let tiled = buildStrip(strap: strap, texture: tex, totalCm: 120, ambient: nil)
        XCTAssertEqual(tiled.image.height, 160)
        XCTAssertEqual(tiled.pxPerCm, 32, accuracy: 1e-9)
        XCTAssertEqual(tiled.image.width, 3840)
        strap.mode = .stretch
        let stretched = buildStrip(strap: strap, texture: tex, totalCm: 120, ambient: nil)
        XCTAssertEqual(stretched.image.width, 3840)
        XCTAssertEqual(stretched.image.pixel(1000, 80).r, 100)
        // very long straps are capped
        let huge = buildStrip(strap: strap, texture: tex, totalCm: 1000, ambient: nil)
        XCTAssertEqual(huge.image.width, 8192)
    }
}
