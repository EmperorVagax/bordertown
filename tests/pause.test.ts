import { describe, it, expect } from 'vitest';
import { escapeAction } from '../src/ui/pauseMenu';

describe('Esc and pause', () => {
  it('toggles pause when nothing else is open', () => expect(escapeAction(false)).toBe('togglePause'));
  it('leaves Esc to the open radial menu / placing first', () => expect(escapeAction(true)).toBe('ignore'));
  it('stays out when another menu (Orders terminal) already took the key', () => expect(escapeAction(false, true)).toBe('ignore'));
});
