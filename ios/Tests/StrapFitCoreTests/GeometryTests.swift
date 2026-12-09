import XCTest
@testable import StrapFitCore

final class GeometryTests: XCTestCase {
    func testVectorHelpers() {
        let a = Pt(3, 4), b = Pt(1, -2)
        XCTAssertEqual(add(a, b), Pt(4, 2))
        XCTAssertEqual(sub(a, b), Pt(2, 6))
        XCTAssertEqual(mul(a, 2), Pt(6, 8))
        XCTAssertEqual(dot(a, b), -5)
        XCTAssertEqual(len(a), 5, accuracy: 1e-12)
        XCTAssertEqual(len(norm(a)), 1, accuracy: 1e-12)
        XCTAssertEqual(norm(Pt.zero), Pt.zero)
        XCTAssertEqual(lerp(a, b, 0.5), Pt(2, 1))
        XCTAssertEqual(perp(Pt(1, 0)), Pt(-0.0, 1))
        XCTAssertEqual(dot(a, perp(a)), 0, accuracy: 1e-12)
    }

    func testApplySim() {
        let s = Similarity(scale: 2, angle: Double.pi / 2, tx: 10, ty: 5)
        let p = applySim(s, Pt(1, 0))
        XCTAssertEqual(p.x, 10, accuracy: 1e-9)
        XCTAssertEqual(p.y, 7, accuracy: 1e-9)
    }

    func testPrincipalAxisOfRotatedRectangle() throws {
        let img = Synth.rotatedRect(canvas: 400, 400, rw: 240, rh: 40, deg: 30)
        let axis = try XCTUnwrap(principalAxis(img))
        let expected = Pt(cos(30 * Double.pi / 180), sin(30 * Double.pi / 180))
        // direction sign is arbitrary
        XCTAssertEqual(abs(dot(axis.dir, expected)), 1, accuracy: 0.01)
        XCTAssertEqual(axis.center.x, 200, accuracy: 2)
        XCTAssertEqual(axis.center.y, 200, accuracy: 2)
        XCTAssertEqual(axis.lengthPx, 240, accuracy: 6)
        XCTAssertEqual(axis.maxP - axis.minP + 2, axis.lengthPx, accuracy: 1e-9)
    }

    func testPrincipalAxisNeedsEnoughPixels() {
        XCTAssertNil(principalAxis(PixelBuffer.blank(width: 20, height: 20)))
    }

    func testSmoothPathSegments() throws {
        let pts = [Pt(0, 0), Pt(10, 0), Pt(10, 10), Pt(0, 10)]
        let open = try XCTUnwrap(smoothPath(pts, closed: false))
        XCTAssertEqual(open.segments.count, 3)
        XCTAssertEqual(open.segments.last?.to, Pt(0, 10))
        let closed = try XCTUnwrap(smoothPath(pts, closed: true))
        XCTAssertEqual(closed.segments.count, 4)
        XCTAssertEqual(closed.segments.last?.to, Pt(0, 0))
        // first control point: p1 + (p2 - p0) / 6 with p0 clamped to p1 for open paths
        XCTAssertEqual(open.segments[0].c1.x, 0 + (10 - 0) / 6, accuracy: 1e-12)
        XCTAssertNil(smoothPath([Pt(0, 0)], closed: false))
    }

    func testQuadPointsAndLength() {
        let pts = quadPoints(Pt(0, 0), Pt(5, 0), Pt(10, 0), steps: 10)
        XCTAssertEqual(pts.count, 11)
        XCTAssertEqual(pts.first, Pt(0, 0))
        XCTAssertEqual(pts.last, Pt(10, 0))
        XCTAssertEqual(polylineLength(pts), 10, accuracy: 1e-9)
        XCTAssertEqual(polylineLength([Pt(0, 0)]), 0)
    }

    func testPixelBufferCropResize() throws {
        var img = PixelBuffer.blank(width: 10, height: 10, fill: RGBA8(0, 0, 0, 255))
        img.setPixel(5, 5, RGBA8(255, 0, 0, 255))
        let c = try XCTUnwrap(img.cropped(x: 4, y: 4, width: 3, height: 3))
        XCTAssertEqual(c.width, 3)
        XCTAssertEqual(c.pixel(1, 1), RGBA8(255, 0, 0, 255))
        XCTAssertNil(img.cropped(x: 20, y: 20, width: 3, height: 3))
        let big = img.resized(width: 20, height: 20)
        XCTAssertEqual(big.width, 20)
        let small = PixelBuffer.blank(width: 40, height: 40, fill: RGBA8(10, 20, 30, 255)).resized(width: 10, height: 10)
        XCTAssertEqual(small.pixel(3, 3), RGBA8(10, 20, 30, 255))
    }
}
