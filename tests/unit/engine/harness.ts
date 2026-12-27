import type { Change, Point, Shape, TextRequest, ToolId } from '../../../src/engine';
import { Editor } from '../../../src/engine';

export const NO_MODIFIERS = { shift: false };

export function createEditor() {
  let nextId = 0;
  const changes: Change[] = [];
  const requests: TextRequest[] = [];
  const editor = new Editor({
    measureText: (text, fontSize) => ({
      w: Math.max(...text.split('\n').map((line) => line.length)) * fontSize * 0.5,
      h: text.split('\n').length * fontSize * 1.25,
    }),
    createId: () => `s${++nextId}`,
    requestText: (request) => requests.push(request),
    restyleText: (request) => requests.push(request),
    onChange: (change) => changes.push(change),
  });

  const drag = (from: Point, to: Point, { shift = false, steps = 4 } = {}): void => {
    editor.pointerDown(from, { shift }, 0);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const p = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      editor.pointerMove([p], { shift }, i);
    }
    editor.pointerUp(steps);
  };

  const draw = (tool: ToolId, from: Point, to: Point, options = {}): Shape => {
    editor.setTool(tool);
    drag(from, to, options);
    const shape = editor.scene.all().at(-1);
    if (!shape) throw new Error('Nothing was drawn');
    return shape;
  };

  const click = (p: Point, shift = false): void => {
    editor.pointerDown(p, { shift }, 0);
    editor.pointerUp(0);
  };

  return { editor, changes, requests, drag, draw, click };
}

export const pt = (x: number, y: number): Point => ({ x, y });
