import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { decoded, installation, parameters } from './source-resources.mjs';
import { blobPath, readManifest } from './source-pack/index.mjs';
import { packStore } from './source-pack-media.mjs';
import { titleSpline } from './text-bounce-shaders.mjs';

// These digests identify the original Running programs. Their texture bindings,
// blur passes and timing differ even when two definitions have the same uniforms.
const materialPrograms = new Map([
  ['5b5b6d1180cc0cdc08697a02e570be1b5718cc2ad969bbfd4495e39bec0275d0', 'eased-blur'],
  ['a80943f1f0c07d23d9d8892850e987f3096396b62c268632170c102e4d6cd04b', 'blur'],
  ['281d674b04516c0007b8785f99245dab7b27d7605928a6e052774a268d8ba8a7', 'blur'],
  ['11607c29da36bb36a2cb0cc1becede111ed42e889bd1dcf7731f5cc47ee1363f', 'blur'],
  ['7daae6505783e182a40613791045921cec6d50035bddbba2ec76463337d66df8', 'mask'],
  ['6af87694ff406c577062513f62338f01f5c3b2ce2ff95dca49195646c8a3ba54', 'mask'],
  ['474cfd78701c24aba23abbb5a16141cf884ee5cd0613ac917cf62d21566fb9d8', 'noise'],
]);

// The source texture already includes font shaping, outline, placement and
// formatting. Reduce its ink bounds once per draw, before fitting the material.
export const boundsPasses = [
  {
    size: [32, 32],
    format: 'rgba16f',
    inputs: [0],
    body: `vec4 FUNCNAME(vec2 tc){
    ivec2 size=textureSize(inputA,0);
    vec2 tile=floor(tc*32.);
    ivec2 lo=ivec2(floor(tile*vec2(size)/32.));
    ivec2 hi=ivec2(floor((tile+1.)*vec2(size)/32.));
    vec4 bounds=vec4(1.,1.,0.,0.);
    for(int y=lo.y;y<hi.y;y++) for(int x=lo.x;x<hi.x;x++){
      vec2 pixel=vec2(x,y);
      if(INPUT1((pixel+.5)/vec2(size)).a>0.){
        bounds.xy=min(bounds.xy,pixel/vec2(size));
        bounds.zw=max(bounds.zw,(pixel+1.)/vec2(size));
      }
    }
    return bounds;}`,
  },
  {
    size: [1, 1],
    format: 'rgba16f',
    inputs: [-1],
    body: `vec4 FUNCNAME(vec2 tc){
    vec4 bounds=vec4(1.,1.,0.,0.);
    for(int y=0;y<32;y++) for(int x=0;x<32;x++){
      vec4 tile=INPUT1((vec2(x,y)+.5)/32.);
      bounds.xy=min(bounds.xy,tile.xy);bounds.zw=max(bounds.zw,tile.zw);
    }
    return bounds;}`,
  },
];

export function blurPasses(source = 0, first = 2, offset = 1) {
  const shader = decoded(
    path.join(
      installation,
      'resources/wfx_effect/nle_default/BaseFilter/DualKawaseBlur/Data/DualKawaseBlur.frag',
    ),
  );
  return [2, 4, 8, 4, 2, 1].map((divisor, index) => {
    const size = [Math.floor(548 / divisor), Math.floor(308 / divisor)];
    const definitions = {
      calLayer: index < 3 ? 0 : 1,
      curIteration: index % 3,
      uIterations: 3,
      uBoundLeftX: 0,
      uBoundLeftY: 0,
      uBoundRightX: 1,
      uBoundRightY: 1,
      uOffset: offset,
      uViewSizeWidth: '(originalResolution.x>originalResolution.y?548.:308.)',
      uViewSizeHeight: '(originalResolution.x>originalResolution.y?308.:548.)',
    };
    const body = shader
      .replace(/PREFIX\((\w+)\)/g, (m, key) => String(definitions[key] ?? m))
      .replace('TransTc(tc)', 'tc');
    return { size, inputs: [index === 0 ? source : -(first + index), -2], body };
  });
}

export function materialProgram(script) {
  const code = script.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/\s+/g, '');
  return materialPrograms.get(createHash('sha256').update(code).digest('hex'));
}

export function regionShader(config, body) {
  const rectangle = 'vec4(box.x,1.-box.w,box.z-box.x,box.w-box.y)';
  const fragment =
    parameters(config).preamble +
    '\n' +
    body
      .replace(
        /(vec4\s+FUNCNAME\s*\([^)]*\)\s*\{)/,
        '$1\nvec4 box=INPUT2(vec2(0.5));\nif(any(lessThanEqual(box.zw,box.xy)))return vec4(0.);',
      )
      .replaceAll('PREFIX(orig_roi)', rectangle);
  return {
    kind: 'text_fx_' + config.GUID.replaceAll('-', '').toLowerCase(),
    family: 'title-animation',
    name: config.NAME,
    utility: true,
    status: 'shader',
    sceneInputs: 1,
    textures: [],
    preamble: '',
    body: fragment,
    passes: [...boundsPasses, { inputs: [0, -2], body: fragment }],
  };
}

const libraries = new Map();
function existingMedia(root) {
  if (libraries.has(root)) return libraries.get(root);
  const groups = new Map();
  for (const entry of readManifest('effects', { root }).entries) {
    if (entry.family !== 'title-animation') continue;
    for (const group of entry.textures ?? []) {
      if (
        group.format === 'video' &&
        group.browserFrames?.length &&
        group.browserFrames.every((frame) => fs.existsSync(blobPath(frame, { root })))
      ) {
        groups.set(group.files[0].sha256, group);
      }
    }
  }
  libraries.set(root, groups);
  return groups;
}
export function texture(file, store, root) {
  const asset = store.asset(file);
  if (!/\.(mp4|mov|webm)$/i.test(file)) return { files: [asset] };
  const groups = existingMedia(root);
  if (!groups.has(asset.sha256)) groups.set(asset.sha256, store.video(file));
  return { ...groups.get(asset.sha256), timing: 'progress' };
}

export function textMaterialShader(def, config, mode, root) {
  const store = packStore(root);
  const blur = mode === 'blur' || mode === 'eased-blur';
  const materials = blur ? config.TEXTURES.slice(0, 1) : config.TEXTURES.slice(0, 2);
  const textures = materials.map((t) =>
    texture(path.join(def.dir, path.basename(t.FILE)), store, root),
  );
  const reference = textures[mode === 'noise' ? 1 : 0];
  // Particle movies store the RGB plate above its grayscale matte. Noise images
  // and independent wipe-mask movies remain ordinary single-plane inputs.
  const particleInput = blur ? 2 : 3;
  const particle = textures[blur ? 0 : 1];
  const sampleParticle = `vec4 titleParticle(vec2 uv) {
    float y=clamp(uv.y,1.0/${particle.height}.,1.-1.0/${particle.height}.)*.5;
    vec3 rgb=INPUT${particleInput}(vec2(uv.x,y+.5)).rgb;
    float alpha=INPUT${particleInput}(vec2(uv.x,y)).r;
    return vec4(rgb*alpha,alpha);
  }\n`;
  const passes = [...boundsPasses, ...(blur ? blurPasses() : [])];
  const bindings = {
    uStep: '0',
    uAngle: '0.0',
    TexWidth: String(reference.width),
    TexHeight: String(reference === particle ? reference.height / 2 : reference.height),
    iPro: 'clamp(u_global_time*u_frame_rate/max(u_total_time*u_frame_rate-1.,1.),0.,1.)',
    RBoxTopLeft: 'vec2(titleBox.x,titleBox.w)',
    RBoxTopRight: 'titleBox.zw',
    RBoxBottomRight: 'vec2(titleBox.z,titleBox.y)',
    RBoxBottomLeft: 'titleBox.xy',
    textCenter: '((titleBox.xy+titleBox.zw)*0.5)',
  };
  if (mode === 'eased-blur')
    bindings.iPro = 'titleSpline(vec4(.49,.8,.5,.99),' + bindings.iPro + ')';
  const fragment =
    sampleParticle +
    (mode === 'eased-blur' ? titleSpline + '\n' : '') +
    parameters(config).preamble +
    '\n' +
    decoded(path.join(def.dir, config.OPENGL))
      .replace(new RegExp('\\bINPUT' + particleInput + '(?=\\s*\\()', 'g'), 'titleParticle')
      .replace(/PREFIX\((\w+)\)/g, (original, k) => bindings[k] ?? original)
      .replace(
        /(vec4\s+FUNCNAME\s*\([^)]*\)\s*\{)/,
        '$1\nvec4 titleBox=INPUT4(vec2(0.5));\nif(any(lessThanEqual(titleBox.zw,titleBox.xy)))return vec4(0.);',
      );
  passes.push({ inputs: [0, 2, blur ? -passes.length : 3, -2], body: fragment });
  return {
    kind: 'text_fx_' + config.GUID.replaceAll('-', '').toLowerCase(),
    family: 'title-animation',
    name: config.NAME,
    utility: true,
    status: 'shader',
    sceneInputs: 1,
    textures,
    passes,
    body: fragment,
    preamble: '',
  };
}
