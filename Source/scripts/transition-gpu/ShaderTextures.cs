using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;

internal static partial class TransitionGpu
{
    static float frameRate=30f;
    static float activeDuration=1f;
    static TextureSet currentTextures;
    // Exact clip clock for texture frame choice; set before each picture.
    static TextureClock textureClock=new TextureClock{progress=0,duration=1,fps=30};
    static void SetClock(double progress,double duration,double fps)
    {
        textureClock=new TextureClock{progress=progress,duration=duration,fps=fps};
    }
    static string ShaderMain()
    {
        return "\nvoid main(){vec2 point=(floor(gl_FragCoord.xy)+vec2(.5))/iResolution;vec4 result=transition(point);\n#ifdef SHRAPWILL_MOTION_STRENGTH\nportColor=result;\n#elif defined(SHRAPWILL_LAYER_STRENGTH)\nportColor=hostTransparentEdges || host_strength>=1.?result:mix(texture(hostOriginal,portUV),clamp(result,0.,1.),host_strength);\n#else\nportColor=host_strength>=1.?result:mix(texture(hostOriginal,portUV),clamp(result,0.,1.),host_strength);\n#endif\nif(effectMaskMode!=0){vec2 d=abs((vec2(portUV.x,1.-portUV.y)-effectMaskCenter)/effectMaskSize)*2.;bool inside=abs(effectMaskMode)==1?dot(d,d)<=1.:max(d.x,d.y)<=1.;if(inside==(effectMaskMode<0))portColor=texture(hostOriginal,portUV);}}";
    }
    static string ShaderHeader()
    {
        string header = "#define iResolutionOrig originalResolution\n#define FUNCNAME transition\n#define PREFIX(x) param_##x\n#define param_global_time u_global_time\n#define param_total_time u_total_time\n#define param_total_len u_total_time\n#define param_current_pos u_global_time\n#define u_total_len u_total_time\n#define u_current_pos u_global_time\n#define INPUT(p) INPUT1(p)\n#define texture2D texture\n";
        for (int i = 0; i < 8; i++)
            header += "#define INPUT" + (i + 1) + "(p) texture(input" + (char)('A' + i) + ",p)\nuniform sampler2D input" + (char)('A' + i) + ";\n";
        header += "#define param_frame_rate u_frame_rate\n";
        header += "uniform float host_curve1,host_curve2,host_curve3,host_curve4,host_curve5,host_curve6;\n";
        header += "uniform float hostKnobs[8];uniform float hostSpeed,hostPower,hostGradual;uniform bool hostRGB,hostBlur;uniform int effectMaskMode;uniform vec2 effectMaskCenter,effectMaskSize;uniform float hostMotionSign;uniform bool hostTransparentEdges;uniform sampler2D hostOriginal;uniform float host_strength;\n";
        return header + "uniform float u_global_time;uniform float u_total_time;uniform float u_frame_rate;uniform vec2 host_eye;uniform vec2 iResolution;uniform vec2 originalResolution;in vec2 portUV;out vec4 portColor;\n";
    }
    public sealed class TextureGroup
    {
        public string[] files; public string format,timing; public int width, height, frameCount; public double fps;
        public int? frame; public double? span; public bool loop; public object expression;
        FrameExpression parsed;
        public FrameExpression Expression()
        {
            if(parsed==null)parsed=FrameExpression.Parse(expression);
            return parsed;
        }
    }
    public sealed class TextureRecipe
    {
        public bool transparentEdges = false; public int sceneInputs = 2; public TextureGroup[] textures = new TextureGroup[0];
        public RenderStage[] passes = new RenderStage[0];
        public string analysis;public bool switchInput;
        public AnimationCurves.Segment[][] curves;
        public double strength=1;
        public float[] effectKnobs;
        public float[] letterboxHeights;
        public float[][] effectFrames;
        public bool effectRgb, effectBlur, effectLoop;
        public string effectDirection;
        public Mask effectMask;
        public sealed class Mask { public string shape; public float x,y,width,height; public bool invert; }
    }
    sealed class TextureSet : IDisposable
    {
        TextureRecipe recipe;
        uint[][] textures;
        VideoTexture[] videos;
        VisionModels models;
        public double[] eye=new double[]{.5,.5};
        public float[] values=new float[0];
        public int localFrame;
        float motionSign = 1;
        public void EffectClock(ref long frame, ref long duration, double fps) {
            bool both = recipe.effectDirection == "both";
            motionSign = recipe.effectDirection == "opposite" ? -1 : 1;
            if (!both && !recipe.effectLoop) return;
            if (recipe.effectLoop) duration = Math.Max(1, (long)Math.Floor(fps + 0.5));
            if (both) duration = Math.Max(1, (duration + 1) / 2);
            if (both && (frame / duration) % 2 == 1) motionSign = -1;
            frame %= duration;
        }
        public void BindEffect(uint program, UniformLocation location, bool final) {
            var v=recipe.effectFrames==null?null:recipe.effectFrames[Math.Min(localFrame,recipe.effectFrames.Length-1)];
            var scalar=Load<Uniform1f>("glUniform1f");
            for(int i=0;i<8;i++)scalar(location(program,"hostKnobs["+i+"]"),recipe.effectKnobs!=null && i<recipe.effectKnobs.Length?recipe.effectKnobs[i]:-1e20f);
            if (recipe.letterboxHeights != null && recipe.letterboxHeights.Length > 0)
                scalar(location(program,"hostKnobs[0]"), recipe.letterboxHeights[Math.Min(localFrame, recipe.letterboxHeights.Length - 1)]);
            scalar(location(program,"hostMotionSign"),motionSign);
            scalar(location(program,"hostSpeed"),v==null?-1:v[0]);
            scalar(location(program,"hostPower"),v==null?-1:v[1]);
            scalar(location(program,"hostGradual"),v==null?-1:v[2]);
            var integer=Load<Uniform1i>("glUniform1i");
            integer(location(program,"hostRGB"),recipe.effectRgb?1:0);
            integer(location(program,"hostBlur"),recipe.effectBlur?1:0);
            var m=final?recipe.effectMask:null;
            integer(location(program,"effectMaskMode"),m==null?0:(m.shape=="ellipse"?1:2)*(m.invert?-1:1));
            if(m!=null){
                var pair=Load<Uniform2f>("glUniform2f");
                pair(location(program,"effectMaskCenter"),m.x,m.y);
                pair(location(program,"effectMaskSize"),m.width,m.height);
            }
        }
        public bool TransparentEdges {get{return recipe.transparentEdges;}}
        public float Strength {get{return (float)recipe.strength;}set{recipe.strength=value;}}
        public bool IsTransition {get{return recipe.sceneInputs == 2;}}
        public void Analyze(byte[] a,byte[] b,int width,int height,float progress) {
            values=AnimationCurves.Values(recipe.curves,progress);
            if(string.IsNullOrEmpty(recipe.analysis))return;
            if(models==null)models=new VisionModels(AppDomain.CurrentDomain.BaseDirectory);
            // Person masks come from the incoming scene or the outgoing/single source scene.
            bool person=recipe.analysis=="incoming-person" || recipe.analysis=="outgoing-person" || recipe.analysis=="source-person";
            bool incoming=recipe.analysis=="incoming-person" || (!person && progress>.5);
            var result=models.Analyze(person?"person":"face",incoming?b:a,width,height);
            eye=result.eye;
            if(person)for(int i=0;i<recipe.textures.Length;i++)if(recipe.textures[i].format=="person-mask")Upload(textures[i][0],result.pixels,192,192,15);
        }
        public ShaderGraph graph;
        public static bool Source(string shader)
        {
            return File.Exists(shader + ".json") && new JavaScriptSerializer().Deserialize<TextureRecipe>(File.ReadAllText(shader + ".json")).sceneInputs == 1;
        }
        public TextureSet(string shader)
        {
            string file = shader + ".json";
            recipe = File.Exists(file) ? new JavaScriptSerializer().Deserialize<TextureRecipe>(File.ReadAllText(file)) : new TextureRecipe();
            if (recipe.textures.Length + recipe.sceneInputs > 8)
                throw new Exception("Too many original texture inputs");
            textures = new uint[recipe.textures.Length][];
            videos = new VideoTexture[recipe.textures.Length];
            for (int i = 0; i < textures.Length; i++)
            {
                if(recipe.textures[i].timing=="expression") recipe.textures[i].Expression();
                if(recipe.textures[i].format=="person-mask") {
                    textures[i]=new uint[1];glGenTextures(1,out textures[i][0]);continue;
                }
                textures[i] = new uint[recipe.textures[i].files.Length];
                for (int j = 0; j < textures[i].Length; j++) {
                    string asset=Path.Combine(Path.GetDirectoryName(shader), recipe.textures[i].files[j]);
                    if(recipe.textures[i].format=="video") {
                        glGenTextures(1,out textures[i][j]);
                        videos[i]=new VideoTexture(asset,recipe.textures[i],textures[i][j]);
                    } else textures[i][j] = LoadTexture(asset, recipe.textures[i]);
                }
            }
            if (recipe.passes != null && recipe.passes.Length > 0) {
                try{graph = new ShaderGraph(recipe.passes);}
                catch(Exception error){throw new Exception(Path.GetFileName(shader)+": "+error.Message);}
            }
        }
        void UpdateVideos(float progress) {
            for(int i=0;i<videos.Length;i++) if(videos[i]!=null) videos[i].Update(VideoFrame(i,progress));
        }
        int VideoFrame(int i,float progress) {
            var group=recipe.textures[i];
            if(TextureTiming.HasSchedule(group)) return TextureTiming.Frame(group,group.frameCount,Clock());
            int wanted=Math.Min(group.frameCount-1,Math.Max(0,(int)Math.Floor(progress*group.frameCount)));
            if(group.timing=="integer-fps")wanted=Math.Min(group.frameCount-1,Math.Max(0,(int)Math.Floor(progress*activeDuration*Math.Floor(group.frameCount/activeDuration)+.0001)));
            return wanted;
        }
        TextureClock Clock() {
            var values=recipe.effectFrames==null?null:recipe.effectFrames[Math.Min(localFrame,recipe.effectFrames.Length-1)];
            return new TextureClock{effectSpeed=values==null?-1:values[0],progress=textureClock.progress,duration=textureClock.duration,fps=textureClock.fps,width=originalWidth,height=originalHeight};
        }
        public uint[] Inputs(uint[] scenes, float progress) {
            UpdateVideos(progress);
            uint[] result = new uint[9];
            result[0]=recipe.switchInput && progress>.5?scenes[1]:scenes[0]; result[1]=scenes[1];
            for (int i=0;i<textures.Length;i++) result[2+i]=textures[i][Frame(i,progress)];
            return result;
        }
        static unsafe uint LoadTexture(string file, TextureGroup group)
        {
            if (group.format != "rgba32f")
                return ImageTexture(file);
            byte[] bytes = File.ReadAllBytes(file);
            if (bytes.Length != group.width * group.height * 16)
                throw new Exception("Invalid original LUT texture");
            uint texture;
            glGenTextures(1, out texture);
            glBindTexture(0x0DE1, texture);
            glTexParameteri(0x0DE1, 0x2801, 0x2600);
            glTexParameteri(0x0DE1, 0x2800, 0x2600);
            glTexParameteri(0x0DE1, 0x2802, 0x812F);
            glTexParameteri(0x0DE1, 0x2803, 0x812F);
            fixed (byte* data = bytes)
                glTexImage2D(0x0DE1, 0, 0x8814, group.width, group.height, 0, 0x1908, 0x1406, (IntPtr)data);
            return texture;
        }
        static unsafe uint ImageTexture(string file)
        {
            using (var image = new Bitmap(file))
            {
                var locked = image.LockBits(new Rectangle(0, 0, image.Width, image.Height), ImageLockMode.ReadOnly, System.Drawing.Imaging.PixelFormat.Format32bppArgb);
                byte[] rgba = new byte[image.Width * image.Height * 4], row = new byte[image.Width * 4];
                try
                {
                    for (int y = 0; y < image.Height; y++)
                    {
                        Marshal.Copy(IntPtr.Add(locked.Scan0, y * locked.Stride), row, 0, row.Length);
                        for (int x = 0; x < image.Width; x++)
                        {
                            int index = ((image.Height - 1 - y) * image.Width + x) * 4;
                            rgba[index] = row[x * 4 + 2];
                            rgba[index + 1] = row[x * 4 + 1];
                            rgba[index + 2] = row[x * 4];
                            rgba[index + 3] = row[x * 4 + 3];
                        }
                    }
                }
                finally { image.UnlockBits(locked); }
                uint texture;
                glGenTextures(1, out texture);
                glBindTexture(0x0DE1, texture);
                glTexParameteri(0x0DE1, 0x2801, 0x2601);
                glTexParameteri(0x0DE1, 0x2800, 0x2601);
                glTexParameteri(0x0DE1, 0x2802, 0x812F);
                glTexParameteri(0x0DE1, 0x2803, 0x812F);
                fixed (byte* data = rgba)
                    glTexImage2D(0x0DE1, 0, 0x1908, image.Width, image.Height, 0, 0x1908, 0x1401, (IntPtr)data);
                return texture;
            }
        }
        public void Bind(float progress)
        {
            UpdateVideos(progress);
            for (int i = 0; i < textures.Length; i++)
            {
                int frame = Frame(i,progress);
                Load<ActiveTexture>("glActiveTexture")((uint)(0x84C0 + recipe.sceneInputs + i));
                glBindTexture(0x0DE1, textures[i][frame]);
            }
        }
        int Frame(int i,float progress) {
            // Videos and person masks hold one texture that is updated in place.
            if(videos[i]!=null || textures[i].Length==1) return 0;
            if(recipe.textures[i].timing=="lightning") {
                double seconds=activeDuration,position=Math.Max(0,Math.Floor(progress*seconds*frameRate+.0001)-Math.Floor(.25*seconds*frameRate+.0001));
                if(seconds>3)position=Math.Floor(position*75/(seconds*frameRate));
                return (int)position%textures[i].Length;
            }
            if(TextureTiming.HasSchedule(recipe.textures[i])) return TextureTiming.Frame(recipe.textures[i],textures[i].Length,Clock());
            return Math.Min(textures[i].Length-1,Math.Max(0,(int)Math.Floor(progress*textures[i].Length)));
        }
        public void Dispose()
        {
            foreach(var video in videos) if(video!=null) video.Dispose();
            if(models!=null)models.Dispose();
            if (graph != null) graph.Dispose();
            foreach (var group in textures)
                foreach (uint value in group)
                {
                    uint texture = value;
                    glDeleteTextures(1, ref texture);
                }
        }
    }
}
