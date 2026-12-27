import { describe, expect, it } from 'vitest';
import type { BoxShape, EphemeralStroke, Shape, StrokeShape, Style } from '../../../src/engine';
import {
  AddShapes,
  distanceToPolyline,
  distanceToSegment,
  EphemeralInk,
  FADE_OUT_MS,
  History,
  hitsInterior,
  mapPoint,
  outlinePoint,
  pickShape,
  resizeBox,
  resizeShape,
  resolveLine,
  Scene,
  unionRects,
} from '../../../src/engine';
import { pt } from './harness';

const style: Style = { color: '#000000', width: 2, opacity: 1 };
const boxShape = (kind: BoxShape['kind'], id = kind, size = 100): BoxShape => ({
  id,
  kind,
  style,
  x: 0,
  y: 0,
  w: size,
  h: size,
});

describe('geometry', () => {
  it('measures distance to segments, including zero-length ones', () => {
    expect(distanceToSegment(pt(5, 5), pt(0, 0), pt(10, 0))).toBe(5);
    expect(distanceToSegment(pt(3, 4), pt(0, 0), pt(0, 0))).toBe(5);
    expect(distanceToPolyline(pt(0, 0), [])).toBe(Infinity);
  });

  it('unites rectangles', () => {
    expect(unionRects([])).toBeNull();
    expect(
      unionRects([
        { x: 0, y: 0, w: 10, h: 10 },
        { x: 20, y: 5, w: 10, h: 10 },
      ]),
    ).toEqual({ x: 0, y: 0, w: 30, h: 15 });
  });

  it('maps flat rectangles without dividing by zero', () => {
    expect(mapPoint(pt(5, 0), { x: 0, y: 0, w: 10, h: 0 }, { x: 0, y: 7, w: 20, h: 9 })).toEqual(
      pt(10, 7),
    );
  });

  it('flips a box dragged past its opposite side', () => {
    const from = { x: 0, y: 0, w: 100, h: 100 };
    const to = resizeBox(from, 'e', -150, 0, false);
    expect(resizeShape(boxShape('rectangle'), from, to)).toMatchObject({ x: -50, w: 50, h: 100 });
    expect(resizeBox(from, 'nw', 10, 20, false)).toEqual({ x: 10, y: 20, w: 90, h: 80 });
    expect(resizeBox(from, 'n', 0, -100, true)).toMatchObject({ w: 200, h: 200 });
  });

  it('resizes strokes and free lines with the selection', () => {
    const from = { x: 0, y: 0, w: 10, h: 10 };
    const to = { x: 0, y: 0, w: 20, h: 30 };
    const pen: StrokeShape = { id: 'p', kind: 'pen', style, points: [pt(0, 0), pt(10, 10)] };
    expect(resizeShape(pen, from, to)).toMatchObject({ points: [pt(0, 0), pt(20, 30)] });
    const line: Shape = {
      id: 'l',
      kind: 'line',
      style,
      start: { point: pt(0, 0) },
      end: { point: pt(10, 10) },
    };
    expect(resizeShape(line, from, to)).toMatchObject({ end: { point: pt(20, 30) } });
  });
});

describe('outlines and picking', () => {
  it('finds where a connector meets each kind of outline', () => {
    const diagonal = pt(1050, 1050);
    expect(outlinePoint(boxShape('rectangle'), diagonal)).toEqual(pt(104, 104));
    expect(outlinePoint(boxShape('ellipse'), diagonal).x).toBeCloseTo(50 + 54 / Math.SQRT2);
    expect(outlinePoint(boxShape('diamond'), diagonal).x).toBeCloseTo(77);
    expect(outlinePoint(boxShape('rectangle'), pt(50, 50))).toEqual(pt(50, 50));
  });

  it('knows the inside of each shape', () => {
    const corner = pt(10, 10);
    expect(hitsInterior(boxShape('rectangle'), corner)).toBe(true);
    expect(hitsInterior(boxShape('ellipse'), corner)).toBe(false);
    expect(hitsInterior(boxShape('diamond'), corner)).toBe(false);
    expect(hitsInterior(boxShape('diamond'), pt(200, 0))).toBe(false);
  });

  it('prefers the smaller shape when one is inside another', () => {
    const small = { ...boxShape('rectangle', 'rectangle', 40), id: 'small', x: 30, y: 30 };
    const large = boxShape('rectangle');
    expect(pickShape([small, large], pt(50, 50), 2, () => undefined)?.id).toBe('small');
    expect(pickShape([large, small], pt(50, 50), 2, () => undefined)?.id).toBe('small');
    expect(pickShape([large], pt(500, 50), 2, () => undefined)).toBeUndefined();
  });

  it('falls back safely when an attached shape is missing', () => {
    const line = {
      id: 'c',
      kind: 'connector',
      style,
      start: { shapeId: 'gone' },
      end: { point: pt(5, 5) },
    } as const;
    expect(resolveLine(line, () => undefined)).toEqual({ start: pt(0, 0), end: pt(5, 5) });
  });
});

describe('scene and history', () => {
  it('rejects unknown and duplicate ids', () => {
    const scene = new Scene();
    scene.insert(boxShape('rectangle'));
    expect(() => scene.insert(boxShape('rectangle'))).toThrow('Duplicate');
    expect(() => scene.require('nope')).toThrow('Unknown');
    expect(scene.indexOf('rectangle')).toBe(0);
  });

  it('caps the number of steps it remembers', () => {
    const scene = new Scene();
    const history = new History(scene, 2);
    for (const kind of ['rectangle', 'ellipse', 'diamond'] as const) {
      history.execute(new AddShapes([boxShape(kind)]));
    }
    expect([history.undo(), history.undo(), history.undo()]).toEqual([true, true, false]);
    expect(scene.size).toBe(1);
  });
});

describe('ephemeral ink', () => {
  const opacityOf = (strokes: EphemeralStroke[]) => strokes.map((s) => s.opacity);

  it('holds a stroke, fades it, then forgets it', () => {
    const ink = new EphemeralInk(1000);
    ink.begin('fade', style, pt(0, 0), 0);
    expect(opacityOf(ink.sample(99_999))).toEqual([1]);
    ink.end(100);
    expect(opacityOf(ink.sample(1100))).toEqual([1]);
    expect(opacityOf(ink.sample(1100 + FADE_OUT_MS / 2))).toEqual([0.5]);
    expect(ink.sample(1100 + FADE_OUT_MS)).toEqual([]);
    expect(ink.isActive).toBe(false);
  });

  it('shortens the laser trail as time passes', () => {
    const ink = new EphemeralInk();
    ink.extend([pt(1, 1)], 0);
    ink.end(0);
    ink.begin('laser', style, pt(0, 0), 0);
    ink.extend([pt(10, 0)], 500);
    expect(ink.sample(700)[0]?.points).toHaveLength(1);
    ink.end(700);
    expect(ink.sample(1200)).toEqual([]);
  });
});
