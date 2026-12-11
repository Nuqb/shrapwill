vec2 rotateUV(vec2 uv, float angle, vec2 center) {
    uv -= center;
    float s = sin(angle);
    float c = cos(angle);
    mat2 m = mat2(c, -s, s, c);
    uv = m * uv;
    uv += center;
    return uv;
}

vec4 FUNCNAME(vec2 tc) {
    vec2 uv = tc;
    float shakeX = PREFIX(uShakeX) * 0.7; // 进一步减少左右影响
    float shakeY = PREFIX(uShakeY) * 1.3; // 增强上下影响
    float rotation = PREFIX(uRotation) * 0.3; // 减少旋转
    float zoomFactor = PREFIX(uZoomFactor);
    
    // 八字形运动轨迹
    vec2 center = vec2(0.5 + shakeX * 0.3, 0.5 + shakeY * 0.5);
    
    // 应用旋转
    uv = rotateUV(uv, rotation, center);
    
    // 缩放处理
    uv = (uv - vec2(0.5)) / zoomFactor + center;
    
    // 边界检查
    if(uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
        return vec4(0.0);
    }
    
    return INPUT(uv);
}