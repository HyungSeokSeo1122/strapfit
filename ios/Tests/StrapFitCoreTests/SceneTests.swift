import XCTest
@testable import StrapFitCore

final class SceneTests: XCTestCase {
    func testMannequinConstants() {
        XCTAssertEqual(DEFAULT_HEIGHT_CM[.male], 174)
        XCTAssertEqual(DEFAULT_HEIGHT_CM[.female], 161)
        XCTAssertEqual(HEIGHT_RANGE.min, 150)
        XCTAssertEqual(HEIGHT_RANGE.max, 195)
        XCTAssertEqual(NECK_ANGLE_DEG, 24)
        XCTAssertEqual(DEFAULT_WIDTH_CM, 5)
        XCTAssertEqual(STRAP_WIDTHS, [5, 6, 7.5])
        XCTAssertEqual(GuitarKind.bass.defaultLengthCm, 115)
        XCTAssertEqual(SOLID_PRESETS.count, 8)
    }

    func testBodyOutline() {
        let b = makeBody(.male, heightCm: 174)
        let outline = torsoAndLegs(b)
        XCTAssertEqual(outline.count, 42)
        XCTAssertEqual(b.y(1), -174)
        let lm = landmarks(b, side: 1)
        XCTAssertGreaterThan(lm.shoulderStrap.x, 0)
        XCTAssertLessThan(landmarks(b, side: -1).shoulderStrap.x, 0)
        // arms are mirrored for the other side
        XCTAssertEqual(arm(b, side: -1)[0].x, -arm(b, side: 1)[0].x)
    }

    func testOutfitHelpers() {
        XCTAssertTrue(isHexColor("#a1B2c3"))
        XCTAssertFalse(isHexColor("a1b2c3"))
        XCTAssertFalse(isHexColor("#12345"))
        XCTAssertFalse(isHexColor("#12345g"))
        XCTAssertEqual(luminance(.solid(color: "#ffffff")), 1, accuracy: 1e-9)
        XCTAssertEqual(luminance(.solid(color: "#000000")), 0, accuracy: 1e-9)
        XCTAssertEqual(luminance(.pattern(.denim)), 0.3)
    }

    func testSnapInsideMovesOutsidePointIn() {
        let g = Synth.guitar()
        // (5, 60) is just left of the body (body starts at x = 10)
        let out = Pt(5, 60)
        XCTAssertFalse(g.solid(5, 60))
        let snapped = g.snapInside(out)
        XCTAssertNotEqual(snapped, out)
        XCTAssertTrue(g.solid(Int(snapped.x.rounded()), Int(snapped.y.rounded())))
        // a point already inside stays
        XCTAssertEqual(g.snapInside(Pt(100, 60)), Pt(100, 60))
    }

    func testPlaceGuitarNeckAngleAndHandedness() {
        let g = Synth.guitar()
        let body = makeBody(.male, heightCm: 174)
        for side in [1, -1] {
            let pl = placeGuitar(g, body, side: side)
            let body0 = pl.alongAxis(0), head = pl.alongAxis(1)
            let v = sub(head, body0)
            // the neck points to the player's side and rises at 24 degrees
            XCTAssertEqual(v.x > 0, side == 1)
            XCTAssertLessThan(v.y, 0)
            let angle = atan2(-v.y, abs(v.x)) * 180 / Double.pi
            XCTAssertEqual(angle, NECK_ANGLE_DEG, accuracy: 0.01)
            XCTAssertEqual(pl.headDir.x > 0, side == 1)
            // the guitar is scaled to its real length
            XCTAssertEqual(len(v), g.guitar.lengthCm * (g.guitar.axis.maxP - g.guitar.axis.minP) / g.guitar.axis.lengthPx, accuracy: 0.01)
        }
    }

    func testPlaceGuitarDropMovesDown() {
        let g = Synth.guitar()
        let body = makeBody(.male, heightCm: 174)
        let a = placeGuitar(g, body, side: 1, drop: 0)
        let b = placeGuitar(g, body, side: 1, drop: 10)
        XCTAssertEqual(b.pinBottom.y - a.pinBottom.y, 10, accuracy: 1e-9)
        XCTAssertEqual(b.pinBottom.x, a.pinBottom.x, accuracy: 1e-9)
    }

    func testStrapLengthRangeAndSolve() throws {
        let g = Synth.guitar()
        let opts = SceneOptions(guitar: g)
        let r = try XCTUnwrap(strapLengthRange(opts))
        XCTAssertLessThan(r.min, r.def)
        XCTAssertLessThan(r.def, r.max)
        XCTAssertNil(strapLengthRange(SceneOptions()))
        // asking for a length gives that total in the plan
        var o2 = opts
        o2.strapLengthCm = (r.min + r.max) / 2
        let plan = makeScenePlan(o2, worldPerPx: 0.1)
        XCTAssertEqual(try XCTUnwrap(plan.strapTotalCm), (r.min + r.max) / 2, accuracy: 0.3)
    }

    func testFitCameraKeepsSceneInside() {
        let g = Synth.guitar()
        for lefty in [false, true] {
            let opts = SceneOptions(guitar: g, leftHanded: lefty)
            let cam = fitCamera(opts, width: 400, height: 800)
            XCTAssertGreaterThan(cam.scale, 0)
            XCTAssertEqual(cam.ox, 200)
            let body = makeBody(opts.gender, heightCm: opts.heightCm)
            // head top and feet are on screen
            let top = cam.scale * body.y(1.0) + cam.oy
            let feet = cam.oy
            XCTAssertGreaterThanOrEqual(top, 0)
            XCTAssertLessThanOrEqual(feet, 800)
            // the guitar cutout corners are on screen
            let pl = placeGuitar(g, body, side: opts.side)
            for c in [Pt(0, 0), Pt(400, 0), Pt(0, 120), Pt(400, 120)] {
                let p = applySim(pl.sim, c)
                let sx = cam.scale * p.x + cam.ox
                XCTAssertGreaterThanOrEqual(sx, 0)
                XCTAssertLessThanOrEqual(sx, 400)
            }
        }
    }

    func testFitCameraUpperFraming() {
        var opts = SceneOptions(guitar: Synth.guitar())
        opts.framing = .upper
        let cam = fitCamera(opts, width: 300, height: 300)
        let body = makeBody(.male, heightCm: 174)
        XCTAssertEqual(cam.scale * body.y(1.005) + cam.oy, 0, accuracy: 20)
        XCTAssertGreaterThan(cam.scale, 0)
    }

    func testScenePlanWithoutGuitar() {
        let plan = makeScenePlan(SceneOptions(usePhotoBody: true), worldPerPx: 0.1)
        XCTAssertEqual(plan.commands.count, 1)
        if case .photoBody(let p) = plan.commands[0] {
            XCTAssertEqual(p.gender, .male)
        } else {
            XCTFail("expected a photo body command")
        }
        let vector = makeScenePlan(SceneOptions(outfit: DEFAULT_OUTFIT, usePhotoBody: false), worldPerPx: 0.1)
        XCTAssertGreaterThan(vector.commands.count, 4)
    }

    func testScenePlanWithStrapHasTexturedBandAndGuitar() throws {
        let g = Synth.guitar()
        let strap = Strap(id: "s", name: "s", bg: RGB(r: 240, g: 240, b: 235), createdAt: 0)
        let tex = Synth.image(300, 40, bg: RGBA8(100, 50, 20, 255))
        let opts = SceneOptions(guitar: g, strap: strap, strapTexture: tex)
        let plan = makeScenePlan(opts, worldPerPx: 0.1)
        XCTAssertNotNil(plan.strip)
        func flatten(_ c: [DrawCommand]) -> [DrawCommand] {
            c.flatMap { cmd -> [DrawCommand] in
                if case .clip(_, let inner) = cmd { return [cmd] + flatten(inner) }
                return [cmd]
            }
        }
        let all = flatten(plan.commands)
        XCTAssertTrue(all.contains { if case .texturedTriangles(let t) = $0 { return !t.isEmpty }; return false })
        XCTAssertTrue(all.contains { if case .guitar = $0 { return true }; return false })
        // without texture the strap falls back to a solid band
        let solid = makeScenePlan(SceneOptions(guitar: g), worldPerPx: 0.1)
        XCTAssertNil(solid.strip)
    }

    func testHeadstockMountUsesLace() {
        let g = Synth.guitar(pinTop: Pt(380, 60), mount: .headstock)
        let plan = makeScenePlan(SceneOptions(guitar: g), worldPerPx: 0.1)
        XCTAssertGreaterThan(plan.commands.count, 10)
    }

    func testCumulativeAndBandEdges() {
        let pts = [Pt(0, 0), Pt(3, 4), Pt(3, 14)]
        XCTAssertEqual(cumulative(pts), [0, 5, 15])
        XCTAssertEqual(cumulative(pts, start: 15, dir: -1), [15, 10, 0])
        let e = bandEdges([Pt(0, 0), Pt(10, 0)], width: 4)
        XCTAssertEqual(e.left[0].y, 2, accuracy: 1e-9)
        XCTAssertEqual(e.right[0].y, -2, accuracy: 1e-9)
    }

    func testTrimStart() {
        let pts = [Pt(0, 0), Pt(10, 0), Pt(20, 0)]
        let r = trimStart(pts, [0, 10, 20], 5)
        XCTAssertEqual(r.pts.first, Pt(5, 0))
        XCTAssertEqual(r.s.first, 5)
        XCTAssertTrue(trimStart(pts, [0, 10, 20], 50).pts.isEmpty)
    }

    func testBuildCutoutAndMakeGuitar() throws {
        let photo = Synth.image(300, 200)
        let mask = Synth.rotatedRect(canvas: 300, 200, rw: 200, rh: 30, deg: 0)
        let cut = try XCTUnwrap(buildCutout(photo: photo, mask: mask))
        XCTAssertEqual(cut.cutout.width, cut.bounds.w + 8)
        XCTAssertEqual(cut.cutout.pixel(cut.cutout.width / 2, cut.cutout.height / 2).a, 255)
        XCTAssertNotNil(cut.ambient)
        let pins = PinPair(bottom: Pt(60, 100), top: Pt(240, 100))
        let g = makeGuitar(name: "G", kind: .electric, mount: .pins, cut: cut, pins: pins, lengthCm: 100)
        XCTAssertEqual(g.pinBottom.x, 60 - cut.offset.x)
        XCTAssertNil(buildCutout(photo: photo, mask: PixelBuffer.blank(width: 300, height: 200)))
    }

    func testCodableRoundTrips() throws {
        let g = Synth.guitar().guitar
        let gd = try JSONEncoder().encode(g)
        XCTAssertEqual(try JSONDecoder().decode(Guitar.self, from: gd), g)

        var strap = Strap(id: "s", name: "Strap", price: "20", url: "https://example.com", widthCm: 7.5, mode: .stretch,
                          quad: [Pt(0, 0), Pt(1, 0), Pt(1, 1), Pt(0, 1)], path: TracedPath(pts: [Pt(0, 0), Pt(5, 5)], width: 9),
                          bg: RGB(r: 1, g: 2, b: 3), brightness: -10, warmth: 5, createdAt: 123)
        let sd = try JSONEncoder().encode(strap)
        XCTAssertEqual(try JSONDecoder().decode(Strap.self, from: sd), strap)
        XCTAssertTrue(String(decoding: sd, as: UTF8.self).contains("\"stretch\""))
        strap.mode = .tile
        XCTAssertTrue(String(decoding: try JSONEncoder().encode(strap), as: UTF8.self).contains("\"repeat\""))

        for o in [Outfit.solid(color: "#112233"), .pattern(.flannel)] {
            let d = try JSONEncoder().encode(o)
            XCTAssertEqual(try JSONDecoder().decode(Outfit.self, from: d), o)
        }
        let s = Similarity(scale: 1, angle: 2, tx: 3, ty: 4)
        XCTAssertEqual(try JSONDecoder().decode(Similarity.self, from: JSONEncoder().encode(s)), s)
    }
}
