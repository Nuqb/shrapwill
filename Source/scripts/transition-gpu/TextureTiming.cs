using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;

// Frame choice for recipe image sequences and videos. Mirrors
// src/features/preview/ported/TextureTiming.ts so preview and export pick the same frames.
internal sealed class TextureClock
{
    public double effectSpeed=-1;
    public double progress, duration, fps, width, height;
}

internal static partial class TransitionGpu
{
    sealed class TimingRequest
    {
        public TextureGroup group; public int count; public TextureClock[] clocks;
    }
    // --frame-timing <request.json> <frames.json>: frames chosen at each clock (parity checks).
    static void FrameTiming(string[] args)
    {
        var serializer = new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = 16 * 1024 * 1024 };
        var request = serializer.Deserialize<TimingRequest>(System.IO.File.ReadAllText(args[1]));
        if (request.group == null || request.count < 1 || request.clocks == null) throw new Exception("Invalid frame timing request");
        var frames = new int[request.clocks.Length];
        for (int i = 0; i < frames.Length; i++) frames[i] = TextureTiming.Frame(request.group, request.count, request.clocks[i]);
        System.IO.File.WriteAllText(args[2], serializer.Serialize(frames));
    }
}

internal static class TextureTiming
{
    // Clip times sit on exact frame boundaries; a microsecond keeps both hosts on the same side.
    const double ClockEpsilon = 1e-6;

    /// Index among the group's `count` original frames at `clock`, held at the ends.
    public static int Frame(TransitionGpu.TextureGroup group, int count, TextureClock clock)
    {
        double index = Scheduled(group, count, clock);
        if (double.IsNaN(index) || double.IsInfinity(index)) return 0;
        return (int)Math.Min(count - 1, Math.Max(0, index));
    }

    /// True when the group follows its own schedule rather than the clip progress.
    public static bool HasSchedule(TransitionGpu.TextureGroup group)
    {
        return group.frame.HasValue || group.timing == "expression" || group.timing == "fps" || group.timing == "progress";
    }

    static double Scheduled(TransitionGpu.TextureGroup group, int count, TextureClock clock)
    {
        if (group.frame.HasValue) return group.frame.Value;
        switch (group.timing)
        {
            case "expression":
                return Math.Truncate(FrameExpression.Evaluate(group.Expression(), clock, clock.progress * clock.duration + ClockEpsilon));
            case "fps":
                double frame = Math.Floor(clock.progress * clock.duration * group.fps + .0001);
                return group.loop ? frame % count : frame;
            case "lightning":
                return Lightning(count, clock);
            case "progress":
                return Math.Floor(clock.progress * (group.span.HasValue ? group.span.Value : count));
            default:
                return Math.Floor(clock.progress * count);
        }
    }

    // Legacy lightning schedule: frames at the host rate after a quarter of the clip.
    static double Lightning(int count, TextureClock clock)
    {
        double seconds = clock.duration, rate = clock.fps;
        double position = Math.Max(0, Math.Floor(clock.progress * seconds * rate + .0001) - Math.Floor(.25 * seconds * rate + .0001));
        if (seconds > 3) position = Math.Floor(position * 75 / (seconds * rate));
        return position % count;
    }
}

/// Frame-index expressions (`timing: "expression"`): a bounded JSON tree of typed
/// scalar/vector nodes over the clip clock. Mirrors FrameExpression.ts; nothing is executed
/// as code. Booleans are 1/0 and every value is an array of lanes.
internal sealed class FrameExpression
{
    sealed class ExpressionException : Exception { public ExpressionException(string message) : base(message) { } }

    string op, type, name, o, fn;
    double[] value;
    int[] comps;
    FrameExpression a, b, c;
    FrameExpression[] args;

    const int MaxNodes = 20000, MaxDepth = 400;
    static readonly Dictionary<string, int> Widths = new Dictionary<string, int> {
        {"float",1},{"int",1},{"bool",1},{"vec2",2},{"vec3",3},{"vec4",4},{"ivec2",2},{"ivec3",3},{"ivec4",4},
        {"bvec2",2},{"bvec3",3},{"bvec4",4},{"mat2",4},{"mat3",9},{"mat4",16}};
    static readonly string[] BinaryOperators = { "+", "-", "*", "/", "%", "<", ">", "<=", ">=", "&&", "||", "==", "!=" };
    static readonly string[] Reductions = { "length", "distance", "dot", "normalize", "cross", "KeySpline" };
    static readonly string[] Elementwise = { "abs", "sign", "floor", "ceil", "fract", "sin", "cos", "tan", "asin", "acos", "atan", "exp", "log", "exp2", "log2", "sqrt", "inversesqrt", "radians", "degrees", "mod", "min", "max", "clamp", "mix", "step", "smoothstep", "pow", "round", "trunc" };
    static readonly string[] ClockNames = { "hostSpeed", "u_global_time", "u_total_time", "u_frame_rate", "originalResolution" };

    /// Parses and validates a deserialized expression tree; throws when it is not accepted.
    public static FrameExpression Parse(object tree)
    {
        int count = 0;
        return Parse(tree, 0, ref count);
    }

    static FrameExpression Parse(object tree, int depth, ref int count)
    {
        var node = tree as IDictionary<string, object>;
        if (node == null || ++count > MaxNodes || depth > MaxDepth) throw new Exception("Invalid frame expression");
        var result = new FrameExpression { op = Text(node, "op"), type = Text(node, "type"), name = Text(node, "name"), o = Text(node, "o"), fn = Text(node, "fn") };
        if (node.ContainsKey("value")) result.value = Lanes(node["value"]);
        if (node.ContainsKey("comps")) result.comps = Indices(node["comps"]);
        result.a = Child(node, "a", depth, ref count);
        result.b = Child(node, "b", depth, ref count);
        result.c = Child(node, "c", depth, ref count);
        if (node.ContainsKey("args"))
        {
            var list = new List<FrameExpression>();
            foreach (object child in Items(node["args"])) list.Add(Parse(child, depth + 1, ref count));
            result.args = list.ToArray();
        }
        if (!result.Valid()) throw new Exception("Invalid frame expression");
        return result;
    }

    static FrameExpression Child(IDictionary<string, object> node, string key, int depth, ref int count)
    {
        return node.ContainsKey(key) && node[key] != null ? Parse(node[key], depth + 1, ref count) : null;
    }
    static string Text(IDictionary<string, object> node, string key)
    {
        object value;
        return node.TryGetValue(key, out value) ? value as string : null;
    }
    static IEnumerable Items(object value)
    {
        if (value is string || !(value is IEnumerable)) throw new Exception("Invalid frame expression");
        return (IEnumerable)value;
    }
    static double Number(object value)
    {
        if (value is bool) return (bool)value ? 1 : 0;
        if (value is decimal) return double.Parse(((decimal)value).ToString(CultureInfo.InvariantCulture), CultureInfo.InvariantCulture);
        if (value is int || value is long || value is double) return Convert.ToDouble(value, CultureInfo.InvariantCulture);
        throw new Exception("Invalid frame expression");
    }
    static double[] Lanes(object value)
    {
        if (value is string || !(value is IEnumerable)) return new[] { Number(value) };
        var lanes = new List<double>();
        foreach (object lane in (IEnumerable)value) lanes.Add(Number(lane));
        if (lanes.Count < 1 || lanes.Count > 16) throw new Exception("Invalid frame expression");
        return lanes.ToArray();
    }
    static int[] Indices(object value)
    {
        var indices = new List<int>();
        foreach (object item in Items(value))
        {
            double index = Number(item);
            if (index < 0 || index >= 16 || index != Math.Floor(index)) throw new Exception("Invalid frame expression");
            indices.Add((int)index);
        }
        return indices.ToArray();
    }

    bool Valid()
    {
        if (type == null || !Widths.ContainsKey(type)) return false;
        switch (op)
        {
            case "const": return value != null;
            case "uniform": return Array.IndexOf(ClockNames, name) >= 0;
            case "bin": return Array.IndexOf(BinaryOperators, o) >= 0 && a != null && b != null;
            case "un": return (o == "!" || o == "-") && a != null;
            case "sel": return a != null && b != null && c != null;
            case "swz": return a != null && comps != null && comps.Length >= 1;
            case "ctor": return args != null && args.Length >= 1;
            case "call": return args != null && (Array.IndexOf(Reductions, fn) >= 0 || Array.IndexOf(Elementwise, fn) >= 0);
            default: return false;
        }
    }

    /// First lane of the expression at `time`; NaN when it cannot be evaluated.
    public static double Evaluate(FrameExpression expression, TextureClock clock, double time)
    {
        try
        {
            double[] result = expression.Value(clock, time);
            return result.Length > 0 ? result[0] : double.NaN;
        }
        catch (ExpressionException) { return double.NaN; }
    }

    static bool IsInt(string type) { return type == "int" || type.StartsWith("ivec", StringComparison.Ordinal); }
    static bool IsMatrix(string type) { return type.StartsWith("mat", StringComparison.Ordinal); }
    static bool Truthy(double value) { return value != 0 && !double.IsNaN(value); }
    static double Flag(bool value) { return value ? 1 : 0; }
    static double[] Truncated(double[] values)
    {
        for (int i = 0; i < values.Length; i++) values[i] = Math.Truncate(values[i]);
        return values;
    }

    double[] Value(TextureClock clock, double time)
    {
        switch (op)
        {
            case "const": return (double[])value.Clone();
            case "uniform": return Uniform(clock, time);
            case "bin": return Binary(a.Value(clock, time), b.Value(clock, time));
            case "un":
                double[] operand = a.Value(clock, time);
                if (o == "!") return new[] { Flag(!Truthy(operand[0])) };
                for (int i = 0; i < operand.Length; i++) operand[i] = -operand[i];
                return operand;
            case "sel": return Truthy(c.Value(clock, time)[0]) ? a.Value(clock, time) : b.Value(clock, time);
            case "swz":
                double[] source = a.Value(clock, time);
                var picked = new double[comps.Length];
                for (int i = 0; i < comps.Length; i++) picked[i] = comps[i] < source.Length ? source[comps[i]] : double.NaN;
                return picked;
            case "ctor": return Construct(Arguments(clock, time));
            default: return Call(Arguments(clock, time));
        }
    }

    double[][] Arguments(TextureClock clock, double time)
    {
        var values = new double[args.Length][];
        for (int i = 0; i < args.Length; i++) values[i] = args[i].Value(clock, time);
        return values;
    }

    double[] Uniform(TextureClock clock, double time)
    {
        if (name == "hostSpeed") return new[] { clock.effectSpeed };
        if (name == "u_global_time") return new[] { time };
        if (name == "u_total_time") return new[] { clock.duration };
        if (name == "u_frame_rate") return new[] { clock.fps };
        return new[] { clock.width, clock.height };
    }

    /// Applies `fn` lane by lane; single-lane values broadcast.
    static double[] Broadcast(double[][] values, Func<double[], double> fn)
    {
        int size = 0;
        foreach (var lanes in values) size = Math.Max(size, lanes.Length);
        var result = new double[size];
        var row = new double[values.Length];
        for (int i = 0; i < size; i++)
        {
            for (int j = 0; j < values.Length; j++) row[j] = values[j].Length == 1 ? values[j][0] : (i < values[j].Length ? values[j][i] : double.NaN);
            result[i] = fn(row);
        }
        return result;
    }

    double[] Binary(double[] x, double[] y)
    {
        if (o == "*" && (IsMatrix(a.type) || IsMatrix(b.type)) && x.Length > 1 && y.Length > 1)
            return MatrixProduct(x, y, a.type, b.type);
        if (o == "==" || o == "!=")
        {
            bool equal = true;
            for (int i = 0; i < x.Length; i++) equal &= i < y.Length && x[i] == y[i];
            return new[] { Flag(o == "==" ? equal : !equal) };
        }
        bool integer = IsInt(type);
        double[] result = Broadcast(new[] { x, y }, v => Arithmetic(v[0], v[1], integer));
        return integer ? Truncated(result) : result;
    }

    double Arithmetic(double x, double y, bool integer)
    {
        switch (o)
        {
            case "+": return x + y;
            case "-": return x - y;
            case "*": return x * y;
            case "/":
                if (!integer) return x / y;
                if (y == 0) throw new ExpressionException("division by zero");
                return Math.Truncate(x / y);
            case "%": return x % y;
            case "<": return Flag(x < y);
            case ">": return Flag(x > y);
            case "<=": return Flag(x <= y);
            case ">=": return Flag(x >= y);
            case "&&": return Flag(Truthy(x) && Truthy(y));
            default: return Flag(Truthy(x) || Truthy(y));
        }
    }

    static double Dot(double[] x, double[] y)
    {
        double sum = 0;
        for (int i = 0; i < x.Length; i++) sum += x[i] * (i < y.Length ? y[i] : double.NaN);
        return sum;
    }

    static double[] MatrixProduct(double[] x, double[] y, string typeA, string typeB)
    {
        int n = (int)Math.Sqrt(Widths[IsMatrix(typeA) ? typeA : typeB]);
        Func<double[], int, double[]> column = (m, col) => { var r = new double[n]; Array.Copy(m, col * n, r, 0, n); return r; };
        Func<double[], int, double[]> row = (m, r) => { var v = new double[n]; for (int col = 0; col < n; col++) v[col] = m[col * n + r]; return v; };
        if (IsMatrix(typeA) && IsMatrix(typeB))
        {
            var product = new double[n * n];
            for (int i = 0; i < n * n; i++) product[i] = Dot(row(x, i % n), column(y, i / n));
            return product;
        }
        var result = new double[n];
        for (int i = 0; i < n; i++) result[i] = IsMatrix(typeA) ? Dot(row(x, i), y) : Dot(x, column(y, i));
        return result;
    }

    double[] Construct(double[][] values)
    {
        int size = Widths[type];
        var flat = new List<double>();
        foreach (var lanes in values) flat.AddRange(lanes);
        var result = new double[size];
        int n = (int)Math.Sqrt(size);
        for (int i = 0; i < size; i++)
        {
            if (IsMatrix(type) && values.Length == 1 && values[0].Length == 1) result[i] = i % n == i / n ? flat[0] : 0;
            else if (flat.Count == 1) result[i] = flat[0];
            else result[i] = i < flat.Count ? flat[i] : double.NaN;
        }
        if (IsInt(type)) return Truncated(result);
        if (type == "bool" || type.StartsWith("bvec", StringComparison.Ordinal))
            for (int i = 0; i < size; i++) result[i] = Flag(Truthy(result[i]));
        return result;
    }

    double[] Call(double[][] values)
    {
        double[] reduced = Reduce(values);
        if (reduced != null) return reduced;
        double[] result = Broadcast(values, v => Function(v));
        return IsInt(type) ? Truncated(result) : result;
    }

    double[] Reduce(double[][] v)
    {
        switch (fn)
        {
            case "length": return new[] { Math.Sqrt(Dot(v[0], v[0])) };
            case "distance":
                double[] d = Broadcast(new[] { v[0], v[1] }, p => p[0] - p[1]);
                return new[] { Math.Sqrt(Dot(d, d)) };
            case "dot": return new[] { Dot(v[0], v[1]) };
            case "normalize":
                double norm = Math.Sqrt(Dot(v[0], v[0]));
                return Broadcast(new[] { v[0] }, p => p[0] / norm);
            case "cross":
                double[] x = v[0], y = v[1];
                return new[] { x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0] };
            case "KeySpline": return new[] { KeySpline(v[0], v[1][0]) };
            default: return null;
        }
    }

    // The host's six-step Newton cubic Bezier easing.
    static double KeySpline(double[] p, double x)
    {
        double x1 = p[0], y1 = p[1], x2 = p[2], y2 = p[3];
        if (x1 == y1 && x2 == y2) return x;
        Func<double, double, double> ca = (a1, a2) => 1 - 3 * a2 + 3 * a1;
        Func<double, double, double> cb = (a1, a2) => 3 * a2 - 6 * a1;
        Func<double, double, double, double> bezier = (t, a1, a2) => ((ca(a1, a2) * t + cb(a1, a2)) * t + 3 * a1) * t;
        Func<double, double, double, double> slope = (t, a1, a2) => 3 * ca(a1, a2) * t * t + 2 * cb(a1, a2) * t + 3 * a1;
        double s, u = x;
        for (int i = 0; i < 6; i++)
        {
            s = slope(u, x1, x2);
            if (s == 0) break;
            u -= (bezier(u, x1, x2) - x) / s;
        }
        return bezier(u, y1, y2);
    }

    double Function(double[] v)
    {
        double x = v[0];
        switch (fn)
        {
            case "abs": return Math.Abs(x);
            case "sign": return x > 0 ? 1 : x < 0 ? -1 : x;
            case "floor": return Math.Floor(x);
            case "ceil": return Math.Ceiling(x);
            case "fract": return x - Math.Floor(x);
            case "sin": return Math.Sin(x);
            case "cos": return Math.Cos(x);
            case "tan": return Math.Tan(x);
            case "asin": return Math.Asin(x);
            case "acos": return Math.Acos(x);
            case "atan": return v.Length > 1 ? Math.Atan2(x, v[1]) : Math.Atan(x);
            case "exp": return Math.Exp(x);
            case "log": return Math.Log(x);
            case "exp2": return Math.Pow(2, x);
            case "log2": return Log2(x);
            case "sqrt": return Math.Sqrt(x);
            case "inversesqrt": return 1 / Math.Sqrt(x);
            case "radians": return x * Math.PI / 180;
            case "degrees": return x * 180 / Math.PI;
            case "mod": return x - v[1] * Math.Floor(x / v[1]);
            case "min": return Math.Min(x, v[1]);
            case "max": return Math.Max(x, v[1]);
            case "clamp": return Math.Min(Math.Max(x, v[1]), v[2]);
            case "mix": return x + (v[1] - x) * v[2];
            case "step": return v[1] < x ? 0 : 1;
            case "smoothstep":
                double t = Math.Min(Math.Max((v[2] - x) / (v[1] - x), 0), 1);
                return t * t * (3 - 2 * t);
            case "pow": return Math.Pow(x, v[1]);
            case "round": return Math.Floor(x + .5);
            default: return Math.Truncate(x);
        }
    }

    // Exact for powers of two, like the preview's Math.log2.
    static double Log2(double x)
    {
        double estimate = Math.Log(x) / Math.Log(2);
        double nearest = Math.Round(estimate);
        return !double.IsNaN(nearest) && !double.IsInfinity(nearest) && Math.Pow(2, nearest) == x ? nearest : estimate;
    }
}
