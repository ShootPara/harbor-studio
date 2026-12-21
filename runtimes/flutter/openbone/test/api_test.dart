// Dart API checks beyond the conformance suite: metadata, inputs, events, binary documents, disposal.
// SPDX-License-Identifier: MIT
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:openbone/openbone_core.dart';

import 'conformance_test.dart' show repoRoot;

void main() {
  late OpenBoneDocument doc;
  setUp(() => doc = OpenBoneDocument.file('$repoRoot/conformance/fixtures/interactive.obone'));
  tearDown(() => doc.dispose());

  test('document metadata', () {
    expect(OpenBoneNative.version, isNotEmpty);
    expect(doc.width, greaterThan(0));
    expect(doc.stateMachines, isNotEmpty);
    expect(doc.stateMachines.first.inputs.map((i) => i.type), contains(OpenBoneInputType.trigger));
    expect(doc.artboardToSkeleton(doc.originX, doc.originY), (0.0, 0.0));
  });

  test('inputs, state changes and draw list', () {
    final inst = doc.createInstance();
    final changes = <OpenBoneStateChange>[];
    inst.stateChanges.listen(changes.add);
    inst.useStateMachine();
    final number = doc.stateMachines.first.inputs.firstWhere((i) => i.type == OpenBoneInputType.number);
    inst.setNumber(number.name, 0.5);
    expect(inst.getInput(number.name), 0.5);
    inst.advance(0);
    for (var i = 0; i < 30; i++) {
      inst.advance(1 / 60);
    }
    expect(changes, isNotEmpty);
    expect(inst.activeStates, isNotEmpty);
    final list = inst.drawList();
    expect(list.items, isNotEmpty);
    expect(list.items.first.vertices.length, list.items.first.uvs.length);
    expect(inst.slots.length, greaterThan(0));
    expect(inst.findSlot(inst.slots.last.name), inst.slots.length - 1);
    expect(inst.findSlot('no such slot'), -1);
    expect(() => inst.setNumber('no such input', 1), throwsA(isA<OpenBoneException>()));
    inst.dispose();
    expect(inst.isDisposed, isTrue);
    expect(() => inst.advance(0), throwsStateError);
    inst.dispose(); // idempotent
  });

  test('animation events', () {
    final t = OpenBoneDocument.file('$repoRoot/conformance/fixtures/transforms.obone');
    final inst = t.createInstance();
    final events = <OpenBoneEvent>[];
    inst.events.listen(events.add);
    inst.play(t.animations.first.name);
    inst.advance(0);
    for (var i = 0; i < 120; i++) {
      inst.advance(1 / 60);
    }
    expect(events, isNotEmpty);
    inst.dispose();
    t.dispose();
  });

  test('binary .obonb loads from bytes', () {
    final bytes = File('$repoRoot/runtimes/cpp/tests/data/interactive.obonb').readAsBytesSync();
    final b = OpenBoneDocument.bytes(bytes);
    expect(b.stateMachines.length, doc.stateMachines.length);
    final inst = b.createInstance()..useStateMachine()..advance(0);
    expect(inst.bones.length, greaterThan(0));
    // Instances keep the native document alive: disposing the document first is safe.
    b.dispose();
    inst.advance(1 / 60);
    expect(inst.drawList().items, isNotEmpty);
    inst.dispose();
  });

  test('mesh vertex colours reach the draw list (tinted; a wrong count is ignored)', () {
    // Slot "a" (#ff8040) holds a mesh (#ffffff80) with three vertex colours; slot "b" a mesh with two for three vertices.
    final d = OpenBoneDocument.bytes(Uint8List.fromList(
        '{"format":"openbone","version":1,"name":"vc","width":100,"height":100,"originX":0,"originY":0,"background":null,"fps":30,"images":[{"id":"img","name":"img","src":"","width":10,"height":10}],"skeleton":{"bones":[{"id":"b","name":"root","parent":null,"length":0,"x":0,"y":0,"rotation":0,"scaleX":1,"scaleY":1,"shearX":0,"shearY":0,"inherit":"normal"}],"slots":[{"id":"s1","name":"a","bone":"b","color":"#ff8040","attachment":"m","blend":"normal"},{"id":"s2","name":"b","bone":"b","color":"#ffffff","attachment":"m","blend":"normal"}],"skins":[{"id":"skin_default","name":"default","attachments":{"s1":{"m":{"type":"mesh","name":"m","image":"img","vertices":[0,0,10,0,0,10],"uvs":[0,0,1,0,0,1],"triangles":[0,1,2],"hull":3,"color":"#ffffff80","colors":["#f00","#00ff0080","#0000ffff"]}},"s2":{"m":{"type":"mesh","name":"m","image":"img","vertices":[0,0,10,0,0,10],"uvs":[0,0,1,0,0,1],"triangles":[0,1,2],"hull":3,"color":"#ffffff","colors":["#f00","#0f0"]}}}}],"ik":[],"transform":[],"path":[],"physics":[]},"events":[],"animations":[],"stateMachines":[],"scripts":[]}'.codeUnits));
    final inst = d.createInstance();
    inst.advance(0);
    final items = inst.drawList().items;
    expect(items.length, 2);
    const h = 128 / 255, q = 64 / 255;
    final want = [1, 0, 0, h, 0, h, 0, h * h, 0, 0, q, h];
    expect(items[0].colors, isNotNull);
    expect(items[0].colors!.length, 12);
    for (var k = 0; k < 12; k++) {
      expect(items[0].colors![k], closeTo(want[k], 1e-6));
    }
    expect(items[0].color[1], closeTo(h, 1e-6));
    expect(items[1].colors, isNull);
    inst.dispose();
    d.dispose();
  });

  test('bad input reports the native error', () {
    expect(() => OpenBoneDocument.bytes(Uint8List.fromList([1, 2, 3])), throwsA(isA<OpenBoneException>()));
    expect(() => doc.createInstance().setSkin('nope'), throwsA(isA<OpenBoneException>()));
  });

  test('textureFilter and atlas sampling', () {
    OpenBoneDocument load(String extra, [String atlas = '']) => OpenBoneDocument.bytes(Uint8List.fromList(
        ('{"format":"openbone","version":1,"name":"t","width":8,"height":8,"originX":0,"originY":0,"background":null,"fps":30$extra,'
                '"images":[{"id":"img","name":"a","src":"a.png","width":4,"height":4}],'
                '"atlas":{"pages":[{"id":"pg","name":"p","src":"p.png","width":8,"height":8}],"regions":[]$atlas},'
                '"skeleton":{"bones":[],"slots":[],"skins":[]},"animations":[],"stateMachines":[]}')
            .codeUnits));
    OpenBoneTextureSampling s(OpenBoneDocument d, String id) => d.textures.firstWhere((t) => t.id == id).sampling;

    final smooth = load('');
    expect(smooth.isPixelArt, isFalse);
    expect(s(smooth, 'img').isNearest, isFalse);
    final pixel = load(',"textureFilter":"nearest"');
    expect(pixel.isPixelArt, isTrue);
    expect(s(pixel, 'img').isNearest, isTrue);
    expect(s(pixel, 'pg').minFilter, OpenBoneTextureFilter.nearest);
    // The atlas's own filters win for its pages; images still follow textureFilter.
    final own = load(',"textureFilter":"nearest"', ',"filterMin":"mipmapLinearNearest","filterMag":"linear","wrapX":"repeat"');
    expect(s(own, 'pg').isNearest, isFalse);
    expect(s(own, 'pg').minFilter, OpenBoneTextureFilter.mipmapLinearNearest);
    expect(s(own, 'pg').mipmaps, isTrue);
    expect(s(own, 'pg').wrapX, OpenBoneTextureWrap.repeat);
    expect(s(own, 'pg').wrapY, OpenBoneTextureWrap.clamp);
    expect(s(own, 'img').isNearest, isTrue);
    for (final d in [smooth, pixel, own]) {
      d.dispose();
    }
  });
}
