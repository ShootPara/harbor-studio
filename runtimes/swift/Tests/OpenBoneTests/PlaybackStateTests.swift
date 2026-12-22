// Playback state (docs/runtime-spec.md §13: saveState / restoreState / clone) and atlas per skin.
// SPDX-License-Identifier: MIT
import Foundation
import OpenBone
import XCTest

final class PlaybackStateTests: XCTestCase {
    /// Bone world matrices and draw-list vertices: equal means the same frame.
    func frame(_ inst: OpenBoneInstance) -> [Double] {
        var out: [Double] = []
        for i in 0 ..< inst.boneCount {
            if let b = inst.bone(at: i) {
                let m = b.world
                out += [m.a, m.b, m.c, m.d, m.tx, m.ty]
            }
        }
        for it in inst.drawList().items { out += [Double(it.vertices.count)] + it.vertices.map(Double.init) }
        return out
    }

    func testRestoreAndCloneGiveTheSameFrames() throws {
        for (path, machine) in [("conformance/fixtures/dynamics.obone", nil), ("examples/windswept.obone", "scene")] as [(String, String?)] {
            let doc = try OpenBoneDocument(contentsOf: repoRoot.appendingPathComponent(path))
            let a = try OpenBoneInstance(document: doc, scripts: false)
            if let machine { try a.useStateMachine(machine) } else { try a.play(doc.animations[0].name) }
            a.setTransform(x: 12.5)
            a.advance(0)
            for _ in 0 ..< 40 { a.advance(1.0 / 60) }
            let saved = try a.saveState()
            let b = try OpenBoneInstance(document: doc, scripts: false)
            try b.restoreState(saved)
            XCTAssertEqual(frame(b), frame(a), path)
            // JSON round trip: the restored instance saves the same snapshot.
            XCTAssertEqual(try b.saveState(), saved, path)
            let c = try a.clone()
            for i in 0 ..< 60 {
                a.advance(1.0 / 60)
                b.advance(1.0 / 60)
                c.advance(1.0 / 60)
                let want = frame(a)
                guard frame(b) == want, frame(c) == want else { return XCTFail("\(path): frame \(i) after restore differs") }
            }
        }
    }

    func testRejectsOtherFormatsAndNewerVersions() throws {
        let doc = try OpenBoneDocument(contentsOf: repoRoot.appendingPathComponent("conformance/fixtures/dynamics.obone"))
        let inst = try OpenBoneInstance(document: doc, scripts: false)
        XCTAssertThrowsError(try inst.restoreState(#"{"format":"openbone-playback","version":2,"skeleton":{}}"#)) {
            XCTAssertTrue("\($0)".contains("needs a newer runtime"), "\($0)")
        }
        XCTAssertThrowsError(try inst.restoreState(#"{"format":"x","version":1,"skeleton":{}}"#)) {
            XCTAssertTrue("\($0)".contains("Not an OpenBone playback state"), "\($0)")
        }
    }

    func testAtlasPagesForSkins() throws {
        let json = #"{"format":"openbone","version":1,"name":"a","width":10,"height":10,"images":[],"#
            + #""skeleton":{"bones":[],"slots":[],"skins":[{"id":"sk_d","name":"default","attachments":{}},"#
            + #"{"id":"sk_r","name":"red","attachments":{}},{"id":"sk_b","name":"blue","attachments":{}}]},"animations":[],"stateMachines":[],"#
            + #""atlas":{"perSkin":true,"pages":[{"id":"p0","name":"1","src":"a.png","width":8,"height":8},"#
            + #"{"id":"p1","name":"2","src":"b.png","width":8,"height":8,"skin":"sk_r"},"#
            + #"{"id":"p2","name":"3","src":"c.png","width":8,"height":8,"skin":"sk_b"}],"regions":[]}}"#
        let doc = try OpenBoneDocument(data: Data(json.utf8))
        XCTAssertEqual(doc.textures.filter(\.isAtlasPage).map(\.skin), [nil, "sk_r", "sk_b"])
        XCTAssertEqual(doc.atlasPages(forSkins: []).map(\.id), ["p0"])
        XCTAssertEqual(doc.atlasPages(forSkins: [nil, "nope", "default"]).map(\.id), ["p0"])
        XCTAssertEqual(doc.atlasPages(forSkins: ["blue"]).map(\.id), ["p0", "p2"])
        XCTAssertEqual(doc.atlasPages(forSkins: ["sk_b", "red"]).map(\.id), ["p0", "p1", "p2"])
    }
}
