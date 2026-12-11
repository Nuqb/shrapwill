import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultExportOptions,
  exportFileName,
  exportSettings,
  exportedMessage,
  joinFolder,
  readExportOptions,
  withFormat,
} from './exportOptions';

const project = { width: 1920, height: 1080 };

afterEach(() => vi.unstubAllGlobals());

describe('export options', () => {
  it('keeps the codec one the container can hold', () => {
    const hevc = { ...defaultExportOptions, codec: 'hevc' as const };
    expect(withFormat(hevc, 'webm').codec).toBe('vp9');
    expect(withFormat(hevc, 'mov').codec).toBe('hevc');
    expect(withFormat(hevc, 'flac').codec).toBe('hevc');
  });

  it('uses the graphics card only when it can encode the codec', () => {
    const gpu = { ...defaultExportOptions, gpu: true, codec: 'hevc' as const };
    expect(exportSettings(gpu, project, ['software', 'h264_nvenc']).encoder).toBe('software');
    expect(exportSettings(gpu, project, ['software', 'hevc_qsv']).encoder).toBe('hevc_qsv');
    const audio = { ...gpu, kind: 'audio' as const };
    expect(exportSettings(audio, project, ['hevc_qsv'])).toMatchObject({
      encoder: 'software',
      format: 'mp3',
    });
  });

  it('scales to the chosen short edge', () => {
    const settings = exportSettings({ ...defaultExportOptions, resolution: 720 }, project, []);
    expect([settings.width, settings.height]).toEqual([1280, 720]);
  });

  it('builds a file name Windows accepts', () => {
    expect(exportFileName(' my: cut?. ', 'mp4')).toBe('my cut.mp4');
    expect(exportFileName('***', 'png')).toBe('Export.png');
    expect(joinFolder('G:/Videos', 'a.mp4')).toBe('G:/Videos\\a.mp4');
    expect(joinFolder('G:\\', 'a.mp4')).toBe('G:\\a.mp4');
  });

  it('names what finished exporting', () => {
    expect(exportedMessage('C:\\a.flac')).toBe('Your audio has been exported.');
    expect(exportedMessage(null)).toBe('Your video has been exported.');
  });

  it('replaces unknown remembered choices with defaults', () => {
    const stored = { kind: 'gif', formats: { video: 'webm', audio: 'ogg' }, codec: 'h264' };
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(stored) });
    const options = readExportOptions();
    expect(options.kind).toBe('video');
    expect(options.formats).toEqual({ video: 'webm', audio: 'mp3', image: 'png' });
    expect(options.codec).toBe('vp9');
  });
});
