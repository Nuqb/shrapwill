float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 d = abs(p) - b + r;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

float tvNoise(vec2 uv, float time) {
    return fract(sin(dot(uv + time, vec2(12.9898, 78.233))) * 43758.5453);
}

float matt (vec2 uv){
    float result  = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    return result  ;
}
vec4 FUNCNAME(vec2 tc) {
    vec4 resColor = vec4(0.0);
    
    float Intensity = 1.0;
    int layerCount = PREFIX(LayerCount);
    
    vec2 boxPositions[5];
    boxPositions[0] = vec2(float(PREFIX(Box1X)) / 100.0, float(PREFIX(Box1Y)) / 100.0);
    boxPositions[1] = vec2(float(PREFIX(Box2X)) / 100.0, float(PREFIX(Box2Y)) / 100.0);
    boxPositions[2] = vec2(float(PREFIX(Box3X)) / 100.0, float(PREFIX(Box3Y)) / 100.0);
    boxPositions[3] = vec2(float(PREFIX(Box4X)) / 100.0, float(PREFIX(Box4Y)) / 100.0);
    boxPositions[4] = vec2(float(PREFIX(Box5X)) / 100.0, float(PREFIX(Box5Y)) / 100.0);
    
    float boxSizes[5];
    float box1Param = float(PREFIX(Box1Size));
    boxSizes[0] = (box1Param <= 50.0) ? (0.2 + box1Param * 0.012) : (0.8 + (box1Param - 50.0) * 0.008);
    float box2Param = float(PREFIX(Box2Size));
    boxSizes[1] = (box2Param <= 50.0) ? (0.2 + box2Param * 0.012) : (0.8 + (box2Param - 50.0) * 0.008);
    float box3Param = float(PREFIX(Box3Size));
    boxSizes[2] = (box3Param <= 50.0) ? (0.2 + box3Param * 0.012) : (0.8 + (box3Param - 50.0) * 0.008);
    float box4Param = float(PREFIX(Box4Size));
    boxSizes[3] = (box4Param <= 50.0) ? (0.2 + box4Param * 0.012) : (0.8 + (box4Param - 50.0) * 0.008);
    float box5Param = float(PREFIX(Box5Size));
    boxSizes[4] = (box5Param <= 50.0) ? (0.2 + box5Param * 0.012) : (0.8 + (box5Param - 50.0) * 0.008);
    
    float baseScale = 1.0 + float(PREFIX(Scale)) * 0.01;
    float iTime = PREFIX(global_time);
    float speed = 1.0 + float(PREFIX(Speed)) * 0.19;
    float timeScale = 1.0 + speed * iTime * 0.02;
    float globalScale = baseScale * timeScale;
    float boxSpeedMultipliers[5];
    boxSpeedMultipliers[0] = 0.030;
    boxSpeedMultipliers[1] = 0.052;
    boxSpeedMultipliers[2] = 0.074;
    boxSpeedMultipliers[3] = 0.046;
    boxSpeedMultipliers[4] = 0.138;
    vec2 zoomCenter = vec2(0.5, 0.5);
    float boxSpacing = 0.15;
    float boxRadiusScale = 1.0;
    vec2 globalOffset = vec2(0.0, 0.0);
    
    float parallaxStrength = 1.0;
    float perspectiveStrengthX = 0.0;
    float perspectiveStrengthY = 0.0;
    int parallaxReverse = 1;
    
    float bgImageScale = 1.0 / globalScale;
    vec2 bgScaledTC = (tc - zoomCenter) * bgImageScale + zoomCenter;
    vec4 color = INPUT1(bgScaledTC) * matt(bgScaledTC);
    
    vec3 glowColor = vec3(1.0, 1.0, 1.0);
    
    vec2 resolution = vec2(iResolution.x, iResolution.y);
    float aspect = resolution.x / resolution.y;
    
    vec2 uv = tc - zoomCenter;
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
        
        float boxTimeScale = 1.0 + speed * iTime * boxSpeedMultipliers[i];
        float boxGlobalScale = baseScale * boxTimeScale;
        float layerScale = (1.0 - float(i) * boxSpacing) * boxGlobalScale * perspectiveFactor;
        
        vec2 fixedOffset = boxPositions[i];
        vec2 scaledOffset = fixedOffset * boxGlobalScale;
        vec2 layerUVWithOffset = layerUV + scaledOffset;
        
        float boxSizeScale = boxSizes[i];
        
        vec2 boxSize = vec2(0.54 * aspect * layerScale * boxRadiusScale * boxSizeScale, 0.54 * layerScale * boxRadiusScale * boxSizeScale);
        float cornerRadius = 0.04 * layerScale * boxRadiusScale * boxSizeScale;
        
        float dist = sdRoundBox(layerUVWithOffset, boxSize, cornerRadius);
        
        float mask = smoothstep(aaRange, -aaRange, dist);
        
        float strokeWidth = 0.002;
        float strokeInner = smoothstep(aaRange, -aaRange, dist + strokeWidth);
        float strokeMask = mask - strokeInner;
        
        if(mask > 0.01 && !pixelDrawn) {
            vec2 imageOffsets[5];
            imageOffsets[0] = vec2(-0.1, 0.2);
            imageOffsets[1] = vec2(0.2, 0.3);
            imageOffsets[2] = vec2(0.1, -0.2);
            imageOffsets[3] = vec2(0.1, -0.2);
            imageOffsets[4] = vec2(-0.1, -0.2);
            
            float imageScale = 1.0 / boxGlobalScale;
            vec2 scaledTC = (tc - zoomCenter) * imageScale + zoomCenter + imageOffsets[i];
            
            vec4 layerImage = INPUT1(scaledTC) * matt(scaledTC);
            
            float brightness = 1.0;
            if(i == 0) brightness = float(PREFIX(Layer1Brightness)) / 50.0;
            else if(i == 1) brightness = float(PREFIX(Layer2Brightness)) / 50.0;
            else if(i == 2) brightness = float(PREFIX(Layer3Brightness)) / 50.0;
            else if(i == 3) brightness = float(PREFIX(Layer4Brightness)) / 50.0;
            else if(i == 4) brightness = float(PREFIX(Layer5Brightness)) / 50.0;
            
            layerImage.rgb *= brightness;
            
            float innerShadowSize = 0.08 * layerScale;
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
    
    float tvLineIntensity = float(PREFIX(TVLineIntensity)) * 0.002;
    float tvNoiseIntensity = float(PREFIX(TVNoiseIntensity)) / 100.0;
    
    if(tvLineIntensity > 0.0 || tvNoiseIntensity > 0.0) {
        float iTime = PREFIX(global_time);
        
        if(tvLineIntensity > 0.0) {
            float moveOffset = iTime * 0.3;
            float yPos = tc.y + moveOffset;
            yPos = fract(yPos);
            
            float densityVar = tvNoise(vec2(floor(yPos * 50.0), 0.0), 0.0);
            float lineFreq = 100.0 + densityVar * 200.0;
            
            float linePattern = sin(yPos * lineFreq) * 0.5 + 0.5;
            float sharpLine = pow(linePattern, 30.0);
            
            float flicker = sin(iTime * 15.0 + yPos * 10.0) * 0.3 + 0.7;
            
            float lineEffect = sharpLine * tvLineIntensity * flicker;
            finalColor += vec3(lineEffect);
        }
        
        if(tvNoiseIntensity > 0.0) {
            float noise = tvNoise(tc * resolution, iTime * 10.0);
            float noiseEffect = noise * tvNoiseIntensity * 0.3;
            finalColor += vec3(noiseEffect);
        }
    }
    
    resColor.rgb = finalColor;
    resColor.a = finalAlpha;
    
    return resColor;
}