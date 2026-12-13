import { describe, it, expect } from 'vitest';
import { escapeAction } from '../src/ui/pauseMenu';

describe('Esc and pause', () => {
  it('toggles pause when nothing else is open', () => expect(escapeAction(false)).toBe('togglePause'));
  it('leaves Esc to the open radial menu / placing first', () => expect(escapeAction(true)).toBe('ignore'));
  it('stays out when another menu (Orders terminal) already took the key', () => expect(escapeAction(false, true)).toBe('ignore'));
});

import { exitAction } from '../src/ui/mainMenu';
describe('Main menu Exit', () => {
  it('is done when the window closed', () => expect(exitAction(true)).toBe('done'));
  it('goes back to the title when the tab stays open', () => expect(exitAction(false)).toBe('backToTitle'));
});
