import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import type { RunningApp } from './desktop';
import { expect, input, test } from './desktop';

const SHAPES = 500;
const FRAME_BUDGET_MS = Number(process.env['PUP_FRAME_BUDGET_MS'] ?? 16);
const IDLE_SECONDS = Number(process.env['PUP_IDLE_SECONDS'] ?? 15);

async function drawShapes(overlay: Page, count: number): Promise<void> {
  const tools = ['r', 'o', 'd', 'p', 'a'];
  for (const [index, key] of tools.entries()) {
    await overlay.keyboard.press(key);
    await delay(60);
    for (let i = index; i < count; i += tools.length) {
      const x = 20 + (i % 38) * 41;
      const y = 20 + Math.floor(i / 38) * 55;
      await overlay.mouse.move(x, y);
      await overlay.mouse.down();
      await overlay.mouse.move(x + 32, y + 40);
      await overlay.mouse.up();
    }
  }
}

/** Seconds of CPU used so far by every process of the app. */
async function cpuSeconds(app: RunningApp): Promise<number> {
  const pids = await app.electron.evaluate(({ app: self }) =>
    self.getAppMetrics().map(({ pid }) => pid),
  );
  const ticksPerSecond = Number(execFileSync('getconf', ['CLK_TCK'], { encoding: 'utf8' }));
  return pids
    .map((pid) => {
      const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').at(-1)?.split(' ') ?? [];
      return (Number(fields[11]) + Number(fields[12])) / ticksPerSecond;
    })
    .reduce((sum, seconds) => sum + seconds, 0);
}

async function idleCpuPercent(app: RunningApp): Promise<number> {
  await delay(2000);
  const before = await cpuSeconds(app);
  await delay(IDLE_SECONDS * 1000);
  return (((await cpuSeconds(app)) - before) / IDLE_SECONDS) * 100;
}

test(`draws within ${FRAME_BUDGET_MS} ms with ${SHAPES} shapes on screen`, async ({ launch }) => {
  const app = await launch();
  const overlay = await app.startDrawing();
  await drawShapes(overlay, SHAPES);
  await input.key('p');

  // The app paints in the frame that follows an event. A message posted from a later callback
  // of that same frame arrives once the frame's scripts, including the painting, have finished.
  await overlay.evaluate(() => {
    const samples: number[] = [];
    Object.assign(window, { samples });
    window.addEventListener('pointermove', (event) => {
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => samples.push(performance.now() - event.timeStamp);
        port2.postMessage(null);
      });
    });
  });
  const path = Array.from({ length: 400 }, (_, i): (string | number)[] => [
    'mousemove',
    Math.round(800 + Math.cos(i / 20) * (100 + i)),
    Math.round(400 + Math.sin(i / 20) * (100 + i / 2)),
    'sleep',
    0.008,
  ]);
  execFileSync(
    'xdotool',
    ['mousemove', 900, 400, 'mousedown', 1, ...path.flat(), 'mouseup', 1].map(String),
  );
  const samples = await overlay.evaluate(() =>
    (window as unknown as { samples: number[] }).samples.sort((a, b) => a - b),
  );
  const at = (share: number) => samples[Math.floor(samples.length * share)] ?? Infinity;
  test.info().annotations.push({
    type: 'latency',
    description: `${samples.length} moves, median ${at(0.5).toFixed(1)} ms, p95 ${at(0.95).toFixed(1)} ms`,
  });
  console.warn(test.info().annotations.at(-1)?.description);
  expect(samples.length).toBeGreaterThan(100);
  expect(at(0.95)).toBeLessThanOrEqual(FRAME_BUDGET_MS);
});

for (const withInk of [false, true]) {
  test(`uses under 1% of a core while idle ${withInk ? 'with' : 'without'} ink on screen`, async ({
    launch,
  }) => {
    test.setTimeout(IDLE_SECONDS * 1000 + 30_000);
    const app = await launch();
    if (withInk) {
      await app.startDrawing();
      await input.drag([200, 200], [300, 260], [400, 200]);
      await input.key('Escape');
    }
    const percent = await idleCpuPercent(app);
    console.warn(`Idle CPU ${withInk ? 'with' : 'without'} ink: ${percent.toFixed(2)}%`);
    expect(percent).toBeLessThan(1);
  });
}
