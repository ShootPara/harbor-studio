// Additive animation tracks (docs/runtime-spec.md §6) through play(mix:), setTrackAdditive and setTrackAlpha.
// SPDX-License-Identifier: MIT
import Foundation
import OpenBone
import XCTest

final class AdditiveTracksTests: XCTestCase {
    // layers: hip > torso > arm; walk keys hip x, torso and arm rotation; breathe keys torso rotation and scaleY,
    // arm rotation and the chest colour; recoil keys torso rotation, hip x and the arm's inherit mode.
    func load() throws -> OpenBoneDocument {
        try OpenBoneDocument(contentsOf: repoRoot.appendingPathComponent("conformance/fixtures/layers.obone"))
    }

    func world(_ inst: OpenBoneInstance) -> [Double] {
        inst.bones.flatMap { b in [b.world.a, b.world.b, b.world.c, b.world.d, b.world.tx, b.world.ty] }
    }

    func run(_ doc: OpenBoneDocument, _ t: Double, _ setup: (OpenBoneInstance) throws -> Void) throws -> OpenBoneInstance {
        let inst = try OpenBoneInstance(document: doc)
        try setup(inst)
        inst.advance(0)
        inst.advance(t)
        return inst
    }

    func assertClose(_ a: [Double], _ b: [Double], _ eps: Double = 1e-6, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(a.count, b.count, file: file, line: line)
        for (x, y) in zip(a, b) { XCTAssertEqual(x, y, accuracy: eps, file: file, line: line) }
    }

    func testOverNothingPosesLikeTheAnimationAlone() throws {
        let doc = try load()
        let additive = try run(doc, 0.3) { i in
            try i.play("breathe", mix: 0)
            try i.setTrackAdditive(0, true)
        }
        let alone = try run(doc, 0.3) { i in try i.play("breathe", mix: 0) }
        assertClose(world(additive), world(alone))
    }

    func testAddsOnTopOfTheTrackBelowAndAlphaScalesIt() throws {
        let doc = try load()
        let walk = try run(doc, 0.4) { i in try i.play("walk", mix: 0) }
        func layered(additive: Bool, alpha: Double) throws -> OpenBoneInstance {
            try run(doc, 0.4) { i in
                try i.play("walk", mix: 0)
                try i.play("breathe", track: 1, mix: 0)
                try i.setTrackAdditive(1, additive)
                try i.setTrackAlpha(1, alpha)
            }
        }
        let replaced = try layered(additive: false, alpha: 1)
        let added = try layered(additive: true, alpha: 1)
        XCTAssertNotEqual(world(added), world(replaced))
        XCTAssertNotEqual(world(added), world(walk))
        // At alpha 0 the additive track does nothing.
        assertClose(world(try layered(additive: true, alpha: 0)), world(walk))
    }

    func testKeptByPlaybackState() throws {
        let doc = try load()
        let a = try run(doc, 0.7) { i in
            try i.play("walk", mix: 0)
            try i.play("breathe", track: 1, mix: 0)
            try i.setTrackAdditive(1, true)
        }
        let saved = try a.saveState()
        XCTAssertTrue(saved.contains("\"additive\":true"))
        let b = try OpenBoneInstance(document: doc)
        try b.restoreState(saved)
        for _ in 0 ..< 30 {
            a.advance(1.0 / 60)
            b.advance(1.0 / 60)
        }
        XCTAssertEqual(world(b), world(a))
    }

    func testEmptyTrackThrows() throws {
        let inst = try OpenBoneInstance(document: try load())
        XCTAssertThrowsError(try inst.setTrackAdditive(3, true))
        XCTAssertThrowsError(try inst.setTrackAlpha(3, 0.5))
    }
}
