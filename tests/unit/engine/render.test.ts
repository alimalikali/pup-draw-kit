import { describe, expect, it } from 'vitest';
import type { Shape, Style, Surface } from '../../../src/engine';
import {
  boxHandles,
  drawAdornments,
  drawEphemeral,
  drawLaserDot,
  drawShape,
} from '../../../src/engine';
import { pt } from './harness';

const style: Style = { color: '#ff0000', width: 4, opacity: 0.5 };

/** Records calls together with the alpha they were made with. */
function createRecorder() {
  const calls: { name: string; args: unknown[]; alpha: number }[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1 };
  const surface = new Proxy(state, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : (...args: unknown[]) => {
            calls.push({ name: key, args, alpha: target['globalAlpha'] as number });
          },
  }) as unknown as Surface;
  const names = () => calls.map((call) => call.name);
  return { surface, calls, names, state };
}

const draw = (shape: Shape) => {
  const recorder = createRecorder();
  drawShape(recorder.surface, shape, () => undefined);
  return recorder;
};

const line = (kind: 'line' | 'arrow', to = pt(100, 0)): Shape => ({
  id: 'l',
  kind,
  style,
  start: { point: pt(0, 0) },
  end: { point: to },
});

describe('drawShape', () => {
  it('draws a dot for one point and a curve for more', () => {
    expect(draw({ id: 'p', kind: 'pen', style, points: [pt(1, 1)] }).names()).toContain('arc');
    const curve = draw({ id: 'p', kind: 'pen', style, points: [pt(0, 0), pt(5, 5), pt(9, 0)] });
    expect(curve.names().filter((n) => n === 'quadraticCurveTo')).toHaveLength(2);
    expect(curve.names().filter((n) => n === 'stroke')).toHaveLength(1);
  });

  it('applies opacity once and restores the surface', () => {
    const { calls, names } = draw(line('line'));
    expect(calls.find((c) => c.name === 'stroke')?.alpha).toBe(0.5);
    expect(names()[0]).toBe('save');
    expect(names().at(-1)).toBe('restore');
  });

  it('adds a filled head to arrows only', () => {
    expect(draw(line('arrow')).names()).toContain('fill');
    expect(draw(line('line')).names()).not.toContain('fill');
    expect(draw(line('arrow', pt(0, 0))).names()).not.toContain('fill');
  });

  it('draws boxes, ellipses and each line of text', () => {
    const rect = { x: 0, y: 0, w: 10, h: 10 };
    expect(draw({ id: 'r', kind: 'rectangle', style, ...rect }).names()).toContain('closePath');
    expect(draw({ id: 'e', kind: 'ellipse', style, ...rect }).names()).toContain('ellipse');
    const text = draw({ id: 't', kind: 'text', style, text: 'a\nb', fontSize: 20, ...rect });
    expect(text.calls.filter((c) => c.name === 'fillText').map((c) => c.args)).toEqual([
      ['a', 0, 0],
      ['b', 0, 25],
    ]);
  });
});

describe('overlays', () => {
  it('draws fading ink with its own opacity and a tapering laser trail', () => {
    const { surface, calls } = createRecorder();
    const points = [pt(0, 0), pt(5, 0), pt(10, 0)];
    drawEphemeral(surface, [
      { kind: 'fade', style, points, opacity: 0.5 },
      { kind: 'laser', style, points, opacity: 1 },
    ]);
    const alphas = calls.filter((c) => c.name === 'stroke').map((c) => c.alpha);
    expect(alphas[0]).toBe(0.25);
    expect(alphas[1]).toBeLessThan(alphas[2] ?? 0);
  });

  it('draws the laser dot', () => {
    const { surface, names } = createRecorder();
    drawLaserDot(surface, pt(0, 0), '#ff0000');
    expect(names().filter((n) => n === 'fill')).toHaveLength(3);
  });

  it('draws only the adornments that are present', () => {
    const r = { x: 0, y: 0, w: 10, h: 10 };
    const none = createRecorder();
    const empty = { selection: null, handles: [], marquee: null, attachTarget: null };
    drawAdornments(none.surface, empty);
    expect(none.names()).not.toContain('strokeRect');
    const all = createRecorder();
    drawAdornments(all.surface, {
      selection: r,
      handles: boxHandles(r),
      marquee: r,
      attachTarget: r,
    });
    expect(all.names().filter((n) => n === 'strokeRect')).toHaveLength(3);
    expect(all.names().filter((n) => n === 'arc')).toHaveLength(8);
  });
});
