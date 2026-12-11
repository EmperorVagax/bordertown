import { describe, it, expect } from 'vitest';
import { escapeAction } from '../src/ui/pauseMenu';

describe('Esc and pause', () => {
  it('toggles pause when nothing else is open', () => expect(escapeAction(false)).toBe('togglePause'));
  it('leaves Esc to the open radial menu / placing first', () => expect(escapeAction(true)).toBe('ignore'));
});
