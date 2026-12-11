import { describe, expect, it } from 'vitest';
import { capabilities } from '../capabilities';
import { buildCatalog, externalCapabilities } from './catalog';

const settings = { allowFootage: true, confirmRisky: true };

describe('outside AI app catalog', () => {
  it('offers every tool except chat-only ones, each with a reason', () => {
    const offered = new Set(buildCatalog(settings).tools.map((tool) => tool.name));
    for (const capability of capabilities) {
      if (capability.chatOnly)
        expect(capability.chatOnly.length, capability.name).toBeGreaterThan(20);
      else expect(offered, capability.name).toContain(capability.name);
    }
    expect(offered).not.toContain('ask_user');
  });

  it('hides footage tools unless footage access is on', () => {
    const names = externalCapabilities({ allowFootage: false }).map((tool) => tool.name);
    expect(names).not.toContain('view_frames');
    expect(names).not.toContain('get_transcript');
  });

  it('marks reading and risky tools', () => {
    const tools = Object.fromEntries(buildCatalog(settings).tools.map((tool) => [tool.name, tool]));
    expect(tools.get_project_overview.annotations.readOnlyHint).toBe(true);
    expect(tools.apply_edits.annotations.readOnlyHint).toBe(false);
    expect(tools.export_video.annotations.destructiveHint).toBe(true);
    expect(tools.export_video.inputSchema.type).toBe('object');
  });

  it('serves the manual and says approvals happen in Shrapwill', () => {
    const catalog = buildCatalog(settings);
    expect(catalog.resources.map((r) => r.uri)).toContain('shrapwill://manual/concepts');
    expect(catalog.instructions).toContain('approve them in Shrapwill');
    expect(catalog.instructions).not.toContain('ask_user');
  });
});
