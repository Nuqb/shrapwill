import { call, saveProjectPath } from '../../bridge';
import { type Snapshot } from '../../types';
import type { ActionContext } from './types';
export async function create(ctx: ActionContext) {
  const {
    setLauncher,
    setSelected,
    setFrame,
    setPlaying,
    setNewOpen,
    projectName,
    aspect,
    fps,
    setSource,
    notify,
    update,
    safeToLeave,
  } = ctx;
  if (!(await safeToLeave())) return;
  const [num, den] = fps.split('/').map(Number);
  const dimensions =
    aspect === 'portrait' ? [1080, 1920] : aspect === 'square' ? [1080, 1080] : [1920, 1080];
  try {
    update(
      await call<Snapshot>('new_project', {
        name: projectName,
        width: dimensions[0],
        height: dimensions[1],
        fps: { num, den },
      }),
    );
    setLauncher(false);
    setNewOpen(false);
    setPlaying(false);
    setFrame(0);
    setSource(null);
    setSelected([]);
  } catch (e) {
    notify(String(e));
  }
}
export async function recoverProject(ctx: ActionContext) {
  const { setLauncher, setRecovery, notify, update, safeToLeave } = ctx;
  if (!(await safeToLeave())) return;
  try {
    update(await call<Snapshot>('recover_project'));
    setLauncher(false);
    setRecovery(false);
  } catch (e) {
    notify(String(e));
  }
}
export function discardRecovery(ctx: ActionContext) {
  const { setRecovery } = ctx;
  void call('discard_recovery');
  setRecovery(false);
}
export async function chooseProjectLocation(ctx: ActionContext, name: string) {
  try {
    return await saveProjectPath(name);
  } catch (error) {
    ctx.notify(String(error));
    return null;
  }
}

export async function applyProjectDetails(ctx: ActionContext, name: string, path: string | null) {
  if (!path || path === ctx.snap.path)
    return name === ctx.p.name || !!(await ctx.edit({ type: 'rename', name }));
  try {
    ctx.update(await call<Snapshot>('save', { path, name }));
    return true;
  } catch (error) {
    ctx.notify(String(error));
    return false;
  }
}
