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

  test('skin sets: listed, set by name, a later skin wins', () {
    // outfit = hat + coat, parade = hat + gold (gold's head replaces hat's).
    final d = OpenBoneDocument.file('$repoRoot/conformance/fixtures/skinSets.obone');
    expect(d.skinSets, ['outfit', 'parade']);
    List<double> heads(String skin) {
      final inst = d.createInstance(scripts: false)..setSkin(skin);
      inst.advance(0);
      final out = [for (final it in inst.drawList().items) if (it.slot == 'head') ...it.vertices.map((v) => v.toDouble())];
      inst.dispose();
      return out;
    }

    expect(heads('parade'), heads('gold'));
    expect(heads('parade'), isNot(heads('hat')));
    expect(heads('outfit'), heads('hat'));
    final inst = d.createInstance(scripts: false)..setSkin('parade');
    expect(inst.saveState(), contains('skinset_'));
    expect(() => inst.setSkin('nope'), throwsA(isA<OpenBoneException>()));
    inst.dispose();
    d.dispose();
  });

  test('version check names the missing features', () {
    String? message(String json) {
      try {
        OpenBoneDocument.bytes(Uint8List.fromList(json.codeUnits)).dispose();
        return null;
      } on OpenBoneException catch (e) {
        return e.message;
      }
    }

    expect(message('{"format":"openbone","version":3}'),
        'This OpenBone runtime is too old for this file (format version 3; it reads up to 2). Update the OpenBone runtime.');
    expect(message('{"format":"openbone","version":2,"requires":["skinKeys","hologram",1,"warp"]}'),
        'This OpenBone runtime is too old for this file: it uses hologram, warp. Update the OpenBone runtime.');
  });

  test('nested skeletons: show/hide, clocks, setNestedAnimation, state', () {
    final d = OpenBoneDocument.file('$repoRoot/conformance/fixtures/nested.obone');
    final inst = d.createInstance();
    bool shown(String slot) => inst.drawList().items.any((it) => it.slot == slot);
    expect(inst.nestedTime('flag'), closeTo(0.2, 1e-9));
    inst.play('march');
    inst.advance(0);
    expect(shown('flag/cloth') && shown('banner/cloth'), isTrue);
    for (var i = 0; i < 8; i++) {
      inst.advance(0.1); // t = 0.8: the banner's host slot is keyed off
    }
    expect(shown('banner/cloth'), isFalse);
    expect(shown('banner/star/star'), isFalse);
    expect(shown('flag/cloth'), isTrue);
    expect(inst.nestedTime('flag'), closeTo(0.2 + 0.8 * 1.5, 1e-9));
    inst.setNestedAnimation('flag', 'rest');
    expect(inst.nestedTime('flag'), 0);
    inst.setNestedTime('flag', 0.3);
    inst.setNestedAnimation('flag', null, restart: false);
    expect(inst.nestedTime('flag'), 0.3);
    expect(
        () => inst.setNestedAnimation('flag', 'march'),
        throwsA(isA<OpenBoneException>()
            .having((e) => e.message, 'message', '"march" is not an animation of the nested skeleton "flag"')));
    expect(() => inst.nestedTime('nope'), throwsA(isA<OpenBoneException>()));
    final state = inst.saveState();
    final copy = d.createInstance()..restoreState(state);
    expect(copy.nestedTime('flag'), 0.3);
    copy.dispose();
    inst.dispose();
    d.dispose();
  });

  test('bounding circles', () {
    final d = OpenBoneDocument.file('$repoRoot/conformance/fixtures/foldersAndCircles.obone');
    final inst = d.createInstance()..advance(0);
    final b = inst.boundingBoxes();
    final circles = b.boxes.where((x) => x.circle != null).toList();
    expect(circles.length, 3);
    expect(b.boxes.length, 4);
    for (final box in circles) {
      final c = box.circle!;
      expect(box.vertices, isEmpty);
      expect(box.minX, closeTo(c.x - c.radius, 1e-9));
      expect(b.containsPointAll(c.x, c.y + c.radius * 0.99).map((x) => x.index), contains(box.index));
      expect(b.containsPointAll(c.x + c.radius * 0.75, c.y + c.radius * 0.75).map((x) => x.index), isNot(contains(box.index)));
    }
    b.dispose();
    inst.dispose();
    d.dispose();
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

  group('additive tracks', () {
    // layers: walk keys hip x, torso and arm rotation; breathe keys torso rotation and scaleY, arm rotation and the
    // chest colour.
    late OpenBoneDocument layers;
    setUp(() => layers = OpenBoneDocument.file('$repoRoot/conformance/fixtures/layers.obone'));
    tearDown(() => layers.dispose());
    List<double> world(OpenBoneInstance inst) => [for (final b in inst.bones) ...[b.a, b.b, b.c, b.d, b.x, b.y]];
    OpenBoneInstance run(double t, void Function(OpenBoneInstance) setup) {
      final inst = layers.createInstance(scripts: false);
      setup(inst);
      inst.advance(0);
      inst.advance(t);
      return inst;
    }

    void close(List<double> a, List<double> b) {
      expect(a.length, b.length);
      for (var i = 0; i < a.length; i++) {
        expect(a[i], closeTo(b[i], 1e-6), reason: 'value $i');
      }
    }

    test('over nothing it poses like the animation alone', () {
      final additive = run(0.3, (i) => i
        ..play('breathe', mix: 0)
        ..setTrackAdditive(0, true));
      final alone = run(0.3, (i) => i.play('breathe', mix: 0));
      close(world(additive), world(alone));
      additive.dispose();
      alone.dispose();
    });

    test('adds on top of the track below; alpha 0 adds nothing', () {
      final walk = run(0.4, (i) => i.play('walk', mix: 0));
      OpenBoneInstance layered(bool additive, double alpha) => run(0.4, (i) => i
        ..play('walk', mix: 0)
        ..play('breathe', track: 1, mix: 0)
        ..setTrackAdditive(1, additive)
        ..setTrackAlpha(1, alpha));
      final replaced = layered(false, 1);
      final added = layered(true, 1);
      final none = layered(true, 0);
      expect(world(added), isNot(world(replaced)));
      expect(world(added), isNot(world(walk)));
      close(world(none), world(walk));
      for (final x in [walk, replaced, added, none]) {
        x.dispose();
      }
    });

    test('kept by the playback state; an empty track throws', () {
      final a = run(0.7, (i) => i
        ..play('walk', mix: 0)
        ..play('breathe', track: 1, mix: 0)
        ..setTrackAdditive(1, true));
      final saved = a.saveState();
      expect(saved, contains('"additive":true'));
      final b = layers.createInstance(scripts: false)..restoreState(saved);
      for (var i = 0; i < 30; i++) {
        a.advance(1 / 60);
        b.advance(1 / 60);
      }
      expect(world(b), world(a));
      expect(() => b.setTrackAdditive(5, true), throwsA(isA<OpenBoneException>()));
      expect(() => b.setTrackAlpha(5, 0.5), throwsA(isA<OpenBoneException>()));
      a.dispose();
      b.dispose();
    });
  });

  group('playback state', () {
    List<double> frame(OpenBoneInstance inst) => [
          for (final b in inst.bones) ...[b.a, b.b, b.c, b.d, b.x, b.y],
          for (final it in inst.drawList().items) ...[it.vertices.length.toDouble(), ...it.vertices],
        ];

    for (final (path, machine) in [('conformance/fixtures/dynamics.obone', null), ('examples/windswept.obone', 'scene')]) {
      test('save, restore and clone give the same frames: $path', () {
        final d = OpenBoneDocument.file('$repoRoot/$path');
        final a = d.createInstance(scripts: false);
        if (machine != null) {
          a.useStateMachine(machine);
        } else {
          a.play(d.animations.first.name);
        }
        a.advance(0);
        for (var i = 0; i < 40; i++) {
          a.advance(1 / 60);
        }
        final saved = a.saveState();
        final b = d.createInstance(scripts: false)..restoreState(saved);
        expect(frame(b), frame(a));
        // JSON round trip: the restored instance saves the same snapshot.
        expect(b.saveState(), saved);
        expect(b.stateMachine == null, machine == null);
        final c = a.clone();
        for (var i = 0; i < 60; i++) {
          a.advance(1 / 60);
          b.advance(1 / 60);
          c.advance(1 / 60);
          expect(frame(b), frame(a), reason: 'frame $i');
          expect(frame(c), frame(a), reason: 'frame $i (clone)');
        }
        for (final x in [a, b, c]) {
          x.dispose();
        }
        d.dispose();
      });
    }

    test('rejects other formats and newer versions', () {
      final inst = doc.createInstance(scripts: false);
      expect(() => inst.restoreState('{"format":"openbone-playback","version":2,"skeleton":{}}'),
          throwsA(isA<OpenBoneException>().having((e) => e.message, 'message', contains('needs a newer runtime'))));
      expect(() => inst.restoreState('{"format":"x","version":1,"skeleton":{}}'),
          throwsA(isA<OpenBoneException>().having((e) => e.message, 'message', contains('Not an OpenBone playback state'))));
      inst.dispose();
    });

    test('atlas pages for skins', () {
      const json = '{"format":"openbone","version":1,"name":"a","width":10,"height":10,"images":[],'
          '"skeleton":{"bones":[],"slots":[],"skins":[{"id":"sk_d","name":"default","attachments":{}},'
          '{"id":"sk_r","name":"red","attachments":{}},{"id":"sk_b","name":"blue","attachments":{}}]},"animations":[],"stateMachines":[],'
          '"atlas":{"perSkin":true,"pages":[{"id":"p0","name":"1","src":"a.png","width":8,"height":8},'
          '{"id":"p1","name":"2","src":"b.png","width":8,"height":8,"skin":"sk_r"},'
          '{"id":"p2","name":"3","src":"c.png","width":8,"height":8,"skin":"sk_b"}],"regions":[]}}';
      final d = OpenBoneDocument.bytes(Uint8List.fromList(json.codeUnits));
      expect([for (final t in d.textures) if (t.isAtlasPage) t.skin], [null, 'sk_r', 'sk_b']);
      List<String> ids(List<String?> skins) => [for (final t in d.atlasPagesForSkins(skins)) t.id];
      expect(ids([]), ['p0']);
      expect(ids([null, 'nope', 'default']), ['p0']);
      expect(ids(['blue']), ['p0', 'p2']);
      expect(ids(['sk_b', 'red']), ['p0', 'p1', 'p2']);
      d.dispose();
    });
  });
}
