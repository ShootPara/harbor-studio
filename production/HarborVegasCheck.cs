// Disposable integration test for the Harbor Post reference, VEGAS Pro 19.
// Only the dedicated child process launched by vegas-check.ps1 has this environment.
using System;
using System.IO;
using ScriptPortal.Vegas;

public class EntryPoint
{
    string root;
    string FileAt(string leaf) { return Path.Combine(root, leaf); }
    void Log(string text) { File.AppendAllText(FileAt("check.txt"), text + Environment.NewLine); }
    void Require(bool test, string message) { if (!test) throw new Exception(message); }
    Timecode At(long frame) { return Timecode.FromMilliseconds(frame * (1000.0 / 24)); }

    void AddPicture(Project project, VideoTrack track, string leaf, int start, int frames)
    {
        Media media = project.MediaPool.AddMedia(FileAt(leaf));
        Require(media.IsValid() && !media.IsOffline(), "Missing " + leaf);
        VideoStream video = media.GetVideoStreamByIndex(0);
        Require(video != null, "No picture in " + leaf);
        Log(String.Format("{0} {1}x{2} at {3}, starts {4}, duration {5}ms",
            leaf, video.Width, video.Height, video.FrameRate, start, video.Length.ToMilliseconds()));
        Require(video.Width == 1920 && video.Height == 1080 && Math.Abs(video.FrameRate - 24) < .001, "Unexpected video format");
        Require(Math.Abs(video.Length.ToMilliseconds() - At(frames).ToMilliseconds()) < 1, "Wrong picture duration");
        track.AddVideoEvent(At(start), At(frames)).AddTake(video);
    }

    void AddAudio(Project project, string name, bool mute)
    {
        string leaf = name + ".wav";
        Media media = project.MediaPool.AddMedia(FileAt(leaf));
        Require(media.IsValid() && !media.IsOffline(), "Missing " + leaf);
        AudioStream stream = media.GetAudioStreamByIndex(0);
        Require(stream != null, "Missing audio");
        Log(String.Format("{0} {1} channels, {2} Hz, {3} ms, mute {4}",
            leaf, stream.Channels, stream.SampleRate, stream.Length.ToMilliseconds(), mute));
        Require(stream.Channels == 2 && stream.SampleRate == 48000 && Math.Abs(stream.Length.ToMilliseconds()-10000) < .01,
            "Unexpected audio format");
        AudioTrack track = project.AddAudioTrack();
        track.Name = name;
        track.Mute = mute;
        track.AddAudioEvent(At(0), At(240)).AddTake(stream);
    }

    void Make(Vegas vegas, bool separate)
    {
        string id = separate ? "shots" : "whole";
        string filename = FileAt(id + ".veg");
        Require(!File.Exists(filename), "Refusing to overwrite a project");
        Log("Building " + id);
        Require(vegas.NewProject(false, false), "Could not create a blank project");
        Project p = vegas.Project;
        p.Video.Width = 1920;
        p.Video.Height = 1080;
        p.Video.FrameRate = 24.0;
        p.Video.PixelAspectRatio = 1.0;
        p.Video.FieldOrder = VideoFieldOrder.ProgressiveScan;
        p.Audio.SampleRate = 48000;
        VideoTrack video = p.AddVideoTrack();
        video.Name = "Picture";
        if (separate) {
            AddPicture(p, video, "shot-001.mp4", 0, 96);
            AddPicture(p, video, "shot-002.mp4", 96, 72);
            AddPicture(p, video, "shot-003.mp4", 168, 72);
        } else {
            AddPicture(p, video, "picture.mp4", 0, 240);
        }
        AddAudio(p, "mix", separate);
        AddAudio(p, "dialogue", !separate);
        AddAudio(p, "music", !separate);
        AddAudio(p, "sfx", !separate);
        Require(vegas.SaveProject(filename), "Could not save disposable project");
        Require(vegas.NewProject(false, false), "Could not close test project");
        Require(vegas.OpenProject(filename), "Could not reopen disposable project");
        p = vegas.Project;
        Require(p.Tracks.Count == 5 && p.Length.FrameCount == 240, "Unexpected project duration or track count");
        foreach (Track track in p.Tracks) {
            bool picture = track.Name == "Picture";
            bool mute = !picture && (track.Name == "mix" ? separate : !separate);
            Require(track.Mute == mute, "Mute did not persist");
            Require(track.Events.Count == (picture && separate ? 3 : 1), "Unexpected event count");
            long end = 0;
            foreach (TrackEvent ev in track.Events) {
                Require(ev.Start.FrameCount == end, "Gap on " + track.Name);
                end += ev.Length.FrameCount;
                Require(!ev.ActiveTake.Media.IsOffline(), "Offline media");
                Log("Reopened " + Path.GetFileName(ev.ActiveTake.MediaPath) + " at " + ev.Start.FrameCount + " through " + end);
            }
            Require(end == 240, "Incomplete track");
        }
        foreach (int frame in new int[] {0, 95, 96, 167, 168, 239}) {
            RenderStatus snap = vegas.SaveSnapshot(FileAt(id + "-" + frame + ".png"), ImageFileFormat.PNG, At(frame));
            Log("Snapshot " + frame + " " + snap);
        }
        foreach (Renderer renderer in vegas.Renderers) {
            if (!renderer.FileExtension.ToLowerInvariant().EndsWith("wav")) continue;
            if (renderer.Name.ToLowerInvariant().Contains("scott")) continue;
            foreach (RenderTemplate template in renderer.Templates) {
                if (!template.IsValid() || template.AudioChannelCount != 2 || template.AudioSampleRate != 48000 ||
                    template.AudioBitsPerSample != 16) continue;
                Log("Audio export " + renderer.Name + " " + template.Name);
                RenderStatus result = vegas.Render(FileAt(id + "-decoded.wav"), template, At(0), At(240));
                Log("Audio export " + result);
                Require(result == RenderStatus.Complete, "VEGAS WAV export did not complete");
                return;
            }
        }
        throw new Exception("No 48 kHz 16-bit stereo WAV template found.");
    }

    public void FromVegas(Vegas vegas)
    {
        root = Environment.GetEnvironmentVariable("HARBOR_VEGAS_DISPOSABLE");
        if (String.IsNullOrEmpty(root) || !Directory.Exists(root)) return;
        if (!File.Exists(FileAt("harbor-test-only")) || File.Exists(FileAt("check.txt"))) return;
        Log("VEGAS " + vegas.Version);
        if (!String.IsNullOrEmpty(vegas.Project.FilePath) || vegas.Project.Tracks.Count > 0) {
            Log("STOP Existing project detected. No edits made.");
            return;
        }
        try {
            Make(vegas, false);
            Make(vegas, true);
            Log("PASS Both projects saved and reopened.");
        } catch (Exception e) {
            Log("FAIL " + e.ToString());
        } finally {
            vegas.CancelAsynchronousTasks();
            vegas.NewProject(false, false);
            vegas.Exit();
        }
    }
}
