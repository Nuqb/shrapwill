using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

// Sherpa-ONNX C API v1.12.39. The worker owns all native handles and exits
// between windows so the desktop job can cancel inference by stopping it.
internal static class SpeakerAnalysis
{
    const string Library = "sherpa-onnx-c-api.dll";
    const CallingConvention C = CallingConvention.Cdecl;

    [StructLayout(LayoutKind.Sequential)]
    struct Model { public string Path; public int Threads, Debug; public string Provider; }
    [StructLayout(LayoutKind.Sequential)]
    struct Config
    {
        public Model Segmentation, Embedding;
        public int Clusters;
        public float Threshold, MinOn, MinOff;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Wave { public IntPtr Samples; public int Rate, Count; }
    [StructLayout(LayoutKind.Sequential)]
    struct Segment { public float Start, End; public int Speaker; }

    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxReadWaveFromBinaryData(byte[] data, int length);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxFreeWave(IntPtr wave);
    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxCreateOfflineSpeakerDiarization(ref Config config);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxDestroyOfflineSpeakerDiarization(IntPtr diarizer);
    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxOfflineSpeakerDiarizationProcess(IntPtr diarizer, IntPtr samples, int count);
    [DllImport(Library, CallingConvention=C)] static extern int SherpaOnnxOfflineSpeakerDiarizationResultGetNumSegments(IntPtr result);
    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxOfflineSpeakerDiarizationResultSortByStartTime(IntPtr result);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxOfflineSpeakerDiarizationDestroySegment(IntPtr segments);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxOfflineSpeakerDiarizationDestroyResult(IntPtr result);
    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxCreateSpeakerEmbeddingExtractor(ref Model config);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxDestroySpeakerEmbeddingExtractor(IntPtr extractor);
    [DllImport(Library, CallingConvention=C)] static extern int SherpaOnnxSpeakerEmbeddingExtractorDim(IntPtr extractor);
    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxSpeakerEmbeddingExtractorCreateStream(IntPtr extractor);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxOnlineStreamAcceptWaveform(IntPtr stream, int rate, IntPtr samples, int count);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxOnlineStreamInputFinished(IntPtr stream);
    [DllImport(Library, CallingConvention=C)] static extern int SherpaOnnxSpeakerEmbeddingExtractorIsReady(IntPtr extractor, IntPtr stream);
    [DllImport(Library, CallingConvention=C)] static extern IntPtr SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding(IntPtr extractor, IntPtr stream);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding(IntPtr embedding);
    [DllImport(Library, CallingConvention=C)] static extern void SherpaOnnxDestroyOnlineStream(IntPtr stream);

    static int Main(string[] args)
    {
        if (args.Length != 2) return 1;
        try
        {
            var bytes = File.ReadAllBytes(args[0]);
            var wave = Required(SherpaOnnxReadWaveFromBinaryData(bytes, bytes.Length));
            try
            {
                using (var writer = new StreamWriter(args[1]))
                    Analyze((Wave)Marshal.PtrToStructure(wave, typeof(Wave)), writer);
            }
            finally { SherpaOnnxFreeWave(wave); }
            return 0;
        }
        catch { return 1; }
    }

    static void Analyze(Wave wave, StreamWriter writer)
    {
        var config = new Config {
            Segmentation = Settings("segmentation.onnx"), Embedding = Settings("speaker.onnx"),
            Clusters = -1, Threshold = 0.5f, MinOn = 0.15f, MinOff = 0.25f
        };
        var diarizer = Required(SherpaOnnxCreateOfflineSpeakerDiarization(ref config));
        Segment[] turns;
        try { turns = Turns(diarizer, wave); }
        finally { SherpaOnnxDestroyOfflineSpeakerDiarization(diarizer); }
        foreach (var turn in turns)
            writer.WriteLine("T\t{0}\t{1}\t{2}", turn.Speaker, Number(turn.Start), Number(turn.End));
        if (turns.Length == 0) return;
        var model = config.Embedding;
        var extractor = Required(SherpaOnnxCreateSpeakerEmbeddingExtractor(ref model));
        try { WriteEmbeddings(wave, turns, extractor, writer); }
        finally { SherpaOnnxDestroySpeakerEmbeddingExtractor(extractor); }
    }

    static Segment[] Turns(IntPtr diarizer, Wave wave)
    {
        var result = Required(SherpaOnnxOfflineSpeakerDiarizationProcess(diarizer, wave.Samples, wave.Count));
        try
        {
            int count = SherpaOnnxOfflineSpeakerDiarizationResultGetNumSegments(result);
            var turns = new Segment[count];
            if (count == 0) return turns;
            var list = Required(SherpaOnnxOfflineSpeakerDiarizationResultSortByStartTime(result));
            try
            {
                int size = Marshal.SizeOf(typeof(Segment));
                for (int i = 0; i < count; i++)
                    turns[i] = (Segment)Marshal.PtrToStructure(IntPtr.Add(list, i * size), typeof(Segment));
                return turns;
            }
            finally { SherpaOnnxOfflineSpeakerDiarizationDestroySegment(list); }
        }
        finally { SherpaOnnxOfflineSpeakerDiarizationDestroyResult(result); }
    }

    /// One voice sample for each turn with enough speech that no one else talks over.
    /// Speakers are grouped across the whole video from these samples, since the
    /// diarizer's own speaker numbers only hold within one window.
    static void WriteEmbeddings(Wave wave, Segment[] turns, IntPtr extractor, StreamWriter writer)
    {
        for (int index = 0; index < turns.Length; index++)
        {
            var sample = CleanParts(turns[index], turns)
                .OrderByDescending(part => part.End - part.Start).FirstOrDefault();
            if (sample.End - sample.Start < MinSample) continue;
            var embedding = Embedding(wave, extractor, sample);
            if (embedding != null)
                writer.WriteLine("S	{0}	{1}	{2}	{3}", index, Number(sample.Start), Number(sample.End),
                    String.Join(",", embedding.Select(Number)));
        }
    }

    const float MinSample = 0.5f;

    static IEnumerable<Segment> CleanParts(Segment turn, Segment[] turns)
    {
        float start = turn.Start;
        foreach (var other in turns.Where(other => other.Speaker != turn.Speaker))
        {
            if (other.End <= start) continue;
            if (other.Start >= turn.End) break;
            if (other.Start > start) yield return new Segment { Start = start, End = other.Start };
            start = Math.Max(start, other.End);
        }
        if (turn.End > start) yield return new Segment { Start = start, End = turn.End };
    }

    static float[] Embedding(Wave wave, IntPtr extractor, Segment sample)
    {
        var stream = Required(SherpaOnnxSpeakerEmbeddingExtractorCreateStream(extractor));
        try
        {
            int start = Math.Max(0, (int)(sample.Start * wave.Rate));
            int end = Math.Min(wave.Count, (int)(Math.Min(sample.End, sample.Start + 8) * wave.Rate));
            if (end <= start) return null;
            SherpaOnnxOnlineStreamAcceptWaveform(stream, wave.Rate, IntPtr.Add(wave.Samples, start * sizeof(float)), end - start);
            SherpaOnnxOnlineStreamInputFinished(stream);
            if (SherpaOnnxSpeakerEmbeddingExtractorIsReady(extractor, stream) == 0) return null;
            var embedding = Required(SherpaOnnxSpeakerEmbeddingExtractorComputeEmbedding(extractor, stream));
            try
            {
                var values = new float[SherpaOnnxSpeakerEmbeddingExtractorDim(extractor)];
                Marshal.Copy(embedding, values, 0, values.Length);
                return values;
            }
            finally { SherpaOnnxSpeakerEmbeddingExtractorDestroyEmbedding(embedding); }
        }
        finally { SherpaOnnxDestroyOnlineStream(stream); }
    }

    static Model Settings(string path) { return new Model { Path = path, Threads = 2, Provider = "cpu" }; }
    static string Number(float value) { return value.ToString("R", CultureInfo.InvariantCulture); }
    static IntPtr Required(IntPtr handle)
    {
        if (handle == IntPtr.Zero) throw new InvalidOperationException();
        return handle;
    }
}
