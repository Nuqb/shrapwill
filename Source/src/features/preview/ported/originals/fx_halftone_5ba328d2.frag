float modF(float a,float b){
    return (a)-floor((a)/(b))*(b);
}

float RightshiftOperation(float a, int b){
    float m = 1.0;
    for(int i=0;i<b;i++){
        m *= 2.0;
    }       
    return floor(a/m);
}

float truncation(float a, int b){
    return modF((a),float(b));
}

vec3 calColor(int color){
    float color_red = truncation(RightshiftOperation(float(color), 16), 256);
	float color_green = truncation(RightshiftOperation(float(color), 8), 256);
	float color_blue = truncation(float(color), 256);
	vec3 colors = vec3(float(color_blue), float(color_green), float(color_red)) / 255.0;	
    return colors;
}

int modI(int a,int b){
	return (a)-((a)/(b))*(b);
}

int maxI(int a, int b)
{
    float x = float(a);
    float y = float(b);
    float m = x>y ? x : y;
   return int(m);
}

int LeftshiftOperation(int a,int b)
{
    //int m = 2^b;
    int m = 1;
    for(int i=0;i<b;i++)
        m *= 2;
    return a*m;
}

float sind(float a)
{   float PI = 3.1415926535897932384626433832795;
	float PI180 = float(PI / 180.0);
	return sin(a * PI180);
}

float cosd(float a)
{   float PI = 3.1415926535897932384626433832795;
	float PI180 = float(PI / 180.0);
	return cos(a * PI180);
}

float added(vec2 sh, float sa, float ca, vec2 c, float d)
{
	return 0.5 + 0.25 * cos((sh.x * sa + sh.y * ca + c.x) * d) + 0.25 * cos((sh.x * ca - sh.y * sa + c.y) * d);
}

vec4 FUNCNAME(vec2 tc) 
{   float PI = 3.1415926535897932384626433832795;
	float threshold = PREFIX(threshold);
	float alp = float(PREFIX(alpha))/100.0;
	float dotSize = PREFIX(size);

    vec3 inputColor = vec3(0.0,0.0,0.0)/255.0;//calColor(PREFIX(color)); 
	
	vec2 fragCoord = tc.xy * iResolution.xy;
	float coordX = fragCoord.x / iResolution.y;
	float coordY = fragCoord.y / iResolution.y;
	vec2 dstCoord = vec2(coordX, coordY);
	vec2 rotationCenter = vec2(0.1, 0.1);
	vec2 shift = dstCoord - rotationCenter;
	
	float angle = 45.0;
	float rasterPattern = added(shift, sind(angle), cosd(angle), rotationCenter, PI / dotSize * 680.0);
	vec4 orig = INPUT(tc);
        
	float avg = 0.2125 * orig.r + 0.7154 * orig.g + 0.0721 * orig.b;
    float gray = (rasterPattern * threshold + avg - threshold) / (1.0 - threshold);
    
	vec4 retcolor = vec4(gray+inputColor, orig.a);
	vec4 outcolor = mix(orig,retcolor,alp);
    outcolor.a = orig.a;
    outcolor.rgb *= outcolor.a;
	return outcolor;
}