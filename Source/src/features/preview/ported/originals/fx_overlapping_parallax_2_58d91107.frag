float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 d = abs(p) - b + r;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
float matt (vec2 uv){
    float result  = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    return result  ;
}

vec2 rotate45(vec2 p) {
    float angle = 0.785398;
    float c = cos(angle);
    float s = sin(angle);
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

vec4 FUNCNAME(vec2 tc) {
    vec4 resColor = vec4(0.0);
    
    float Intensity = float(PREFIX(Intensity)) / 100.0;
    int layerCount = PREFIX(LayerCount);
    layerCount = clamp(layerCount, 1, 6);
    
    float animScaleFactor = PREFIX(AnimScale);
    float globalScale = (0.6 + float(PREFIX(Scale)) * 0.01) * animScaleFactor;
    float boxSpacing = float(PREFIX(BoxSpacing)) / 100.0 * 0.3;
    float radiusParam = float(PREFIX(BoxRadius))+20.0;
    float boxRadiusScale = (radiusParam <= 50.0) 
        ? (0.3 + radiusParam / 50.0 * 0.7)
        : (1.0 + (radiusParam - 50.0) / 50.0 * 0.5);
    
    float animOffsetX = PREFIX(AnimOffsetX);
    vec2 globalOffset = vec2(
        (float(PREFIX(OffsetX)) ) / 3000.0,
        float(PREFIX(OffsetY)) / 3000.0
    );
    
    // 视差和透视控制
    float parallaxStrength = float(PREFIX(ParallaxStrength)) / 100.0;
    float perspectiveStrengthX = float(PREFIX(PerspectiveStrengthX)) / 100.0;
    float perspectiveStrengthY = float(PREFIX(PerspectiveStrengthY)) / 100.0;
    int parallaxReverse = PREFIX(ParallaxReverse);
    
    float bgParallax;
    if (parallaxReverse == 1) {
        bgParallax = 1.0 - 0.5 * parallaxStrength;
    } else {
        bgParallax = 1.0 + float(layerCount) * parallaxStrength;
    }
    
    vec2 bgTC = tc - globalOffset * bgParallax;
    
    float bgImageScale = 1.0 / (1.0 * globalScale);
    vec2 bgScaledTC = (bgTC - 0.5) * bgImageScale + 0.5;
    
    vec4 color = INPUT1(bgScaledTC) * matt(bgScaledTC);
    float bgBrightness = float(PREFIX(Layer0Brightness)) / 50.0;
    color.rgb *= bgBrightness;
    
    int colorInt = PREFIX(Color);
    vec3 glowColor = vec3(
        float((colorInt >> 16) & 0xFF) / 255.0,
        float((colorInt >> 8) & 0xFF) / 255.0,
        float(colorInt & 0xFF) / 255.0
    );
    
    vec2 resolution = vec2(iResolution.x, iResolution.y);
    float aspect = resolution.x / resolution.y;
    
    vec2 uv = tc - 0.5;
    uv.x *= aspect;
    
    uv -= globalOffset;
    
    float pixelSize = 1.0 / resolution.y;
    float aaRange = pixelSize * 0.00001;
    
    vec3 finalColor = color.rgb;
    float finalAlpha = color.a;
    bool pixelDrawn = false;
    
    for(int i = layerCount - 1; i >= 0; i--) {
        float layerIndex = (parallaxReverse == 1) ? float(i) : float(layerCount - 1 - i);
        float layerParallax = 1.0 + layerIndex * parallaxStrength;
        
        vec2 layerUV = uv - globalOffset * layerParallax;
        
        float perspectiveFactorX = layerUV.x * globalOffset.x * perspectiveStrengthX * 25.0;
        float perspectiveFactorY = layerUV.y * globalOffset.y * perspectiveStrengthY * 25.0;
        float perspectiveFactor = 1.0 + perspectiveFactorX + perspectiveFactorY;
        
        float layerScale = (1.0 - float(i) * boxSpacing) * globalScale * perspectiveFactor;
        
        vec2 rotatedUV = rotate45(layerUV);
        
        vec2 boxSize = vec2(0.54 * layerScale * boxRadiusScale);
        float cornerRadius = 0.12 * layerScale * boxRadiusScale;
        
        float dist = sdRoundBox(rotatedUV, boxSize, cornerRadius);
        
        float mask = smoothstep(aaRange, -aaRange, dist);
        
        float strokeWidth = 0.004;
        float strokeInner = smoothstep(aaRange, -aaRange, dist + strokeWidth);
        float strokeMask = mask - strokeInner;
        
        if(mask > 0.01 && !pixelDrawn) {
            vec2 layerTC = tc - globalOffset * layerParallax;
            
            float imageScale = 1.0 / ((1.0 - float(i) * 0.01) * globalScale * perspectiveFactor);
            
            vec2 scaledTC = (layerTC - 0.5) * imageScale + 0.5;
            
            vec4 layerImage = INPUT1(scaledTC) * matt(scaledTC);
            
            float brightness = 1.0;
            if(i == 0) brightness = float(PREFIX(Layer1Brightness)) / 50.0;
            else if(i == 1) brightness = float(PREFIX(Layer2Brightness)) / 50.0;
            else if(i == 2) brightness = float(PREFIX(Layer3Brightness)) / 50.0;
            else if(i == 3) brightness = float(PREFIX(Layer4Brightness)) / 50.0;
            else if(i == 4) brightness = float(PREFIX(Layer5Brightness)) / 50.0;
            else if(i == 5) brightness = float(PREFIX(Layer6Brightness)) / 50.0;
            
            layerImage.rgb *= brightness;
            
            float innerShadowSize = 0.1 * layerScale;
            float innerShadow = 1.0 - smoothstep(0.0, -innerShadowSize, dist);
            float shadowStrength = mix(1.0, 0.5, innerShadow * Intensity);
            
            vec3 shadedImage = layerImage.rgb * shadowStrength;
            
            float strokeHardMask = strokeMask * Intensity;
            vec3 layerContent = mix(shadedImage, glowColor, strokeHardMask);
            
            finalColor = mix(color.rgb, layerContent, mask);
            finalAlpha = mix(color.a, layerImage.a, mask);
            pixelDrawn = true;
        }
    }
    
    resColor.rgb = finalColor;
    resColor.a = finalAlpha;
    
    return resColor;
}
