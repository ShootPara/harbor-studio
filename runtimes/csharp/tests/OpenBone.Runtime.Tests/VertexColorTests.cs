using Xunit;

namespace OpenBone.Tests
{
    /// <summary>Mesh vertex colours: parsed per vertex and multiplied by the slot × attachment tint.</summary>
    public class VertexColorTests
    {
        // Slot "a" (#ff8040) holds a mesh (#ffffff80) with three vertex colours; slot "b" a mesh with two for three
        // vertices (ignored).
        const string Doc = @"{""format"":""openbone"",""version"":1,""name"":""vc"",""width"":100,""height"":100,""originX"":0,""originY"":0,""background"":null,""fps"":30,""images"":[{""id"":""img"",""name"":""img"",""src"":"""",""width"":10,""height"":10}],""skeleton"":{""bones"":[{""id"":""b"",""name"":""root"",""parent"":null,""length"":0,""x"":0,""y"":0,""rotation"":0,""scaleX"":1,""scaleY"":1,""shearX"":0,""shearY"":0,""inherit"":""normal""}],""slots"":[{""id"":""s1"",""name"":""a"",""bone"":""b"",""color"":""#ff8040"",""attachment"":""m"",""blend"":""normal""},{""id"":""s2"",""name"":""b"",""bone"":""b"",""color"":""#ffffff"",""attachment"":""m"",""blend"":""normal""}],""skins"":[{""id"":""skin_default"",""name"":""default"",""attachments"":{""s1"":{""m"":{""type"":""mesh"",""name"":""m"",""image"":""img"",""vertices"":[0,0,10,0,0,10],""uvs"":[0,0,1,0,0,1],""triangles"":[0,1,2],""hull"":3,""color"":""#ffffff80"",""colors"":[""#f00"",""#00ff0080"",""#0000ffff""]}},""s2"":{""m"":{""type"":""mesh"",""name"":""m"",""image"":""img"",""vertices"":[0,0,10,0,0,10],""uvs"":[0,0,1,0,0,1],""triangles"":[0,1,2],""hull"":3,""color"":""#ffffff"",""colors"":[""#f00"",""#0f0""]}}}}],""ik"":[],""transform"":[],""path"":[],""physics"":[]},""events"":[],""animations"":[],""stateMachines"":[],""scripts"":[]}";

        [Fact]
        public void MeshVertexColoursAreTintedAndWrongCountsIgnored()
        {
            var doc = DocumentLoader.FromJson(Doc);
            var mesh = (MeshAttachment)doc.DefaultSkin.Get("s1", "m");
            Assert.Equal(new[] { "#f00", "#00ff0080", "#0000ffff" }, mesh.Colors);
            var sk = new Skeleton(doc);
            sk.UpdateWorldTransform();
            var items = sk.DrawList();
            Assert.Equal(2, items.Count);
            double h = 128.0 / 255, q = 64.0 / 255;
            var tint = new[] { 1, h, q, h };
            for (int k = 0; k < 4; k++) Assert.Equal(tint[k], items[0].Color[k], 6);
            var want = new[] { 1, 0, 0, h, 0, h, 0, h * h, 0, 0, q, h };
            Assert.Equal(12, items[0].Colors.Length);
            for (int k = 0; k < 12; k++) Assert.Equal(want[k], items[0].Colors[k], 6);
            Assert.Null(items[1].Colors);
        }
    }
}
