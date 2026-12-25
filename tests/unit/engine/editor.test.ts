import { describe, expect, it } from 'vitest';
import type { LineShape, Shape, ToolId } from '../../../src/engine';
import { resolveLine } from '../../../src/engine';
import { createEditor, NO_MODIFIERS, pt } from './harness';

type Harness = ReturnType<typeof createEditor>;

const box = (shape: Shape | undefined) => {
  if (!shape || !('w' in shape)) throw new Error('Expected a box');
  return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
};

describe('drawing', () => {
  it.each<ToolId>([
    'pen',
    'highlighter',
    'line',
    'arrow',
    'connector',
    'rectangle',
    'ellipse',
    'diamond',
  ])('adds a %s on release', (tool) => {
    const { editor, draw, changes } = createEditor();
    expect(draw(tool, pt(10, 10), pt(60, 40)).kind).toBe(tool);
    expect(changes.at(-1)?.type).toBe('append');
    expect(editor.liveShapes()).toEqual([]);
  });

  it('shows a draft while drawing and nothing in the scene', () => {
    const { editor } = createEditor();
    editor.setTool('rectangle');
    editor.pointerDown(pt(0, 0), NO_MODIFIERS, 0);
    editor.pointerMove([pt(20, 30)], NO_MODIFIERS, 1);
    expect(box(editor.liveShapes()[0])).toEqual({ x: 0, y: 0, w: 20, h: 30 });
    expect(editor.scene.size).toBe(0);
    expect(editor.isBusy).toBe(true);
  });

  it('keeps a dot for a single pen click but drops accidental boxes and lines', () => {
    const { editor, click } = createEditor();
    editor.setTool('pen');
    click(pt(5, 5));
    expect(editor.scene.size).toBe(1);
    for (const tool of ['rectangle', 'arrow'] as const) {
      editor.setTool(tool);
      click(pt(5, 5));
    }
    expect(editor.scene.size).toBe(1);
  });

  it('constrains shapes while shift is held', () => {
    const { draw, editor } = createEditor();
    expect(box(draw('rectangle', pt(100, 100), pt(60, 90), { shift: true }))).toEqual({
      x: 60,
      y: 60,
      w: 40,
      h: 40,
    });
    const line = draw('line', pt(0, 0), pt(100, 5), { shift: true }) as LineShape;
    expect(resolveLine(line, editor.lookup).end.y).toBeCloseTo(0);
    const pen = draw('pen', pt(0, 0), pt(5, 100), { shift: true });
    expect('points' in pen && pen.points).toHaveLength(2);
  });

  it('cancels a gesture without touching the scene', () => {
    const { editor } = createEditor();
    editor.pointerDown(pt(0, 0), NO_MODIFIERS, 0);
    editor.pointerMove([pt(20, 30)], NO_MODIFIERS, 1);
    editor.cancel();
    editor.pointerUp(2);
    expect(editor.scene.size).toBe(0);
    expect(editor.canUndo).toBe(false);
  });

  it('ignores movement without a button and a second press', () => {
    const { editor } = createEditor();
    editor.pointerMove([pt(1, 1)], NO_MODIFIERS, 0);
    editor.pointerMove([], NO_MODIFIERS, 0);
    editor.pointerUp(0);
    editor.pointerDown(pt(0, 0), NO_MODIFIERS, 0);
    editor.pointerDown(pt(9, 9), NO_MODIFIERS, 0);
    editor.pointerUp(1);
    expect(editor.scene.size).toBe(1);
  });
});

describe('fading ink', () => {
  it('never enters the scene or the history', () => {
    const { editor, drag } = createEditor();
    for (const tool of ['laser', 'fade'] as const) {
      editor.setTool(tool);
      drag(pt(0, 0), pt(50, 50));
    }
    expect(editor.ink.isActive).toBe(true);
    expect(editor.scene.size).toBe(0);
    expect(editor.canUndo).toBe(false);
    editor.clear();
    expect(editor.ink.isActive).toBe(false);
  });

  it('is dropped when the gesture is cancelled', () => {
    const { editor } = createEditor();
    editor.setTool('fade');
    editor.pointerDown(pt(0, 0), NO_MODIFIERS, 0);
    editor.cancel();
    expect(editor.ink.isActive).toBe(false);
  });
});

describe('eraser', () => {
  it('erases every shape crossed by one fast swipe as a single step', () => {
    const { editor, draw, drag } = createEditor();
    draw('line', pt(50, 0), pt(50, 100));
    draw('line', pt(150, 0), pt(150, 100));
    draw('line', pt(400, 0), pt(400, 100));
    editor.setTool('eraser');
    drag(pt(0, 50), pt(200, 50), { steps: 1 });
    expect(editor.scene.size).toBe(1);
    editor.undo();
    expect(editor.scene.size).toBe(3);
  });

  it('needs to touch the outline of a box, not its inside', () => {
    const { editor, draw, click } = createEditor();
    draw('rectangle', pt(0, 0), pt(200, 200));
    editor.setTool('eraser');
    click(pt(100, 100));
    expect(editor.scene.size).toBe(1);
    click(pt(0, 100));
    expect(editor.scene.size).toBe(0);
  });

  it('hides touched shapes before the button is released', () => {
    const { editor, draw } = createEditor();
    draw('line', pt(0, 0), pt(100, 0));
    editor.setTool('eraser');
    editor.pointerDown(pt(50, 0), NO_MODIFIERS, 0);
    expect(editor.staticShapes()).toEqual([]);
    expect(editor.liveShapes()).toEqual([]);
    editor.cancel();
    expect(editor.staticShapes()).toHaveLength(1);
  });
});

describe('selection', () => {
  const twoBoxes = (): Harness => {
    const harness = createEditor();
    harness.draw('rectangle', pt(0, 0), pt(100, 100));
    harness.draw('ellipse', pt(200, 0), pt(300, 100));
    harness.editor.setTool('select');
    return harness;
  };

  it('selects by click, toggles with shift and clears on empty space', () => {
    const { editor, click } = twoBoxes();
    click(pt(50, 50));
    expect([...editor.selection]).toEqual(['s1']);
    click(pt(250, 50), true);
    expect(editor.selection.size).toBe(2);
    click(pt(50, 50), true);
    expect([...editor.selection]).toEqual(['s2']);
    click(pt(600, 600));
    expect(editor.selection.size).toBe(0);
  });

  it('selects shapes inside a marquee', () => {
    const { editor, drag } = twoBoxes();
    drag(pt(-20, -20), pt(150, 150));
    expect([...editor.selection]).toEqual(['s1']);
  });

  it('moves the selection as one undoable step', () => {
    const { editor, drag } = twoBoxes();
    drag(pt(50, 50), pt(80, 90));
    expect(box(editor.scene.lookup('s1'))).toEqual({ x: 30, y: 40, w: 100, h: 100 });
    editor.undo();
    expect(box(editor.scene.lookup('s1'))).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });

  it('drags several shapes from the gap between them', () => {
    const { editor, drag } = twoBoxes();
    editor.selectAll();
    drag(pt(150, 50), pt(150, 70));
    expect(box(editor.scene.lookup('s1')).y).toBe(20);
    expect(box(editor.scene.lookup('s2')).y).toBe(20);
  });

  it('resizes from a corner, and keeps proportions with shift', () => {
    const { editor, click, drag } = twoBoxes();
    click(pt(50, 50));
    drag(pt(106, 106), pt(156, 126));
    expect(box(editor.scene.lookup('s1'))).toEqual({ x: 0, y: 0, w: 150, h: 120 });
    editor.undo();
    drag(pt(106, 106), pt(156, 126), { shift: true });
    expect(box(editor.scene.lookup('s1'))).toEqual({ x: 0, y: 0, w: 150, h: 150 });
  });

  it('shows handles only when idle', () => {
    const { editor, click } = twoBoxes();
    click(pt(50, 50));
    expect(editor.adornments().handles).toHaveLength(8);
    editor.pointerDown(pt(50, 50), NO_MODIFIERS, 0);
    expect(editor.adornments().handles).toHaveLength(0);
  });

  it('restyles, nudges and deletes the selection', () => {
    const { editor, click } = twoBoxes();
    click(pt(50, 50));
    editor.setStyle({ ...editor.style, color: '#00ff00' });
    expect(editor.scene.require('s1').style).toEqual({ color: '#00ff00', width: 4, opacity: 1 });
    expect(editor.scene.require('s2').style.color).toBe('#ff3b30');
    editor.nudgeSelection(1, -1);
    expect(box(editor.scene.lookup('s1'))).toMatchObject({ x: 1, y: -1 });
    editor.deleteSelection();
    expect(editor.scene.size).toBe(1);
    expect(editor.selection.size).toBe(0);
    editor.deleteSelection();
    editor.nudgeSelection(1, 1);
    editor.setStyle(editor.style);
    expect(editor.scene.size).toBe(1);
  });

  it('drops the selection when another tool is picked', () => {
    const { editor, click } = twoBoxes();
    click(pt(50, 50));
    editor.setTool('pen');
    expect(editor.adornments().selection).toBeNull();
  });
});

describe('connectors', () => {
  const connected = () => {
    const harness = createEditor();
    harness.draw('rectangle', pt(0, 0), pt(100, 100));
    harness.draw('rectangle', pt(300, 0), pt(400, 100));
    const connector = harness.draw('connector', pt(50, 50), pt(350, 50)) as LineShape;
    const ends = () =>
      resolveLine(harness.editor.scene.require(connector.id) as LineShape, harness.editor.lookup);
    return { ...harness, connector, ends };
  };

  it('attach to both shapes and stop at their outlines', () => {
    const { connector, ends } = connected();
    expect(connector.start).toEqual({ shapeId: 's1' });
    expect(connector.end).toEqual({ shapeId: 's2' });
    expect(ends()).toEqual({ start: pt(104, 50), end: pt(296, 50) });
  });

  it('follow a shape while it moves and after', () => {
    const { editor, ends, drag } = connected();
    editor.setTool('select');
    editor.pointerDown(pt(350, 20), NO_MODIFIERS, 0);
    editor.pointerMove([pt(350, 320)], NO_MODIFIERS, 0);
    expect(editor.liveShapes().map((s) => s.id)).toEqual(['s2', 's3']);
    expect(editor.staticShapes().map((s) => s.id)).toEqual(['s1']);
    editor.pointerUp(0);
    expect(ends().end.y).toBeGreaterThan(250);
    editor.undo();
    expect(ends().end).toEqual(pt(296, 50));
    drag(pt(350, 20), pt(450, 20));
    expect(ends().end).toEqual(pt(396, 50));
  });

  it('follow a shape when it is resized', () => {
    const { editor, ends, drag, click } = connected();
    editor.setTool('select');
    click(pt(350, 20));
    drag(pt(294, 50), pt(244, 50));
    expect(ends().end).toEqual(pt(246, 50));
  });

  it('keep their place when a shape is deleted, and reattach on undo', () => {
    const { editor, connector, click } = connected();
    editor.setTool('select');
    click(pt(350, 20));
    editor.deleteSelection();
    expect(editor.scene.require(connector.id)).toMatchObject({
      start: { shapeId: 's1' },
      end: { point: pt(296, 50) },
    });
    editor.undo();
    expect(editor.scene.require(connector.id)).toEqual(connector);
  });

  it('can be re-aimed by dragging an end, but not onto the same shape', () => {
    const { editor, connector, click, drag } = connected();
    editor.setTool('select');
    click(pt(200, 50));
    drag(pt(296, 50), pt(200, 300));
    expect(editor.scene.require(connector.id)).toMatchObject({ end: { point: pt(200, 300) } });
    drag(pt(200, 300), pt(20, 20));
    expect(editor.scene.require(connector.id)).toMatchObject({ end: { point: pt(20, 20) } });
  });

  it('highlight the shape they would attach to', () => {
    const { editor, changes } = connected();
    editor.pointerMove([pt(50, 50)], NO_MODIFIERS, 0);
    expect(editor.adornments().attachTarget).not.toBeNull();
    const count = changes.length;
    editor.pointerMove([pt(51, 50)], NO_MODIFIERS, 0);
    expect(changes).toHaveLength(count);
    editor.pointerMove([pt(200, 300)], NO_MODIFIERS, 0);
    expect(editor.adornments().attachTarget).toBeNull();
  });

  it('snap plain line ends with shift', () => {
    const { editor, draw, click, drag } = createEditor();
    draw('line', pt(0, 0), pt(100, 0));
    editor.setTool('select');
    click(pt(50, 0));
    drag(pt(100, 0), pt(3, 80), { shift: true });
    const { end } = resolveLine(editor.scene.require('s1') as LineShape, editor.lookup);
    expect(end.x).toBeCloseTo(0);
  });
});

describe('text', () => {
  const withText = () => {
    const harness = createEditor();
    harness.editor.setTool('text');
    harness.click(pt(10, 20));
    const [request] = harness.requests;
    if (!request) throw new Error('Expected a text request');
    harness.editor.commitText(request, 'hello\nworld  ');
    return { ...harness, request };
  };

  it('is added at the click and measured by the host', () => {
    const { editor } = withText();
    expect(editor.scene.all()[0]).toMatchObject({
      kind: 'text',
      text: 'hello\nworld',
      x: 10,
      y: 20,
      w: 70,
      h: 70,
    });
  });

  it('can be edited, and removed by emptying it', () => {
    const { editor, requests } = withText();
    expect(editor.editTextAt(pt(500, 500))).toBe(false);
    expect(editor.editTextAt(pt(20, 30))).toBe(true);
    const edit = requests.at(-1);
    if (!edit) throw new Error('Expected a text request');
    editor.commitText(edit, 'hello\nworld');
    expect(editor.canRedo).toBe(false);
    editor.commitText(edit, 'bye');
    expect(editor.scene.all()[0]).toMatchObject({ text: 'bye' });
    editor.commitText(edit, ' ');
    expect(editor.scene.size).toBe(0);
    editor.commitText(edit, 'late');
    expect(editor.scene.size).toBe(0);
    editor.undo();
    editor.undo();
    expect(editor.scene.all()[0]).toMatchObject({ text: 'hello\nworld' });
  });

  it('ignores blank new text', () => {
    const { editor, request } = withText();
    editor.commitText(request, '   ');
    expect(editor.scene.size).toBe(1);
  });

  it('scales its font when resized', () => {
    const { editor, click, drag } = withText();
    editor.setTool('select');
    click(pt(20, 30));
    drag(pt(86, 96), pt(156, 166));
    expect(editor.scene.all()[0]).toMatchObject({ fontSize: 56, w: 140, h: 140 });
  });
});

describe('undo and redo', () => {
  it('returns to exactly the same scene after every kind of action', () => {
    const { editor, draw, click, drag, requests } = createEditor();
    const snapshots: Shape[][] = [editor.scene.all()];
    const step = (action: () => void) => {
      action();
      snapshots.push(editor.scene.all());
    };

    step(() => draw('rectangle', pt(0, 0), pt(100, 100)));
    step(() => draw('diamond', pt(300, 0), pt(400, 100)));
    step(() => draw('connector', pt(50, 50), pt(350, 50)));
    step(() => draw('pen', pt(0, 200), pt(80, 260)));
    step(() => draw('highlighter', pt(0, 300), pt(80, 300)));
    step(() => draw('arrow', pt(200, 200), pt(300, 300)));
    step(() => {
      editor.setTool('text');
      click(pt(500, 20));
      const [request] = requests;
      if (request) editor.commitText(request, 'note');
    });
    editor.setTool('select');
    step(() => drag(pt(350, 30), pt(380, 90)));
    step(() => drag(pt(436, 166), pt(500, 220)));
    step(() => editor.setStyle({ color: '#123456', width: 9, opacity: 0.5 }));
    step(() => editor.nudgeSelection(5, 5));
    step(() => editor.deleteSelection());
    step(() => {
      editor.setTool('eraser');
      drag(pt(40, 180), pt(40, 320));
    });
    step(() => editor.clear());

    snapshots.slice(1).forEach((after, i) => {
      expect(after).not.toEqual(snapshots[i]);
    });
    for (const expected of snapshots.slice(0, -1).reverse()) {
      editor.undo();
      expect(editor.scene.all()).toEqual(expected);
    }
    expect(editor.canUndo).toBe(false);
    editor.undo();
    for (const expected of snapshots.slice(1)) {
      editor.redo();
      expect(editor.scene.all()).toEqual(expected);
    }
    expect(editor.canRedo).toBe(false);
    editor.redo();
  });

  it('forgets undone work after a new action', () => {
    const { editor, draw } = createEditor();
    draw('line', pt(0, 0), pt(50, 50));
    editor.undo();
    expect(editor.canRedo).toBe(true);
    draw('line', pt(0, 0), pt(60, 60));
    expect(editor.canRedo).toBe(false);
  });

  it('does nothing when clearing an empty scene', () => {
    const { editor } = createEditor();
    editor.clear();
    expect(editor.canUndo).toBe(false);
  });
});
