#define PI 3.14159265

vec4 FUNCNAME(vec2 tc)
{
    vec2 uv = tc;
    vec4 fragOutCol = vec4(1.0);
    vec2 center = vec2(0.5);
    float iGlobalTime = fract(PREFIX(global_time) / 5.0 * (1.0 + PREFIX(Speed)/100.0));
    vec2 onePixel = 1.0 / iResolution.xy;
    float zp = PREFIX(zoomProcess);
    float lp = PREFIX(lightProcess) * step(0.1, iGlobalTime);

    // if (PREFIX(stepType) == 0) {
    //     // // Move
    //     // uv.x -= sin(iGlobalTime*4.0*PI) * 0.4 * zp;
    //     // uv.y -= cos(iGlobalTime*4.0*PI) * 0.2 * zp;
    //     // // Shake
    //     // float shake = 10.0;
    //     // if (iGlobalTime > 0.2) shake = 20.0;
    //     // if (iGlobalTime > 0.5) shake = 10.0;
    //     // uv.x -= cos(iGlobalTime*shake*lp*PI) * 0.01;
    //     // uv.y += sin(iGlobalTime*shake*lp*PI) * 0.01;

    //     // // Zoom
    //     // vec2 zoomUV = uv;
    //     // center = vec2(PREFIX(center_x), PREFIX(center_y));
    //     // zoomUV -= center;
    //     // zoomUV *= (1.0 - zp);
    //     // zoomUV += center;
        
    //     // // Rotate
    //     // vec2 rotateUV = zoomUV * iResolution;
    //     // float rotation = 0.5 * PREFIX(rotateProcess);
    //     // rotateUV -= center * iResolution;
    //     // vec4 rotateMat = vec4(cos(rotation), -sin(rotation), sin(rotation), cos(rotation));
    //     // float new_x = rotateUV.x*rotateMat.x + rotateUV.y*rotateMat.z;
    //     // float new_y = rotateUV.x*rotateMat.y + rotateUV.y*rotateMat.w;
    //     // rotateUV = vec2(new_x, new_y);
    //     // rotateUV += center * iResolution;
    //     // rotateUV = rotateUV / iResolution;
    //     vec2 rotateUV = uv;
    //     // Shift 
    //     vec2 shiftUV = rotateUV;
    //     shiftUV.y = fract(shiftUV.y);
    //     vec4 shiftColor = INPUT2(vec2(shiftUV.x, shiftUV.y + onePixel.y * 5.0));
    //     fragOutCol = INPUT2(rotateUV);
    //     fragOutCol.r = shiftColor.r * lp + fragOutCol.r * (1.0 - lp);
    //     fragOutCol.g = shiftColor.g * lp + fragOutCol.g * (1.0 - lp);
    //     fragOutCol.rgb *= fragOutCol.a;

    // } else {
    //     //fragOutCol = INPUT2(uv);
    //     // Move
    //     uv.x -= sin(iGlobalTime*4.0*PI) * 0.4 * zp;
    //     uv.y -= cos(iGlobalTime*4.0*PI) * 0.2 * zp;
    //     // Shake
    //     float shake = 10.0;
    //     if (iGlobalTime > 0.2) shake = 20.0;
    //     if (iGlobalTime > 0.5) shake = 10.0;
    //     uv.x -= cos(iGlobalTime*shake*lp*PI) * 0.01;
    //     uv.y += sin(iGlobalTime*shake*lp*PI) * 0.01;

    //     // Zoom
    //     vec2 zoomUV = uv;
    //     center = vec2(PREFIX(center_x), PREFIX(center_y));
    //     zoomUV -= center;
    //     zoomUV *= (1.0 - zp);
    //     zoomUV += center;
        
    //     // Rotate
    //     vec2 rotateUV = zoomUV * iResolution;
    //     float rotation = 0.5 * PREFIX(rotateProcess);
    //     rotateUV -= center * iResolution;
    //     vec4 rotateMat = vec4(cos(rotation), -sin(rotation), sin(rotation), cos(rotation));
    //     float new_x = rotateUV.x*rotateMat.x + rotateUV.y*rotateMat.z;
    //     float new_y = rotateUV.x*rotateMat.y + rotateUV.y*rotateMat.w;
    //     rotateUV = vec2(new_x, new_y);
    //     rotateUV += center * iResolution;
    //     rotateUV = rotateUV / iResolution;

    //     // vec4 ori = INPUT1(rotateUV);
    //     // fragOutCol = INPUT2(rotateUV);
    //     // fragOutCol = mix(ori, fragOutCol, step(0.001, zp) * step(0.001, lp));

    //     // Shift 
    //     vec2 shiftUV = rotateUV;
    //     shiftUV.y = fract(shiftUV.y);
    //     vec4 shiftColor = INPUT1(vec2(shiftUV.x, shiftUV.y + onePixel.y * 5.0));
    //     fragOutCol = INPUT2(rotateUV);
    //     fragOutCol.r = shiftColor.r * lp + fragOutCol.r * (1.0 - lp);
    //     fragOutCol.g = shiftColor.g * lp + fragOutCol.g * (1.0 - lp);
    //     fragOutCol.rgb *= fragOutCol.a;
    // }

    // Move
    uv.x -= sin(iGlobalTime*4.0*PI) * 0.4 * zp;
    uv.y -= cos(iGlobalTime*4.0*PI) * 0.2 * zp;
    // Shake
    float shake = 10.0;
    if (iGlobalTime > 0.2) shake = 20.0;
    if (iGlobalTime > 0.5) shake = 10.0;
    uv.x -= cos(iGlobalTime*shake*lp*PI) * 0.01;
    uv.y += sin(iGlobalTime*shake*lp*PI) * 0.01;

    // Zoom
    vec2 zoomUV = uv;
    center = vec2(PREFIX(center_x), PREFIX(center_y));
    zoomUV -= center;
    zoomUV *= (1.0 - zp);
    zoomUV += center;
    
    // Rotate
    vec2 rotateUV = zoomUV * iResolution;
    float rotation = 0.5 * PREFIX(rotateProcess);
    rotateUV -= center * iResolution;
    vec4 rotateMat = vec4(cos(rotation), -sin(rotation), sin(rotation), cos(rotation));
    float new_x = rotateUV.x*rotateMat.x + rotateUV.y*rotateMat.z;
    float new_y = rotateUV.x*rotateMat.y + rotateUV.y*rotateMat.w;
    rotateUV = vec2(new_x, new_y);
    rotateUV += center * iResolution;
    rotateUV = rotateUV / iResolution;

    vec4 ori = INPUT1(rotateUV);
    // fragOutCol = INPUT2(rotateUV);
    // fragOutCol = mix(ori, fragOutCol, step(0.001, zp) * step(0.001, lp));

    // Shift 
    vec2 shiftUV = rotateUV;
    shiftUV.y = fract(shiftUV.y);
    vec4 shiftColor = INPUT2(vec2(shiftUV.x, shiftUV.y + onePixel.y * 15.0));
    fragOutCol = INPUT2(rotateUV);
    fragOutCol.r = shiftColor.r * lp + fragOutCol.r * (1.0 - lp);
    fragOutCol.g = shiftColor.g * lp + fragOutCol.g * (1.0 - lp);
    fragOutCol.rgb *= fragOutCol.a;
    // fragOutCol.r = shiftColor.r * 0.5 + fragOutCol.r * 0.5;
    // fragOutCol.g = shiftColor.g * 0.5 + fragOutCol.g * 0.5;
    // fragOutCol.rgb *= fragOutCol.a;
    // fragOutCol = mix(ori, fragOutCol, step(0.001, zp) * step(0.001, lp));
    fragOutCol = mix(ori, fragOutCol, step(0.001, PREFIX(blurProcess)) * step(0.001, PREFIX(Strength)));

    return fragOutCol;
}