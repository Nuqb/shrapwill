import fs from 'node:fs';
import path from 'node:path';
import { packStore } from './source-pack-media.mjs';
import { texture } from './text-material-shaders.mjs';

const movingParticle = `
  float edge=p*1.14-.07;
  vec4 src=sampleLine(uv)*smoothstep(-.07,.02,edge-uv.x);
  vec2 pos=(uv-vec2(edge,.5))*vec2(aspect,1.)/2.+.5;
  vec4 art=art1(pos)*smoothstep(0.,.1,p)*(1.-smoothstep(.85,1.,p));
  color=over(art,src);`;
const sparks = `
  float r=DIRECTION, edge=1.12*r-.06;
  vec4 src=sampleLine(uv)*smoothstep(-.12,.04,edge-uv.x);
  vec4 art=art1((uv-vec2(edge,.5))*vec2(aspect,1.)/2.4+.5);
  color=over(art*(1.-smoothstep(.8,1.,r))*smoothstep(0.,.11,r),src);`;
const lightning = `
  vec4 src=sampleLine(uv)*smoothstep(.0,.55,p);
  float light=sin(3.14159*p);
  vec4 bolt=art1((uv-vec2(.5))*vec2(.88,.57)+.5)*light;
  color=over(bolt,src);`;
const drifting = `
  float edge=1.15*p-.06;
  vec4 src=sampleLine(uv)*smoothstep(-.09,.03,edge-uv.x);
  vec4 flakes=art1((uv-vec2(edge,.5))*vec2(aspect,1.)/2.6+.5);
  color=over(flakes*sin(3.14159*p),src);`;
export const materialMotions = {
  text_in_Blue_Glow_Particle_In: movingParticle,
  text_in_White_Glow_Particle_In: movingParticle,
  text_in_Gold_Dust_Drifting_In_1: drifting,
  text_in_Flash_Particle_In: movingParticle,
  text_in_Snow_Drifting_In_1: drifting,
  text_in_snow_drifts_in: drifting,
  text_in_Glow_Flash_In: sparks.replace('DIRECTION', 'p'),
  text_out_Glow_Flash_Out: sparks.replace('DIRECTION', '1.-p'),
  text_in_Lightning_Glow_1: lightning,
  text_in_Lightning_Glow_2: lightning,
  text_in_Heart_Bounce_01: `float k=abs(sin(p*12.56637))*(1.-p);float head=floor(p*5.)/4.;vec2 v=(uv-vec2(head,-.24-k*.8))*vec2(aspect,1.)*1.35+.5;color=over(art1(v)*(1.-smoothstep(.83,1.,p)),sampleLine(uv)*smoothstep(-.05,.08,head+.20-uv.x));`,
  text_in_Heartbeat_Moment_FUKE: `float pulse=pow(abs(sin(p*9.42)),5.)*(1.-p);vec4 src=sampleLine((uv-.5)/(1.+.28*pulse)+.5);float halo=bloomAt(uv,.13)*(1.-p);vec4 hearts=over(art1((uv-.5)*vec2(.64,.39)+vec2(.5,.43)),art2((uv-.5)*vec2(.84,.47)+vec2(.5,.67)));color=over(src,over(hearts*(1.-p),vec4(vec3(1.,.27,.82)*halo,halo)))*smoothstep(0.,.12,p);`,
};
export function motionTextures(def, config, root) {
  const store = packStore(root);
  return config.TEXTURES.map((t) => {
    const name = path.basename(t.FILE);
    const pattern = name.match(/\[(\d+)\]/);
    if (pattern) {
      const count = Number(pattern[1]);
      return {
        files: Array.from({ length: count }, (_, i) =>
          store.asset(path.join(def.dir, name.replace(pattern[0], String(i).padStart(4, '0')))),
        ),
      };
    }
    const file = [name, name.replaceAll('_', ' ')]
      .map((n) => path.join(def.dir, n))
      .find((f) => fs.existsSync(f));
    if (!file) throw Error('Missing animation artwork ' + name);
    return texture(file, store, root);
  });
}
export function sampler(group, index) {
  const input = 'INPUT' + (index + 3);
  const packed = group.format === 'video' && group.height > group.width;
  const body = packed
    ? `vec3 rgb=${input}(vec2(uv.x,.5+.5*uv.y)).rgb;float a=${input}(vec2(uv.x,.5*uv.y)).r;return vec4(rgb*a,a);`
    : `return ${input}(uv);`;
  return `vec4 art${index + 1}(vec2 uv){if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec4(0.);${body}}`;
}
