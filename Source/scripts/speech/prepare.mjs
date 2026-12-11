import { createHash } from 'node:crypto';
import { mkdir, copyFile, readdir, rename, rm } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const source = resolve(import.meta.dirname, '../..');
const work = join(source, 'target', 'speech-input');
const output = join(source, 'target', 'speech-bundle');
const inputs = [
  {
    name: 'whisper.zip',
    url: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.3/whisper-bin-x64.zip',
    sha: 'd824b1e37599f882b396e73f1ee0bfd5d0529f700314c48311dcbd00b803321d',
  },
  {
    name: 'whisper-q5.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
    sha: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
  },
  {
    name: 'sherpa.tar.bz2',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.39/sherpa-onnx-v1.12.39-win-x64-shared-MT-Release-no-tts.tar.bz2',
    sha: '3b9a6fded42116391de0fae58393c213783cd8460397522c2c0e68be7cd30c75',
  },
  {
    name: 'segmentation.tar.bz2',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2',
    sha: '24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488',
  },
  {
    name: 'speaker.onnx',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx',
    sha: 'f1ee61be04000b50392a63442e5dd9feaea7e81dddd494d3647cf1c3d88a1498',
  },
];

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const data of createReadStream(file)) hash.update(data);
  return hash.digest('hex');
}

async function prepareInput({ name, url, sha }) {
  const file = join(work, name);
  if ((await checksum(file).catch(() => '')) === sha) return;
  const partial = file + '.download';
  try {
    execFileSync('curl.exe', ['-fLSs', '--retry', '2', url, '-o', partial], { stdio: 'inherit' });
    if ((await checksum(partial)) !== sha) throw Error(`Speech checksum mismatch for ${name}`);
    await rename(partial, file);
  } finally {
    await rm(partial, { force: true });
  }
}

// Use Windows' bundled tar: a GNU tar earlier on PATH (e.g. Git Bash) reads `F:\...` as a remote host.
const windowsTar = join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe');

function extract(archive, files) {
  execFileSync(windowsTar, ['-xf', join(work, archive), '-C', work, ...files], {
    stdio: 'inherit',
  });
}

async function stageRuntime() {
  const programs = process.env['ProgramFiles(x86)'] || process.env.ProgramFiles;
  const locator = join(programs, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const install = execFileSync(
    locator,
    [
      '-latest',
      '-products',
      '*',
      '-requires',
      'Microsoft.VisualStudio.Component.VC.Redist.14.Latest',
      '-property',
      'installationPath',
    ],
    { encoding: 'utf8', windowsHide: true },
  ).trim();
  if (!install)
    throw Error('Install the Visual C++ Redistributable component of Visual Studio Build Tools.');
  const base = join(install, 'VC', 'Redist', 'MSVC');
  const versions = (await readdir(base)).filter((name) => /^\d+(\.\d+)+$/.test(name));
  versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  if (!versions.length) throw Error('No versioned Visual C++ redistributable was found.');
  const x64 = join(base, versions[0], 'x64');
  const folders = await readdir(x64);
  for (const [group, names] of [
    ['CRT', ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']],
    ['OpenMP', ['vcomp140.dll']],
  ]) {
    const folder = folders.find((name) =>
      new RegExp(`^Microsoft\\.VC\\d+\\.${group}$`, 'i').test(name),
    );
    if (!folder) throw Error(`Visual C++ ${group} redistributables are missing.`);
    for (const name of names) await copyFile(join(x64, folder, name), join(output, name));
  }
}

if (process.platform === 'win32' && process.arch === 'x64') {
  await mkdir(work, { recursive: true });
  await mkdir(output, { recursive: true });
  await Promise.all(inputs.map(prepareInput));
  const whisper = [
    'whisper-cli.exe',
    'whisper.dll',
    'ggml.dll',
    'ggml-base.dll',
    'ggml-cpu.dll',
  ].map((name) => 'Release/' + name);
  const sherpa = [
    'sherpa-onnx-c-api.dll',
    'onnxruntime.dll',
    'onnxruntime_providers_shared.dll',
  ].map((name) => 'sherpa-onnx-v1.12.39-win-x64-shared-MT-Release-no-tts/lib/' + name);
  const segmentation = 'sherpa-onnx-pyannote-segmentation-3-0/model.onnx';
  extract('whisper.zip', whisper);
  extract('sherpa.tar.bz2', sherpa);
  extract('segmentation.tar.bz2', [segmentation]);
  for (const file of [...whisper, ...sherpa, 'speaker.onnx']) {
    await copyFile(join(work, file), join(output, file.split('/').at(-1)));
  }
  await copyFile(join(work, 'whisper-q5.bin'), join(output, 'whisper.bin'));
  await copyFile(join(work, segmentation), join(output, 'segmentation.onnx'));
  await stageRuntime();
}
