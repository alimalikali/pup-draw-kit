import type { PointerEvent } from 'react';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { ToolId } from '../../engine';
import { formatAccelerator } from '../../shared/accelerator';
import type { AppCommand, AppState } from '../../shared/model';
import { BOARD_KEY, TOOL_KEYS } from '../../shared/model';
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

function useAppState(onChange: (state: AppState) => void): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  const update = useEffectEvent((next: AppState) => {
    setState(next);
    onChange(next);
  });
  useEffect(() => {
    const unsubscribe = pup.onState((next) => {
      update(next);
    });
    void pup.getState().then((initial) => {
      update(initial);
    });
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
    const report = (): void => {
      const { width, height } = element.getBoundingClientRect();
      pup.toolbar.reportSize({ w: Math.ceil(width), h: Math.ceil(height) });
    };
    // The window is hidden until its first report, and a hidden page may never run an observer.
    report();
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [isReady]);
  return ref;
}

function Grip({ onStart }: { readonly onStart: () => void }) {
  const start = (event: PointerEvent<HTMLElement>): void => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pup.toolbar.drag('start');
    onStart();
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

/** Shown until someone has started and stopped drawing once. */
function Hint({ start }: { readonly start: string | null }) {
  return (
    <div className="popover hint" role="note">
      <span>{start ? <kbd>{start}</kbd> : 'Pick a tool'} to draw</span>
      <span>
        <kbd>Esc</kbd> to use your screen again
      </span>
    </div>
  );
}

export function Toolbar() {
  const [popover, setPopover] = useState<PopoverName | null>(null);
  const [isMoved, setIsMoved] = useState(false);
  const state = useAppState(({ isBusy }) => {
    // An open popover would cover what is being drawn.
    if (isBusy) setPopover(null);
  });
  const ref = useWindowSize(state !== null);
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

  const colourButton = (
    <Button label="Colour and stroke" expanded={popover === 'style'} onClick={toggle('style')}>
      <span className="ink" style={{ background: style.color, opacity: style.opacity }} />
    </Button>
  );
  const undoButton = (
    <Button
      label="Undo"
      shortcut="Ctrl + Z"
      icon="undo"
      disabled={!state.canUndo}
      onClick={() => {
        send({ type: 'undo' });
      }}
    />
  );

  return (
    <div ref={ref} className="shell" data-side={state.popoverSide} data-orientation={orientation}>
      <div className="bar" role="toolbar" aria-label="Drawing tools" aria-orientation={orientation}>
        <Grip
          onStart={() => {
            setIsMoved(true);
            close();
          }}
        />
        <Button
          label={isDrawing ? 'Stop drawing' : 'Start drawing'}
          shortcut={isDrawing ? 'Esc' : shortcut(hotkeys.toggleDraw)}
          icon="passthrough"
          isActive={!isDrawing}
          onClick={() => {
            send({ type: 'toggle-draw' });
            close();
          }}
        />
        {collapsed && (
          <>
            {toolButton(tool)}
            {colourButton}
            {undoButton}
          </>
        )}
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
            {colourButton}
            <Button
              label="Board"
              shortcut={BOARD_KEY.toUpperCase()}
              icon="board"
              pressed={board !== 'none'}
              expanded={popover === 'board'}
              onClick={toggle('board')}
            />
            <Divider />
            {undoButton}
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
      {!popover && !isMoved && !state.knowsBasics && <Hint start={shortcut(hotkeys.toggleDraw)} />}
      {popover && <Popover name={popover} state={state} send={send} pick={pick} close={close} />}
    </div>
  );
}
