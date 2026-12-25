import type { PointerEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ToolId } from '../../engine';
import { formatAccelerator } from '../../shared/accelerator';
import type { AppCommand, AppState } from '../../shared/model';
import { TOOL_KEYS } from '../../shared/model';
import { Icon } from '../ui/icons';
import { Button, Divider } from './controls';
import type { PopoverName } from './Popover';
import { Popover, SHAPE_TOOLS, TOOL_LABELS } from './Popover';

const { pup } = window;
const INK_TOOLS = ['select', 'pen', 'highlighter', 'eraser', 'text'] as const;
const POINTER_TOOLS = ['laser', 'fade'] as const;

const send = (command: AppCommand): void => {
  pup.send(command);
};

function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    const unsubscribe = pup.onState(setState);
    void pup.getState().then(setState);
    return unsubscribe;
  }, []);
  return state;
}

/** Keeps the window exactly as large as its content. */
function useWindowSize(isReady: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!isReady || !element) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect();
      pup.toolbar.reportSize({ w: Math.ceil(width), h: Math.ceil(height) });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [isReady]);
  return ref;
}

function Grip() {
  const start = (event: PointerEvent<HTMLElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pup.toolbar.drag('start');
  };
  const move = (event: PointerEvent<HTMLElement>): void => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) pup.toolbar.drag('move');
  };
  return (
    <span
      className="grip"
      title="Drag to move"
      onPointerDown={start}
      onPointerMove={move}
      onLostPointerCapture={() => {
        pup.toolbar.drag('end');
      }}
    >
      <Icon name="paw" />
    </span>
  );
}

export function Toolbar() {
  const state = useAppState();
  const ref = useWindowSize(state !== null);
  const [popover, setPopover] = useState<PopoverName | null>(null);
  const [lastShape, setLastShape] = useState<ToolId>('rectangle');
  if (!state) return null;

  const { mode, tool, style, board, collapsed, orientation, hotkeys } = state;
  const isDrawing = mode === 'draw';
  const isShape = SHAPE_TOOLS.some((shape) => shape === tool);
  const shapeIcon = isShape ? tool : lastShape;
  const close = (): void => {
    setPopover(null);
  };
  const toggle = (name: PopoverName) => () => {
    setPopover((current) => (current === name ? null : name));
  };
  const pick = (next: ToolId): void => {
    if (SHAPE_TOOLS.some((shape) => shape === next)) setLastShape(next);
    send({ type: 'set-tool', tool: next });
    close();
  };
  const toolButton = (id: ToolId) => (
    <Button
      key={id}
      label={TOOL_LABELS[id]}
      shortcut={TOOL_KEYS[id].toUpperCase()}
      icon={id}
      pressed={isDrawing && tool === id}
      onClick={() => {
        pick(id);
      }}
    />
  );
  const shortcut = (accelerator: string | null) => accelerator && formatAccelerator(accelerator);

  return (
    <div ref={ref} className="shell" data-side={state.popoverSide} data-orientation={orientation}>
      <div className="bar" role="toolbar" aria-label="Drawing tools" aria-orientation={orientation}>
        <Grip />
        <Button
          label="Click through"
          shortcut={shortcut(hotkeys.toggleDraw)}
          icon="passthrough"
          pressed={!isDrawing}
          onClick={() => {
            send({ type: 'toggle-draw' });
            close();
          }}
        />
        {collapsed && toolButton(tool)}
        {!collapsed && (
          <>
            <Divider />
            {INK_TOOLS.map(toolButton)}
            <Button
              label="Shapes and lines"
              icon={shapeIcon}
              pressed={isDrawing && isShape}
              expanded={popover === 'shapes'}
              onClick={toggle('shapes')}
            />
            {POINTER_TOOLS.map(toolButton)}
            <Divider />
            <Button
              label="Colour and stroke"
              expanded={popover === 'style'}
              onClick={toggle('style')}
            >
              <span className="ink" style={{ background: style.color, opacity: style.opacity }} />
            </Button>
            <Button
              label="Board"
              icon="board"
              pressed={board !== 'none'}
              expanded={popover === 'board'}
              onClick={toggle('board')}
            />
            <Divider />
            <Button
              label="Undo"
              shortcut="Ctrl + Z"
              icon="undo"
              disabled={!state.canUndo}
              onClick={() => {
                send({ type: 'undo' });
              }}
            />
            <Button
              label="Redo"
              shortcut="Ctrl + Shift + Z"
              icon="redo"
              disabled={!state.canRedo}
              onClick={() => {
                send({ type: 'redo' });
              }}
            />
            <Button
              label="Clear all"
              shortcut={shortcut(hotkeys.clear)}
              icon="clear"
              onClick={() => {
                send({ type: 'clear' });
              }}
            />
            <Divider />
            <Button
              label="Screenshot"
              shortcut={shortcut(hotkeys.screenshot)}
              icon="screenshot"
              onClick={() => {
                close();
                send({ type: 'screenshot', target: 'region' });
              }}
            />
          </>
        )}
        <Button label="More" icon="more" expanded={popover === 'menu'} onClick={toggle('menu')}>
          {state.hasHotkeyProblem && <span className="button__badge" />}
        </Button>
      </div>
      {popover && <Popover name={popover} state={state} send={send} pick={pick} close={close} />}
    </div>
  );
}
