import path from 'node:path';
import {
  decoded,
  deferGlobalInitializers,
  files,
  installation,
  parameters,
  read,
} from './source-resources.mjs';

/** Text transitions use the title as one input and transparent black as the other. */
export function installedTextTransitions() {
  const transitions = new Map();
  const root = path.join(installation, 'resources', 'wfx_effect', 'Transition');
  for (const file of files(root).filter((f) => f.toLowerCase().endsWith('.conf'))) {
    const config = JSON.parse(read(file));
    if (config.GUID && config.TRANSITION)
      transitions.set(config.GUID.toUpperCase(), { dir: path.dirname(file), config });
  }
  return transitions;
}

// GLSL form of the installed Roll_clockwise OpenCL kernel, in normalized coordinates.
const clockwise = `vec4 FUNCNAME(vec2 tc) {
  float phase = PREFIX(global_time) / PREFIX(total_time);
  float angle = atan(tc.y, tc.x) - (0.5 - phase) * 3.141592653589;
  return mix(INPUT1(tc), INPUT2(tc), smoothstep(0.0, 1.0, angle));
}`;

// The source program scrolls the complete line through the frame. Its Insert preview
// holds the line at its authored position between entry and exit.
const scrolls = new Map([
  ['B5B513BD-D6FF-4142-8265-0850B6BC4C16', ['vec2(-1.,0.)', false]],
  ['F2A199F6-44FE-48B3-84D0-D58DA2624421', ['vec2(1.,0.)', false]],
  ['6EEB6D91-A237-473C-9DCF-C754DE365085', ['vec2(0.,-1.)', false]],
  ['953621CC-6153-4BFD-850D-CA26E32E4E23', ['vec2(0.,1.)', false]],
  ['7A5B04FB-9AE0-46E7-B6CC-62BA64D8E16D', ['vec2(0.,-1.)', true]],
  ['09913F15-9C83-438F-A226-0EB26E8B8F7A', ['vec2(0.,1.)', true]],
]);

function scrollingTitle(animation, direction) {
  const guid = animation.stringParam.toUpperCase();
  const definition = scrolls.get(guid);
  if (!definition) return;
  const [axis, hold] = definition;
  const movement =
    direction === 'in'
      ? 'p-1.'
      : direction === 'out'
        ? 'p'
        : hold
          ? 'min(3.*p-1.,0.)+max(3.*p-2.,0.)'
          : '2.*p-1.';
  return {
    kind: 'text_scroll_' + guid.replaceAll('-', '').toLowerCase() + '_' + direction,
    name: animation.name,
    status: 'shader',
    utility: true,
    family: 'title-animation',
    sceneInputs: 1,
    textures: [],
    preamble: '',
    body: `vec4 FUNCNAME(vec2 tc) {
      float p=clamp(u_global_time/max(u_total_time-1./u_frame_rate,1./u_frame_rate),0.,1.);
      vec2 uv=tc-(${movement})*${axis};
      if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec4(0.);
      return INPUT1(uv);
    }`,
  };
}

export function textTransition(animation, direction, index) {
  if (animation?.type === 2) return scrollingTitle(animation, direction);
  if (animation?.type !== 4 || direction === 'loop') return;
  const guid = animation.stringParam.toUpperCase();
  const entry = index.get(guid);
  if (!entry) return;
  const { config, dir } = entry;
  let source;
  if (config.OPENGL) source = decoded(path.join(dir, path.basename(config.OPENGL)));
  else if (config.OPENCL === 'Roll_clockwise.cl') source = clockwise;
  if (!source || config.OPENGL_VERTEX || config.OPENGL_EFFECT || config.TEXTURES?.length) return;
  const transparent = direction === 'in' ? 'INPUT1' : 'INPUT2';
  const body = deferGlobalInitializers(source).body.replace(/\bINPUT[12](?=\s*\()/g, (name) =>
    name === transparent ? 'title_clear' : 'INPUT1',
  );
  return {
    kind: 'text_transition_' + guid.replaceAll('-', '').toLowerCase() + '_' + direction,
    name: animation.name,
    family: 'title-animation',
    utility: true,
    status: 'shader',
    sceneInputs: 1,
    textures: [],
    body: 'vec4 title_clear(vec2 uv){return vec4(0.0);}\n' + body,
    ...parameters(config),
  };
}
