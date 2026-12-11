vec4 FUNCNAME(vec2 tc) {
    float blurStrength = PREFIX(BlurStrength) / 100.0;
    float focusRange = PREFIX(focusRange);
    vec2 focusCenter = PREFIX(focusCenter);
    
    vec4 original = INPUT1(tc);
    vec4 blurred = INPUT2(tc);
    
    float distanceToCenter = distance(tc, focusCenter);
    // 增强模糊过渡效果
    float focusFactor = smoothstep(0.0, focusRange * 0.7, distanceToCenter);
    focusFactor = pow(focusFactor, 0.7); // 调整曲线使模糊更明显
    
    // 增强模糊区域的混合效果
    return mix(original, blurred, focusFactor * blurStrength * 1.5);
}