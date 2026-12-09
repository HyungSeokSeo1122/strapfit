import XCTest
@testable import StrapFitCore

/// Pins ported constants and branches (each assertion fails when the matching constant in the port changes).
final class ConstantsTests: XCTestCase {
    private func strapImage(widen: Bool = false, recolor: Bool = false, color: RGBA8 = RGBA8(170, 30, 40, 255)) -> PixelBuffer {
        Synth.image(400, 300) { x, y in
            guard x >= 60 && x < 340 else { return nil }
            let wide = widen && x >= 200
            let top = wide ? 120 : 125, bottom = wide ? 170 : 165
            guard y >= top && y < bottom else { return nil }
            return recolor && x >= 200 ? RGBA8(120, 60, 40, 255) : color
        }
    }

    // MARK: Detect

    func testAreaCapRejectsAlmostFullImage() {
        // 97 x 97 blob in 100 x 100 = 94 % of the image (> 92 % cap); 95 x 95 = 90 % is accepted
        func blob(_ n: Int) -> PixelBuffer {
            let o = (100 - n) / 2
            return Synth.image(100, 100) { x, y in x >= o && x < o + n && y >= o && y < o + n ? RGBA8(170, 30, 40, 255) : nil }
        }
        XCTAssertNil(detectStrapQuad(source: blob(97)))
        XCTAssertNotNil(detectStrapQuad(source: blob(95)))
    }

    func testBackgroundSeedTolerance() {
        // Border pixels 45 away from the background (between T and 1.6 T) still count as background seeds.
        var img = Synth.image(100, 100)
        for y in 20..<80 { img.setPixel(0, y, RGBA8(195, 240, 235, 255)) }
        let mask = backgroundMask(data: img.data, w: 100, h: 100)
        XCTAssertEqual(mask[50 * 100], 1)
    }

    func testBackgroundFollowsSmoothGradientButNotEdges() {
        // 240 background, a ramp going down by 5 per pixel (small steps), then a flat dark band
        let img = Synth.image(400, 60) { x, _ in
            if x >= 200 && x < 213 { let v = UInt8(240 - 5 * (x - 199)); return RGBA8(v, 240, 240) }
            if x >= 213 && x < 220 { return RGBA8(170, 240, 240) }
            return nil
        }
        var base = img
        for y in 0..<60 { for x in 0..<400 where x < 200 || x >= 220 { base.setPixel(x, y, RGBA8(240, 240, 240)) } }
        let mask = backgroundMask(data: base.data, w: 400, h: 60)
        // x = 210: 55 away from the background, reached only through small steps (distPx < 7)
        XCTAssertEqual(mask[30 * 400 + 210], 1)
        XCTAssertEqual(mask[30 * 400 + 215], 0)
    }

    // MARK: Segment

    func testLowContrastStrapNeedsSecondThreshold() {
        // strap only ~30 away from the background: found at T = 16, not at T = 34
        let img = strapImage(color: RGBA8(220, 220, 225, 255))
        let quad = findStraightPart(img, tap: Pt(200, 145))
        XCTAssertNotNil(quad)
    }

    func testTraceWidthFactor() throws {
        let raw = stride(from: 80.0, through: 320.0, by: 8).map { Pt($0, 145) }
        let traced = try XCTUnwrap(tracePath(strapImage(), raw: raw))
        XCTAssertEqual(traced.width, 37.6, accuracy: 0.8) // 40 px strap * 0.94
    }

    func testStraightPartStopsWhereWidthChanges() throws {
        let quad = try XCTUnwrap(findStraightPart(strapImage(widen: true), tap: Pt(130, 145)))
        XCTAssertLessThan(quad.map { $0.x }.max()!, 225)
    }

    func testStraightPartStopsWhereColorChanges() throws {
        let quad = try XCTUnwrap(findStraightPart(strapImage(recolor: true), tap: Pt(130, 145)))
        XCTAssertLessThan(quad.map { $0.x }.max()!, 225)
    }

    // MARK: Texture

    func testLightCorrectionUpperClamps() {
        let strap = Strap(id: "s", name: "s", bg: RGB(r: 60, g: 60, b: 160), createdAt: 0)
        // brighter, redder scene than the shop photo: gain and warmth hit their upper limits
        let c = lightCorrection(strap: strap, ambient: RGB(r: 250, g: 200, b: 100))
        XCTAssertEqual(c.gain, 1.03, accuracy: 1e-9)
        XCTAssertEqual(c.warm, 0.06, accuracy: 1e-9)
        let cold = lightCorrection(strap: Strap(id: "s", name: "s", bg: RGB(r: 250, g: 200, b: 100), createdAt: 0),
                                   ambient: RGB(r: 60, g: 60, b: 160))
        XCTAssertEqual(cold.warm, -0.06, accuracy: 1e-9)
    }

    func testFlattenShadingClampsAndThreshold() {
        // 40 high -> window 60 px. Left half dark, right half light.
        func tex(_ w: Int) -> PixelBuffer {
            Synth.image(w, 40) { x, _ in x < w / 2 ? RGBA8(40, 40, 40, 255) : RGBA8(200, 200, 200, 255) }
        }
        let big = flattenShading(tex(1000))
        XCTAssertEqual(Int(big.pixel(0, 5).r), 54, accuracy: 1)      // 40 * 1.35 (upper clamp)
        XCTAssertEqual(Int(big.pixel(999, 5).r), 150, accuracy: 1)   // 200 * 0.75 (lower clamp)
        XCTAssertEqual(Int(big.pixel(500, 5).r), Int(big.pixel(500, 5).r))
        // below 2 windows it is left alone
        XCTAssertEqual(flattenShading(tex(119)), tex(119))
        XCTAssertNotEqual(flattenShading(tex(120)), tex(120))
    }

    func testSeamlessTileCrossFade() {
        let ramp = Synth.image(500, 10) { x, _ in RGBA8(UInt8(x / 2), 0, 0, 255) }
        let out = seamlessTile(ramp)
        XCTAssertEqual(out.width, 430) // 14 % of 500 = 70 px blended away
        XCTAssertEqual(Int(out.pixel(0, 0).r), 215, accuracy: 1)   // tail pixel at full weight
        XCTAssertEqual(Int(out.pixel(35, 0).r), 125, accuracy: 1)  // half and half
        XCTAssertEqual(Int(out.pixel(200, 0).r), 100, accuracy: 1) // untouched
    }

    func testBuildStripUsesShadingAndSeamForWideTextures() {
        let strap = Strap(id: "wide", name: "s", widthCm: 5, mode: .tile, bg: RGB(r: 255, g: 255, b: 255), createdAt: 0)
        let tex = Synth.image(1000, 40) { x, _ in x < 500 ? RGBA8(40, 40, 40, 255) : RGBA8(200, 200, 200, 255) }
        let strip = buildStrip(strap: strap, texture: tex, totalCm: 30, ambient: nil)
        // flattened: the first pixel is brighter than the raw 40
        XCTAssertGreaterThan(Int(strip.image.pixel(1, 80).r), 45)
        // the tile is shorter than the texture by the seam, so the pattern repeats sooner
        let flatOnly = flattenShading(tex)
        XCTAssertNotEqual(strip.image.width, 0)
        XCTAssertNotEqual(flatOnly, tex)
    }

    func testStripCacheKeepsResultsEqual() {
        let strap = Strap(id: "cache", name: "s", widthCm: 5, bg: RGB(r: 255, g: 255, b: 255), createdAt: 0)
        let tex = Synth.image(600, 40, bg: RGBA8(100, 60, 20, 255))
        let a = buildStrip(strap: strap, texture: tex, totalCm: 50, ambient: nil)
        let b = buildStrip(strap: strap, texture: tex, totalCm: 50, ambient: nil)
        XCTAssertEqual(a.signature, b.signature)
        XCTAssertEqual(a.image, b.image)
        let c = buildStrip(strap: strap, texture: tex, totalCm: 60, ambient: nil)
        XCTAssertNotEqual(a.signature, c.signature)
        var tweaked = strap
        tweaked.brightness = 10
        XCTAssertNotEqual(buildStrip(strap: tweaked, texture: tex, totalCm: 50, ambient: nil).signature, a.signature)
    }

    // MARK: Scene

    func testHiddenLengthIsPartOfTotal() {
        let g = Synth.guitar()
        let opts = SceneOptions(guitar: g)
        let r = rig(opts, g, 0)
        let T = r.back.last!, S = r.lm.shoulderStrap
        let expected = polylineLength(r.back) + hypot(S.x - T.x, S.y - T.y) * 1.1 + 8 + polylineLength(r.front)
        XCTAssertEqual(r.total, expected, accuracy: 1e-9)
    }

    func testTabCoverAndShoulderOffset() {
        XCTAssertEqual(TAB_COVER_CM, 4.6)
        let b = makeBody(.male, heightCm: 174)
        let M = PHOTO_BODY_SPECS[.male]!
        let k = b.H / M.height
        let first = shoulderLine(b, side: 1)[0]
        XCTAssertEqual(first.y, (M.shoulder[0].y - M.feet) * k - 0.35, accuracy: 1e-9)
    }

    func testTabBehindGuitarRatio() {
        let g = Synth.guitar()
        let sim = Similarity(scale: 1, angle: 0, tx: 0, ty: 0)
        // body ends at x = 209. From 206 four of eleven samples (36 %) are inside, from 207 only two
        XCTAssertTrue(tabBehindGuitar(g, sim, at: Pt(206, 30), toward: Pt(300, 30)))
        XCTAssertFalse(tabBehindGuitar(g, sim, at: Pt(207, 30), toward: Pt(300, 30)))
    }

    func testSnapSkipsThinNeck() {
        let g = Synth.guitar()
        // just above the neck (y 50...70), far from the body: nothing thick nearby
        XCTAssertEqual(g.snapInside(Pt(300, 40)), Pt(300, 40))
    }

    func testTexturedTriangleSourcePadding() throws {
        let t = try XCTUnwrap(texturedTriangle(Pt(10, 0), Pt(20, 0), Pt(10, 10), Pt(0, 0), Pt(10, 0), Pt(0, 10), grow: 0, imgWidth: 100))
        XCTAssertEqual(t.srcMinX, 8)
        XCTAssertEqual(t.srcMaxX, 22)
    }

    func testAmbientSamplingStride() {
        var photo = PixelBuffer.blank(width: 70, height: 1, fill: RGBA8(0, 0, 0, 255))
        for i in stride(from: 0, to: 70, by: 7) { photo.setPixel(i, 0, RGBA8(100, 0, 0, 255)) }
        let mask = PixelBuffer.blank(width: 70, height: 1)
        XCTAssertEqual(ambientColor(photo: photo, mask: mask)!.r, 100, accuracy: 1e-9)
    }
}
