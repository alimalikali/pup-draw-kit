import { describe, expect, it } from 'vitest';
import type { BoxShape, Point, Shape } from '../../../src/engine';
import {
  drawShape,
  hasDiagram,
  isBox,
  layoutLabel,
  tidyStroke,
  wrapText,
} from '../../../src/engine';
import { createEditor, NO_MODIFIERS, pt } from './harness';

const asBox = (shape: Shape | undefined): BoxShape => {
  if (!isBox(shape)) throw new Error('Expected a box');
  return shape;
};
const measure = (text: string, fontSize: number) => text.length * fontSize * 0.5;

/** A page with one box that has a label. */
function labelled(label = 'API') {
  const harness = createEditor();
  const box = harness.draw('rectangle', pt(100, 100), pt(220, 160));
  harness.editor.editCurrentText();
  harness.editor.commitText(label);
  return { ...harness, id: box.id, box: () => asBox(harness.editor.scene.lookup(box.id)) };
}

describe('labels', () => {
  it('open for the box that was just drawn, and undo as one step', () => {
    const { editor, box, requests } = labelled(' API ');
    expect(requests.at(-1)?.type).toBe('label');
    expect(box().label).toBe('API');
    editor.undo();
    expect(box()).not.toHaveProperty('label');
    editor.redo();
    expect(box().label).toBe('API');
  });

  it('move and resize with their box', () => {
    const { editor, box, drag } = labelled();
    editor.setTool('select');
    drag(pt(160, 130), pt(260, 130));
    expect(box()).toMatchObject({ x: 200, label: 'API' });
    drag(pt(326, 166), pt(386, 196));
    expect(box()).toMatchObject({ w: 180, h: 90, label: 'API' });
  });

  it('are edited by the text tool, a double click and Enter on a selection', () => {
    const { editor, box, click, requests } = labelled();
    editor.setTool('text');
    click(pt(160, 130));
    editor.commitText('Web');
    expect(box().label).toBe('Web');
    editor.setTool('select');
    expect(editor.editTextAt(pt(160, 130))).toBe(true);
    editor.commitText('');
    expect(box()).not.toHaveProperty('label');
    click(pt(160, 130));
    const before = requests.length;
    expect(editor.editCurrentText()).toBe(true);
    expect(requests).toHaveLength(before + 1);
  });

  it('are not forced on large frames, which get free text instead', () => {
    const { editor, draw, click, requests } = createEditor();
    draw('rectangle', pt(0, 0), pt(900, 600));
    editor.setTool('text');
    click(pt(300, 300));
    expect(requests.at(-1)).toMatchObject({ type: 'text', existing: null });
  });

  it('do not open without a box', () => {
    const { editor, draw } = createEditor();
    expect(editor.editCurrentText()).toBe(false);
    draw('pen', pt(0, 0), pt(50, 50));
    expect(editor.editCurrentText()).toBe(false);
    editor.commitText('late');
    expect(editor.scene.size).toBe(1);
  });

  it('are dropped when their box was removed in the meantime', () => {
    const { editor } = labelled();
    editor.editCurrentText();
    editor.clear();
    editor.commitText('late');
    expect(editor.scene.size).toBe(0);
  });

  it('wrap between words and shrink until they fit', () => {
    expect(wrapText('one two three', 35, (text) => text.length * 5)).toEqual(['one two', 'three']);
    expect(wrapText('a\nb', 100, (text) => text.length)).toEqual(['a', 'b']);
    const { box } = labelled();
    const short = layoutLabel(box(), 'API', measure);
    const long = layoutLabel(box(), 'a much longer label for this box', measure);
    expect(long.fontSize).toBeLessThan(short.fontSize);
    expect(long.lines.length).toBeGreaterThan(1);
    expect(long.lines.length * long.fontSize * 1.25).toBeLessThanOrEqual(long.area.h);
    const endless = layoutLabel(box(), 'x'.repeat(400), measure);
    expect(endless.fontSize).toBe(10);
  });

  it('have less room in an ellipse and a diamond', () => {
    const { box } = labelled();
    const widths = (['rectangle', 'ellipse', 'diamond'] as const).map(
      (kind) => layoutLabel({ ...box(), kind }, 'API', measure).area.w,
    );
    expect(widths).toEqual([...widths].sort((a, b) => b - a));
  });

  it('are painted in the middle of the shape', () => {
    const texts: { text: string; x: number; y: number }[] = [];
    const surface = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => {
        if (key === 'fillText') {
          return (text: string, x: number, y: number) => texts.push({ text, x, y });
        }
        if (key === 'measureText') return (text: string) => ({ width: text.length * 10 });
        return target[key] ?? (() => undefined);
      },
    });
    const { box } = labelled();
    const shape = box();
    drawShape(surface as never, shape, () => undefined);
    drawShape(surface as never, shape, () => undefined);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toEqual({ text: 'API', x: 145, y: 130 });
  });
});

describe('restyling', () => {
  it('changes open text at once and keeps its other settings', () => {
    const { editor, click, requests } = createEditor();
    editor.setTool('text');
    click(pt(10, 10));
    editor.setStyle({ color: '#30d158', width: 4, opacity: 1 });
    expect(requests.at(-1)).toMatchObject({ type: 'text', style: { color: '#30d158' } });
    editor.setStyle({ color: '#30d158', width: 8, opacity: 1 });
    expect(requests.at(-1)).toMatchObject({ fontSize: 44 });
    editor.commitText('hi');
    expect(editor.scene.all()[0]).toMatchObject({ fontSize: 44, style: { color: '#30d158' } });
  });

  it('keeps a colour change even when the words stay the same', () => {
    const { editor, click } = createEditor();
    editor.setTool('text');
    click(pt(10, 10));
    editor.commitText('hi');
    click(pt(12, 12));
    editor.setStyle({ color: '#30d158', width: 4, opacity: 1 });
    editor.commitText('hi');
    expect(editor.scene.all()).toHaveLength(1);
    expect(editor.scene.all()[0]?.style.color).toBe('#30d158');
  });

  it('recolours the box whose label is open', () => {
    const { editor, box, requests } = labelled();
    editor.editCurrentText();
    editor.setStyle({ color: '#30d158', width: 4, opacity: 1 });
    expect(requests.at(-1)).toMatchObject({ shape: { style: { color: '#30d158' } } });
    editor.commitText('API 2');
    expect(box()).toMatchObject({ label: 'API 2', style: { color: '#30d158' } });
  });

  it('keeps a highlighter wide and see-through', () => {
    const { editor, draw } = createEditor();
    const { id } = draw('highlighter', pt(0, 0), pt(100, 0));
    editor.setTool('select');
    editor.selectAll();
    editor.setStyle({ color: '#ff3b30', width: 8, opacity: 0.7 });
    const { style } = editor.scene.require(id);
    expect(style.width).toBe(40);
    expect(style.opacity).toBeCloseTo(0.28);
  });
});

describe('selecting', () => {
  it('moves a selected box from its outline, and resizes it from just outside', () => {
    const { editor, box, drag, click } = labelled();
    editor.setTool('select');
    click(pt(100, 130));
    drag(pt(101, 130), pt(151, 130));
    expect(box()).toMatchObject({ x: 150, w: 120 });
    drag(pt(144, 130), pt(124, 130));
    expect(box()).toMatchObject({ x: 130, w: 140 });
  });

  it('lets go when an empty part of the selection is clicked', () => {
    const { editor, draw, click } = createEditor();
    draw('pen', pt(0, 0), pt(100, 100));
    editor.setTool('select');
    editor.selectAll();
    click(pt(90, 10));
    expect(editor.selection.size).toBe(0);
  });
});

describe('a connector dropped on empty canvas', () => {
  const start = () => {
    const harness = labelled();
    harness.editor.setTool('connector');
    return harness;
  };

  it('adds the next box, joins it and asks for its label', () => {
    const { editor, drag, requests } = start();
    drag(pt(160, 130), pt(400, 130));
    const [first, next, line] = editor.scene.all();
    expect(asBox(next)).toMatchObject({ x: 340, y: 100, w: 120, h: 60, kind: 'rectangle' });
    expect(line).toMatchObject({ start: { shapeId: first?.id }, end: { shapeId: next?.id } });
    expect(requests.at(-1)).toMatchObject({ type: 'label', shape: { id: next?.id } });
    editor.commitText('DB');
    editor.undo();
    editor.undo();
    expect(editor.scene.size).toBe(1);
  });

  it('shows the box while dragging', () => {
    const { editor } = start();
    editor.pointerDown(pt(160, 130), NO_MODIFIERS, 0);
    editor.pointerMove([pt(400, 130)], NO_MODIFIERS, 1);
    expect(editor.liveShapes().map(({ kind }) => kind)).toEqual(['rectangle', 'connector']);
    editor.pointerMove([pt(190, 130)], NO_MODIFIERS, 2);
    expect(editor.liveShapes().map(({ kind }) => kind)).toEqual(['connector']);
  });

  it('stays loose with shift, and when it starts on empty canvas', () => {
    const { editor, drag } = start();
    drag(pt(160, 130), pt(400, 130), { shift: true });
    expect(editor.scene.size).toBe(2);
    drag(pt(600, 400), pt(800, 400));
    expect(editor.scene.size).toBe(3);
  });
});

describe('tidying a stroke', () => {
  const wobble = (i: number) => Math.sin(i * 1.7) * 2;
  const along = (from: Point, to: Point, count = 30): Point[] =>
    Array.from({ length: count }, (_, i) => ({
      x: from.x + ((to.x - from.x) * i) / count + wobble(i),
      y: from.y + ((to.y - from.y) * i) / count + wobble(i + 9),
    }));
  const loop = (rx: number, ry: number): Point[] =>
    Array.from({ length: 80 }, (_, i) => {
      const angle = (i / 78) * Math.PI * 2;
      return {
        x: 300 + Math.cos(angle) * rx + wobble(i),
        y: 300 + Math.sin(angle) * ry + wobble(i),
      };
    });
  const polygon = (...corners: Point[]): Point[] =>
    corners.slice(1).flatMap((to, i) => along(corners[i] ?? to, to));

  it.each([
    ['line', along(pt(0, 0), pt(300, 120))],
    ['ellipse', loop(120, 80)],
    ['ellipse', loop(200, 22)],
    ['rectangle', polygon(pt(0, 0), pt(200, 0), pt(200, 120), pt(0, 120), pt(0, 0))],
    ['diamond', polygon(pt(100, 0), pt(200, 70), pt(100, 140), pt(0, 70), pt(100, 0))],
  ] as const)('recognises a rough %s', (kind, points) => {
    expect(tidyStroke(points)?.kind).toBe(kind);
  });

  it('straightens a line that is almost level or upright', () => {
    expect(tidyStroke([pt(0, 0), pt(100, 2), pt(200, 5)])).toMatchObject({ end: { x: 200, y: 0 } });
    expect(tidyStroke([pt(0, 0), pt(2, 100), pt(5, 200)])).toMatchObject({ end: { x: 0, y: 200 } });
  });

  it.each([
    ['nothing', []],
    ['a dot', [pt(5, 5), pt(6, 6)]],
    ['an open curve', loop(100, 100).slice(0, 45)],
    ['a tiny loop', loop(5, 5)],
    ['a zigzag', polygon(pt(0, 0), pt(40, 90), pt(80, 0), pt(120, 90), pt(160, 0), pt(20, 10))],
  ])('leaves %s alone', (_name, points) => {
    expect(tidyStroke(points)).toBeNull();
  });

  it('replaces the stroke on release, and undo brings the stroke back first', () => {
    const { editor } = createEditor();
    const [first = pt(0, 0), ...rest] = loop(120, 80);
    editor.pointerDown(first, NO_MODIFIERS, 0);
    expect(editor.tidy()).toBe(false);
    editor.pointerMove(rest, NO_MODIFIERS, 1);
    expect(editor.tidy()).toBe(true);
    editor.pointerMove([pt(0, 0)], NO_MODIFIERS, 2);
    expect(editor.liveShapes().map(({ kind }) => kind)).toEqual(['ellipse']);
    editor.pointerUp(3);
    expect(editor.scene.all().map(({ kind }) => kind)).toEqual(['ellipse']);
    editor.undo();
    expect(editor.scene.all().map(({ kind }) => kind)).toEqual(['pen']);
    editor.undo();
    expect(editor.scene.size).toBe(0);
  });

  it('only applies to the pen', () => {
    const { editor } = createEditor();
    editor.setTool('highlighter');
    editor.pointerDown(pt(0, 0), NO_MODIFIERS, 0);
    editor.pointerMove(along(pt(0, 0), pt(300, 0)), NO_MODIFIERS, 1);
    expect(editor.tidy()).toBe(false);
  });
});

describe('Mermaid export', () => {
  it('writes connected shapes with their labels, forms and direction', () => {
    const { editor, draw } = createEditor();
    const label = (text: string) => {
      editor.editCurrentText();
      editor.commitText(text);
    };
    draw('rectangle', pt(0, 0), pt(100, 60));
    label('Web "app" #1');
    draw('ellipse', pt(300, 0), pt(400, 60));
    label('API\n<v2>');
    draw('diamond', pt(600, 0), pt(700, 60));
    draw('rectangle', pt(600, 300), pt(700, 360));
    label('Lonely');
    draw('rectangle', pt(0, 300), pt(100, 360));
    draw('pen', pt(0, 200), pt(50, 200));
    expect(editor.hasDiagram).toBe(false);
    expect(editor.toMermaid()).toBeNull();
    draw('connector', pt(50, 30), pt(350, 30));
    draw('connector', pt(350, 30), pt(650, 30));
    expect(editor.hasDiagram).toBe(true);
    expect(editor.toMermaid()).toBe(
      [
        '```mermaid',
        'flowchart LR',
        '  n1["Web #quot;app#quot; #35;1"]',
        '  n2(["API<br/>#lt;v2#gt;"])',
        '  n3{"n3"}',
        '  n4["Lonely"]',
        '  n1 --> n2',
        '  n2 --> n3',
        '```',
        '',
      ].join('\n'),
    );
  });

  it('runs top down for tall diagrams, and leaves loose ends out', () => {
    const { editor, draw } = createEditor();
    draw('rectangle', pt(0, 0), pt(100, 60));
    draw('rectangle', pt(0, 300), pt(100, 360));
    draw('connector', pt(50, 30), pt(50, 330));
    draw('connector', pt(50, 330), pt(400, 330), { shift: true });
    const text = editor.toMermaid();
    expect(text).toContain('flowchart TD');
    expect(text?.match(/-->/g)).toHaveLength(1);
    expect(hasDiagram([])).toBe(false);
  });
});
