// Starts the packaged app and checks that it stays up without reporting errors.
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const SECONDS = 8;

const executables = {
  linux: () => 'release/linux-unpacked/pup-draw-kit',
  win32: () => 'release/win-unpacked/Pup Draw Kit.exe',
  darwin: () => {
    const folder = process.arch === 'arm64' ? 'mac-arm64' : 'mac';
    return `release/${folder}/Pup Draw Kit.app/Contents/MacOS/Pup Draw Kit`;
  },
};

const executable = executables[process.platform]?.();
if (!executable) throw new Error(`Unsupported platform: ${process.platform}`);

const profile = mkdtempSync(join(tmpdir(), 'pup-smoke-'));
const args = [`--user-data-dir=${profile}`, '--enable-logging=stderr'];
if (process.getuid?.() === 0) args.push('--no-sandbox');

let output = '';
let exit = null;
const app = spawn(executable, args);
app.stderr.on('data', (chunk) => (output += chunk));
app.stdout.on('data', (chunk) => (output += chunk));
app.on('error', (error) => (exit = error.message));
app.on('exit', (code, signal) => (exit ??= `exit code ${code}, signal ${signal}`));

await delay(SECONDS * 1000);
const failures = [
  exit !== null && `The app stopped early: ${exit}`,
  readdirSync(profile).length === 0 && 'The app never created its profile.',
  /Could not load the|Uncaught|UnhandledPromise/.test(output) && 'The app reported an error.',
].filter(Boolean);
app.kill();

if (failures.length > 0) {
  console.error([...failures, output].join('\n'));
  process.exit(1);
}
console.warn(`The packaged app ran for ${SECONDS} seconds without errors.`);
