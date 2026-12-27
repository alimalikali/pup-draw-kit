import type { ToolId } from '../../engine';
import { TOOL_KEYS } from '../../shared/model';

const TOOL_BY_KEY = new Map(
  Object.entries(TOOL_KEYS).map(([tool, key]) => [key, tool as ToolId] as const),
);

/**
 * The Latin letter or digit of a key press. Layouts such as Arabic, Urdu or Russian produce
 * other characters, so for those the position of the key decides.
 */
export function shortcutKey({ key, code }: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const isOtherScript = key.length === 1 && key.charCodeAt(0) > 127;
  const position = /^(?:Key|Digit)([A-Z0-9])$/.exec(code)?.[1];
  return (isOtherScript && position ? position : key).toLowerCase();
}

export const toolForKey = (key: string): ToolId | undefined => TOOL_BY_KEY.get(key);
