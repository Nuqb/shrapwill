#define PI 3.14159265

float easeInOutExpo(float x) {
  return x == 0.0 
    ? 0.0 : x == 1.0 
    ? 1.0 : x < 0.5 
    ? pow(2.0, 20.0 * x - 10.0) / 2.0 
    : (2.0 - pow(2.0, -20.0 * x + 10.0)) / 2.0;
}

float easeInOutCubic(float x) {
return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0;
}

float easeInOutBack(float x) {
  float c1 = 1.70158;
  float c2 = c1 * 1.525;

  return x < 0.5
    ? (pow(2.0 * x, 2.0) * ((c2 + 1.0) * 2.0 * x - c2)) / 2.0
    : (pow(2.0 * x - 2.0, 2.0) * ((c2 + 1.0) * (x * 2.0 - 2.0) + c2) + 2.0) / 2.0;
}

float bezier(float t, vec2 p1, vec2 p2) {   
    vec2 p0 = vec2(0.0);
    vec2 p3 = vec2(0.0);
    vec2 q0 = mix(p0, p1, t);
    vec2 q1 = mix(p1, p2, t);
    vec2 q2 = mix(p2, p3, t);

    vec2 r0 = mix(q0, q1, t);
    vec2 r1 = mix(q1, q2, t);

    return mix(r0, r1, t).y;
}

float zoomFunc(float iglobalTime) {
  float process = 0.0;
  if (iglobalTime <= 0.2) {
    process = easeInOutExpo(iglobalTime/0.2);
    return process*0.6;
  } else if (iglobalTime <= 0.4) {
    process = easeInOutCubic((iglobalTime-0.2)/0.2);
    return process*0.4+0.6;
  } else {
    return max(1.0 - pow(abs(3.0*iglobalTime-1.25), 6.0), 0.0);
  }
}

float rotateFunc(float iglobalTime) {
  if (iglobalTime <= 0.2) {
    return easeInOutCubic(iglobalTime/0.2);
  } else if (iglobalTime <= 0.35) {
    return (1.0-easeInOutCubic((iglobalTime-0.2)/0.15));
  } else if (iglobalTime <= 0.65) {
    return (pow(abs(cos(PI*(2.0*((iglobalTime-0.35)/0.3)-1.0)/2.0)), 2.0)) * (-1.0);
  } else {
    return (pow(abs(cos(PI*(2.0*min((iglobalTime-0.65)/0.2, 1.0)-1.0)/2.0)), 3.5));
  }

}

vec4 FUNCNAME(vec2 tc) {
  vec2 uv = tc;
  float iGlobalTime = min((PREFIX(global_time) / PREFIX(total_time)) / 0.8, 1.0);
  float zoomProcess = min(1.0 - iGlobalTime, iGlobalTime) / 0.5;
  vec2 center = vec2(0.5);
  vec4 fragOutCol = vec4(0.0);
  float alpha = INPUT1(uv).a;

  // Move
  if (iGlobalTime <= 0.2) {
    center = mix(vec2(0.5), vec2(0.45, 0.5), smoothstep(0.0, 0.2, iGlobalTime));
  } else if (iGlobalTime <= 0.35) {
    center = mix(vec2(0.45, 0.5), vec2(0.5, 0.35), smoothstep(0.2, 0.35, iGlobalTime));
  } else if (iGlobalTime <= 0.62) {
    center = mix(vec2(0.5, 0.35), vec2(0.5, 0.65), smoothstep(0.35, 0.62, iGlobalTime));
  } else {
    center = mix(vec2(0.5, 0.65), vec2(0.5), smoothstep(0.62, 0.75, iGlobalTime));
  }

  // Zoom
  vec2 zoomUV = uv;
  zoomUV -= center;
  zoomUV *= 1.0 - 0.5 * zoomFunc(iGlobalTime);
  zoomUV += center;
  fragOutCol = INPUT1(zoomUV);

  // Rotate
  vec2 rotateUV = zoomUV * iResolution;
  float rotation = 0.3 * rotateFunc(iGlobalTime);
  rotateUV -= center * iResolution;
  vec4 rotateMat = vec4(cos(rotation), -sin(rotation), sin(rotation), cos(rotation));
  float new_x = rotateUV.x*rotateMat.x + rotateUV.y*rotateMat.z;
  float new_y = rotateUV.x*rotateMat.y + rotateUV.y*rotateMat.w;
  rotateUV = vec2(new_x, new_y);
  rotateUV += center * iResolution;
  rotateUV = rotateUV / iResolution;
  vec4 bloom = INPUT1(rotateUV);
  bloom = vec4(bloom.rgb * pow(2.0, PREFIX(Glow)/50.0), bloom.a);
  fragOutCol = mix(INPUT1(rotateUV), bloom, zoomFunc(iGlobalTime)*0.25);
  fragOutCol = mix(fragOutCol, INPUT2(rotateUV), PREFIX(blurProcess));
  fragOutCol *= alpha;

  return fragOutCol;
}