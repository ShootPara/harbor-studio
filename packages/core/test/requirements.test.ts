import { describe, expect, it } from "vitest";
import { DocumentStore, createDocument, deserialize, featuresUsed, parseDocument, serialize, serializeBinary } from "../src/index.ts";

describe("runtime version check", () => {
  it("writes version 1 until a newer feature is used, then version 2 with what it requires", () => {
    const s = new DocumentStore(createDocument("r"));
    s.apply("addBone", { name: "b" });
    s.apply("addSlot", { name: "s", bone: "b" });
    expect(JSON.parse(serialize(s.doc))).toMatchObject({ version: 1 });
    expect(JSON.parse(serialize(s.doc)).requires).toBeUndefined();
    s.apply("addBoundingBox", { slot: "s", radius: 10 });
    const written = JSON.parse(serialize(s.doc));
    expect(written).toMatchObject({ version: 2, requires: ["boundingCircles"] });
    expect(featuresUsed(s.doc)).toEqual(["boundingCircles"]);
    // Both formats load back.
    expect(deserialize(serialize(s.doc)).skeleton.skins[0]).toEqual(s.doc.skeleton.skins[0]);
    expect(parseDocument(serializeBinary(s.doc)).requires).toEqual(["boundingCircles"]);
  });

  it("refuses files that need what this runtime lacks, naming it", () => {
    const d = JSON.parse(serialize(createDocument("x")));
    expect(() => deserialize(JSON.stringify({ ...d, version: 2, requires: ["boundingCircles", "hologramSlots"] }))).toThrow(/too old for this file: it uses hologramSlots\. Update/);
    expect(() => deserialize(JSON.stringify({ ...d, version: 3 }))).toThrow(/format version 3; it reads up to 2/);
  });
});
