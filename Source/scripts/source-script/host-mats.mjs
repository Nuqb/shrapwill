// CPU image ("cvMat") host calls that appear in generated graphs: channel split/merge of
// video layers (MergeVideo), crops, and the human segmentation block. Each becomes a small
// GPU stage. Other OpenCV operations stay unavailable.
import { ir, unsupported, constantInt } from './values.mjs';
import { int, isConstant } from './ir.mjs';

const matOf = (value, run) => {
  if (value?.kind === 'mat') return value;
  if (value?.kind === 'channel') throw unsupported('unsupported-script:channel-as-image');
  return { kind: 'mat', node: run.context.filterNode(value, run) };
};
/** Assigns through an output argument (a variable passed by reference). */
function writeBack(context, expression, value) {
  if (!['name', 'member', 'index'].includes(expression?.k))
    throw unsupported('unsupported-script:output-argument');
  context.interpreter.assign(expression, value, context.frame, context.active);
}

export const matApi = {
  cvMat(argExprs, context) {
    context.args();
    return { kind: 'mat', node: { f: 'empty' } };
  },
  GetMat(argExprs, context) {
    const [source] = context.args();
    return matOf(source, this);
  },
  GetMatChannel(argExprs, context) {
    const [mat, , channel] = context.args();
    return {
      kind: 'channel',
      node: matOf(mat, this).node,
      channel: constantInt(channel, 'channel'),
    };
  },
  cv_merge(argExprs, context) {
    const args = context.args();
    const channels = args.slice(0, 4);
    if (channels.some((value) => value?.kind !== 'channel'))
      throw unsupported('requires-host-api:cv_merge');
    const node = {
      f: 'channels',
      sources: channels.map(({ node, channel }) => ({ node, channel })),
    };
    writeBack(context, argExprs[4], { kind: 'mat', node });
  },
  cv_copyTo(argExprs, context) {
    const [source] = context.args();
    writeBack(context, argExprs[1], matOf(source, this));
  },
  MaskBlend(argExprs, context) {
    const [, source, mask] = context.args();
    if (mask?.kind !== 'channel') throw unsupported('requires-host-api:MaskBlend');
    const image = matOf(source, this).node;
    const sources = [0, 1, 2].map((channel) => ({ node: image, channel }));
    sources.push({ node: mask.node, channel: mask.channel });
    writeBack(context, argExprs[0], { kind: 'mat', node: { f: 'channels', sources } });
  },
  /** Person segmentation of a scene through the shared scene analysis. */
  GetHuamnSegmanetGrayResult(argExprs, context) {
    const args = context.args();
    const source = this.context.filterNode(args[3], this);
    const node = this.context.personMask(source);
    writeBack(context, argExprs[0], { kind: 'filter', node });
    writeBack(context, argExprs[2], { kind: 'mat', node });
    return ir({ op: 'const', type: 'bool', value: true });
  },
};

/** Members of host values: `.clone`, `.rows`/`.cols`, FBO texture numbers. */
export function matMember(value, name) {
  if (value.kind === 'mat' && name === 'clone') return value;
  if (value.kind === 'fboref' && ['texture_num', 'depth_texture_num'].includes(name)) return value;
  return undefined;
}
export { int, isConstant };
