#define PI 3.1415926

vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)),
             dot(p, vec2(269.5, 183.3)));
    return -1.0 + 2.0 * fract(sin(p)*43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    
    vec2 u = f*f*(3.0-2.0*f);
    
    return mix(mix(dot(hash22(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),
                   dot(hash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
               mix(dot(hash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
                   dot(hash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
               u.y);
}

vec4 applyUnderwaterColor(vec4 color, float intensity) {
    // Add blue-green tint
    vec3 tint = vec3(0.1, 0.4, 0.5);
    color.rgb = mix(color.rgb, color.rgb * tint, intensity * 0.7);
    
    // Reduce contrast and saturation
    float gray = dot(color.rgb, vec3(0.299, 0.587, 0.114));
    color.rgb = mix(color.rgb, vec3(gray), intensity * 0.3);
    
    return color;
}

vec4 FUNCNAME(vec2 tc) {
    float distortion = PREFIX(Distortion) / 100.0;
    float colorIntensity = PREFIX(ColorIntensity) / 100.0;
    float speed = PREFIX(Speed) / 50.0;
    float time = PREFIX(uTime) * speed;
    
    // Create distortion effect
    vec2 uv = tc;
    vec2 p = uv * 10.0;
    
    float wave1 = sin(p.x * 5.0 + time * 2.0) * 0.1;
    float wave2 = sin(p.y * 3.0 + time * 1.5) * 0.1;
    float wave3 = noise(p * 2.0 + time) * 0.05;
    
    uv.x += (wave1 + wave3) * distortion;
    uv.y += (wave2 + wave3) * distortion;
    
    // Get original and blurred images
    vec4 origColor = INPUT1(tc);
    vec4 blurColor = INPUT2(uv);
    
    // Mix based on distortion amount
    vec4 result = mix(origColor, blurColor, distortion * 0.5);
    
    // Apply underwater color effect
    result = applyUnderwaterColor(result, colorIntensity);
    
    // Add slight vignette
    vec2 center = tc - 0.5;
    float vignette = 1.0 - dot(center, center) * 0.5;
    result.rgb *= vignette;
    
    return result;
}