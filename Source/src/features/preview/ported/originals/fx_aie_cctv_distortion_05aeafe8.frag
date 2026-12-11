float rand(vec2 co) {
    return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
}

vec4 FUNCNAME(vec2 tc) {
    float noiseIntensity = float(PREFIX(Noise)) / 100.0;
    float colorShift = float(PREFIX(ColorShift)) / 100.0;
    float scanLines = float(PREFIX(ScanLines)) / 100.0;
    float time = PREFIX(time);
    
    // 基础颜色
    vec4 color = INPUT1(tc);
    
    // 添加噪点
    float noise = rand(tc * time) * noiseIntensity;
    color.rgb += noise * 0.2;
    
    // 颜色偏移
    vec2 offset = vec2(colorShift * 0.01, 0.0);
    color.r = INPUT1(tc + offset).r;
    color.b = INPUT1(tc - offset).b;
    
    // 更细更柔和的扫描线效果
    float scanLine = sin(tc.y * iResolution.y * 1.5) * 0.3 + 0.7; // 增加频率，降低幅度
    color.rgb *= mix(1.0, scanLine, scanLines * 0.7); // 降低整体强度
    
    // 添加纹理噪点
    vec4 noiseTex = INPUT2(tc);
    color.rgb = mix(color.rgb, noiseTex.rgb, noiseIntensity * 0.3);
    
    // 降低饱和度模拟监控摄像头
    float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));
    color.rgb = mix(vec3(gray), color.rgb, 0.7);
    
    return color;
}