// Both renderers provide a bottom-origin texture. Pins use top-origin photo coordinates.
uniform vec4 puppetPins[32]; // x, y, radius and signed motion
uniform int puppetCount;
uniform vec3 puppetMotion; // horizontal amplitude, vertical amplitude, cycle in seconds
uniform vec4 puppetLocal[32]; // ellipse radii and signed displacement in image coordinates
uniform float puppetLocalAmount;
uniform float puppetDegrees[32];
uniform bool puppetPose;
uniform int cutPin;
uniform int cutCount;
uniform vec2 cutOutline[48];
uniform vec2 cutPivot;
uniform vec4 cutBounds;
uniform int puppetLink[32];
uniform vec2 puppetOffsets[32];
vec2 poseOffset(int i, float t) { return puppetOffsets[i]; }

// Blend inverse joint transforms. A pinned pixel follows its handle exactly,
// the span between handles bends, and the influence fades outside the joint.
vec2 connectedSource(vec2 uv, float time) {
    vec2 metric = iResolution / min(iResolution.x, iResolution.y);
    vec2 sum = vec2(0.0);
    float total = 1.0;
    for (int i = 0; i < puppetCount; ++i) {
        if(i==cutPin) continue;
        vec2 origin = puppetPins[i].xy;
        vec2 shift = poseOffset(i,time);
        vec2 delta = (uv - origin - shift) * metric;
        vec2 sourceDelta = delta;
        float radius = 0.25;
        int joint = puppetLink[i];
        if (joint >= 0) {
            vec2 bone = (origin - puppetPins[joint].xy) * metric;
            vec2 posed = bone + (shift - poseOffset(joint,time)) * metric;
            radius = clamp(1.45 * length(bone), 0.045, 0.8);
            if (dot(shift,shift)>0.0 && length(bone)>0.0001 && length(posed)>0.0001) {
                vec2 a = normalize(posed), b = normalize(bone);
                float c = dot(a,b), s = a.x*b.y-a.y*b.x;
                sourceDelta = vec2(c*delta.x-s*delta.y, s*delta.x+c*delta.y);
            }
        }
        float d2 = dot(delta,delta)/(radius*radius);
        float edge = max(0.0,1.0-d2);
        float weight = edge*edge/max(0.0000001,d2);
        sum += weight * (shift + (delta-sourceDelta)/metric);
        total += weight;
    }
    return uv - sum/total;
}
// Signed distance in source pixels and closest silhouette point for edge fill.
float outlineDistance(vec2 uv, out vec2 closest) {
    vec2 margin=3.0/iResolution;
    closest=uv;
    if(any(lessThan(uv,cutBounds.xy-margin)) || any(greaterThan(uv,cutBounds.zw+margin))) return 1e8;
    vec2 pos=uv*iResolution, a=cutOutline[cutCount-1]*iResolution;
    float best=1e20;
    bool inside=false;
    for(int i=0;i<cutCount;++i){
        vec2 b=cutOutline[i]*iResolution, line=b-a;
        vec2 q=a+line*clamp(dot(pos-a,line)/max(dot(line,line),0.000001),0.0,1.0);
        float d=dot(q-pos,q-pos);
        if(d<best){best=d;closest=q/iResolution;}
        if((a.y>pos.y)!=(b.y>pos.y) && pos.x<(b.x-a.x)*(pos.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
        a=b;
    }
    return (inside?-1.0:1.0)*sqrt(best);
}
vec4 cutoutComposite(vec2 uv,vec2 base,float time) {
    vec2 handle=puppetPins[cutPin].xy, shift=poseOffset(cutPin,time);
    vec2 bone=(handle-cutPivot)*iResolution, posed=bone+shift*iResolution;
    vec2 d=(uv-handle-shift)*iResolution;
    if(length(bone)>0.1 && length(posed)>0.1){
        vec2 a=normalize(posed), b=normalize(bone);
        float c=dot(a,b), s=a.x*b.y-a.y*b.x;
        d=vec2(c*d.x-s*d.y,s*d.x+c*d.y);
    }
    vec2 source=handle+d/iResolution, nearest;
    float dist=outlineDistance(source,nearest);
    float alpha=1.0-smoothstep(-0.7,0.7,dist);
    vec4 front=INPUT1(vec2(source.x,1.0-source.y));
    if(alpha>=1.0) return front;
    float hole=outlineDistance(base,nearest);
    // The still only contains the visible background. Extend the nearest
    // outside color into newly exposed pixels, leaving the rest untouched.
    if(hole<0.0 && dot(shift,shift)>0.0){
        vec2 outward=(nearest-base)*iResolution;
        base=nearest+2.5*outward/max(length(outward),0.001)/iResolution;
    }
    return mix(INPUT1(vec2(base.x,1.0-base.y)),front,alpha);
}
vec4 FUNCNAME(vec2 tc) {
    vec2 uv = vec2(tc.x, 1.0 - tc.y);
    vec2 destination=uv;
    if (puppetPose) uv = connectedSource(uv, PREFIX(global_time));
    if (puppetLocalAmount > 0.0) {
        float phase = 0.5 - 0.5 * cos(6.28318530718 * PREFIX(global_time) / puppetMotion.z);
        vec2 displacement = vec2(0.0);
        float influence = 0.0;
        for (int i = 0; i < puppetCount; ++i) {
            vec4 local = puppetLocal[i];
            if (local.y == 0.0) continue;
            vec2 relative = (uv - puppetPins[i].xy) / abs(local.xy);
            float edge = 1.0 - smoothstep(0.50, 1.0, length(relative));
            float progress = phase * puppetLocalAmount * puppetPins[i].w;
            vec2 shift = progress * local.zw;
            if (local.x < 0.0) {
                // One rigid transform for the head. Work in pixels so a turn on
                // a wide photograph preserves distances between facial features.
                vec2 radii = abs(local.xy);
                float degrees = puppetDegrees[i];
                vec2 pivot = puppetPins[i].xy + radii * vec2(-0.30 * sign(degrees), 0.68);
                vec2 v = (uv - shift - pivot) * iResolution;
                float angle = radians(degrees) * progress;
                float c = cos(angle), s = sin(angle);
                vec2 source = pivot + vec2(c*v.x + s*v.y, -s*v.x + c*v.y) / iResolution;
                // Carry the silhouette into its new pose and ease only the outer
                // seam back into the photograph, including the exposed old pose.
                float extent = min(length(relative), length((source - puppetPins[i].xy) / radii));
                edge = 1.0 - smoothstep(0.97, 1.40, extent);
                shift = uv - source;
            }
            displacement += edge * shift;
            influence += edge;
        }
        vec2 point = uv - displacement / max(influence, 1.0);
        if(cutPin>=0) return cutoutComposite(destination,point,PREFIX(global_time));
        return INPUT1(vec2(point.x, 1.0 - point.y));
    }
    if(cutPin>=0) return cutoutComposite(destination,uv,PREFIX(global_time));
    if (puppetPose) return INPUT1(vec2(uv.x, 1.0-uv.y));
    vec2 metric = iResolution / min(iResolution.x, iResolution.y);
    vec2 motion = 0.075 * puppetMotion.xy / metric *
        sin(6.28318530718 * PREFIX(global_time) / puppetMotion.z);
    float total = 1.0;
    float shift = 0.0;
    for (int i = 0; i < puppetCount; ++i) {
        vec4 pin = puppetPins[i];
        vec2 delta = (uv - pin.xy - motion * pin.w) * metric / pin.z;
        float d2 = dot(delta, delta);
        float falloff = max(0.0, 1.0 - d2);
        float weight = falloff * falloff / max(0.000001, d2);
        total += weight;
        shift += weight * pin.w;
    }
    vec2 point = uv - motion * (shift / total);
    return INPUT1(vec2(point.x, 1.0 - point.y));
}

