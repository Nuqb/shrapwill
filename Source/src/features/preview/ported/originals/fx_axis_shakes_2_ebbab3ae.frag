#define PI 3.141592653589793

vec4 FUNCNAME(vec2 tc)
{
    vec2 uv = tc;
    vec4 resColor = vec4(0.0);
    vec2 offset = vec2(0.5);
    float iTime = PREFIX(global_time);
    float Ann = mix(45.0,-30.0, clamp(iTime/1.5,0.0,1.0));

    float Anim01 = PREFIX(EStretchAnim01);
    float Anim02 = PREFIX(EStretchAnim02);
    float Anim03 = PREFIX(EStretchAnim03);
    float Anim04 = PREFIX(EStretchAnim04);
    float Anim05 = PREFIX(EStretchAnim05);
    float Anim06 = PREFIX(EBounceAnim06);
    float bounceAngle = PREFIX(EBounceAngle);
    
    // 预计算三角函数值（只计算一次）
    float r = radians(Ann);
    float cosA = cos(r);
    float sinA = sin(r);
    
    uv -= offset;
    
    // 旋转坐标
    vec2 rotated;
    rotated.x = uv.x * cosA - uv.y * sinA;
    rotated.y = uv.x * sinA + uv.y * cosA;
    
    // 沿X轴拉伸
    rotated.x /= Anim06;
    
    // 逆旋转回原坐标系
    uv.x = rotated.x * cosA + rotated.y * sinA;
    uv.y = -rotated.x * sinA + rotated.y * cosA;
    
    uv += offset;

    resColor = INPUT1(vec2(uv.x,uv.y));




    return resColor;
}
