import { join } from 'node:path';
import { execa } from 'execa';

export const canSynthesize = process.platform === 'win32' || process.platform === 'darwin';

export async function speechFixture(dir: string, text: string) {
  if (process.platform === 'darwin') {
    const path = join(dir, 'speech.aiff');
    await execa('say', ['-o', path, text]);
    return path;
  }
  const path = join(dir, 'speech.wav');
  await execa(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Speech
    $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
    try {
      $voice.SetOutputToWaveFile($env:FIXTURE_WAV)
      $voice.Speak($env:FIXTURE_TEXT)
    } finally { $voice.Dispose() }
  `,
    ],
    { env: { FIXTURE_WAV: path, FIXTURE_TEXT: text } },
  );
  return path;
}
