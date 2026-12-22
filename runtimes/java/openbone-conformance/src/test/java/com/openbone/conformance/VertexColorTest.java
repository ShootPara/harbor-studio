package com.openbone.conformance;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import com.openbone.runtime.DrawItem;
import com.openbone.runtime.Skeleton;
import com.openbone.runtime.data.DocumentLoader;
import com.openbone.runtime.data.MeshAttachment;
import com.openbone.runtime.data.OpenBoneDocument;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Mesh vertex colours: parsed per vertex and multiplied by the slot x attachment tint. */
class VertexColorTest {
  // Slot "a" (#ff8040) holds a mesh (#ffffff80) with three vertex colours; slot "b" a mesh with two for three
  // vertices (ignored).
  private static final String DOC = "{\"format\":\"openbone\",\"version\":1,\"name\":\"vc\",\"width\":100,\"height\":100,\"originX\":0,\"originY\":0,\"background\":null,\"fps\":30,\"images\":[{\"id\":\"img\",\"name\":\"img\",\"src\":\"\",\"width\":10,\"height\":10}],\"skeleton\":{\"bones\":[{\"id\":\"b\",\"name\":\"root\",\"parent\":null,\"length\":0,\"x\":0,\"y\":0,\"rotation\":0,\"scaleX\":1,\"scaleY\":1,\"shearX\":0,\"shearY\":0,\"inherit\":\"normal\"}],\"slots\":[{\"id\":\"s1\",\"name\":\"a\",\"bone\":\"b\",\"color\":\"#ff8040\",\"attachment\":\"m\",\"blend\":\"normal\"},{\"id\":\"s2\",\"name\":\"b\",\"bone\":\"b\",\"color\":\"#ffffff\",\"attachment\":\"m\",\"blend\":\"normal\"}],\"skins\":[{\"id\":\"skin_default\",\"name\":\"default\",\"attachments\":{\"s1\":{\"m\":{\"type\":\"mesh\",\"name\":\"m\",\"image\":\"img\",\"vertices\":[0,0,10,0,0,10],\"uvs\":[0,0,1,0,0,1],\"triangles\":[0,1,2],\"hull\":3,\"color\":\"#ffffff80\",\"colors\":[\"#f00\",\"#00ff0080\",\"#0000ffff\"]}},\"s2\":{\"m\":{\"type\":\"mesh\",\"name\":\"m\",\"image\":\"img\",\"vertices\":[0,0,10,0,0,10],\"uvs\":[0,0,1,0,0,1],\"triangles\":[0,1,2],\"hull\":3,\"color\":\"#ffffff\",\"colors\":[\"#f00\",\"#0f0\"]}}}}],\"ik\":[],\"transform\":[],\"path\":[],\"physics\":[]},\"events\":[],\"animations\":[],\"stateMachines\":[],\"scripts\":[]}";

  @Test
  void meshVertexColoursAreTintedAndWrongCountsIgnored() {
    OpenBoneDocument doc = DocumentLoader.fromJson(DOC);
    MeshAttachment mesh = (MeshAttachment) doc.defaultSkin().get("s1", "m");
    assertArrayEquals(new String[] {"#f00", "#00ff0080", "#0000ffff"}, mesh.colors);
    Skeleton sk = new Skeleton(doc);
    sk.updateWorldTransform();
    List<DrawItem> items = sk.drawList();
    assertEquals(2, items.size());
    double h = 128.0 / 255, q = 64.0 / 255;
    assertArrayEquals(new double[] {1, h, q, h}, items.get(0).color, 1e-6);
    assertArrayEquals(new double[] {1, 0, 0, h, 0, h, 0, h * h, 0, 0, q, h}, items.get(0).colors, 1e-6);
    assertNull(items.get(1).colors);
  }
}
