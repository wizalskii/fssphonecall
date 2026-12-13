import { expect, it } from 'vitest';
import { statusFrame } from '../../hooks/useCockpit';

it('only publishes mute and hold on a connected pilot call', () => {
  expect(statusFrame(false,'connected',true,true)).toBe('000');
  expect(statusFrame(true,'incoming',true,true)).toBe('500');
  expect(statusFrame(true,'connected',true,false)).toBe('810');
  expect(statusFrame(true,'connected',false,true)).toBe('801');
  expect(statusFrame(true,'ended',true,true)).toBe('900');
});
