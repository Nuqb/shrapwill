import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { capabilities } from './capabilities';
import { draftActions } from './capabilities/draftActions';
import {
  actionCoverage,
  commandCoverage,
  editorActionCoverage,
  runnableActions,
  settingsCoverage,
  type Coverage,
} from './coverage';
import { manualTopics } from './manual';

const mainRs = readFileSync(new URL('../../../src-tauri/src/main.rs', import.meta.url), 'utf8');

/** Command names registered in main.rs `generate_handler!`. */
function registeredCommands() {
  const block = /generate_handler!\[([\s\S]*?)\]/.exec(mainRs)?.[1] ?? '';
  return block
    .split(',')
    .map((entry) => entry.trim().split('::').pop() ?? '')
    .filter(Boolean)
    .sort();
}

const maps: Record<string, Record<string, Coverage>> = {
  actions: actionCoverage,
  editorActions: editorActionCoverage,
  settings: settingsCoverage,
  commands: commandCoverage,
};
const names = new Set(capabilities.map((capability) => capability.name));
const manual = manualTopics.map((topic) => topic.text).join('\n');

describe('agent coverage', () => {
  it('runs every run_action command on the agent draft', () => {
    expect([...runnableActions].sort()).toEqual([...draftActions].sort());
  });

  it('lists every desktop command exactly', () => {
    const commands = registeredCommands();
    expect(commands.length).toBeGreaterThan(50);
    expect(Object.keys(commandCoverage).sort()).toEqual(commands);
  });

  it.each(Object.entries(maps))('maps %s to real tools or gives a reason', (_name, map) => {
    for (const [feature, coverage] of Object.entries(map)) {
      if ('tool' in coverage)
        expect(names, `${feature} → ${coverage.tool}`).toContain(coverage.tool);
      else expect(coverage.excluded.length, `${feature} needs a reason`).toBeGreaterThan(20);
    }
  });

  it('describes every tool well enough to use it', () => {
    expect(names.size).toBe(capabilities.length);
    for (const capability of capabilities) {
      expect(capability.name).toMatch(/^[a-z][a-z_]{2,63}$/);
      expect(capability.description.length, capability.name).toBeGreaterThanOrEqual(40);
      const schema = capability.schema as { type: string; properties: object; required: string[] };
      expect(schema.type).toBe('object');
      for (const field of schema.required) expect(Object.keys(schema.properties)).toContain(field);
      if (capability.risk === 'confirm') expect(capability.summary, capability.name).toBeDefined();
    }
  });

  it('teaches every tool in the manual', () => {
    for (const capability of capabilities)
      expect(manual, `docs/assistant should mention \`${capability.name}\``).toContain(
        `\`${capability.name}\``,
      );
  });

  it('has the manual topics the system prompt lists', () => {
    const ids = manualTopics.map((topic) => topic.id);
    for (const id of ['concepts', 'editing', 'workflows', 'limits']) expect(ids).toContain(id);
    for (const topic of manualTopics) expect(topic.text.length).toBeGreaterThan(200);
  });
});
