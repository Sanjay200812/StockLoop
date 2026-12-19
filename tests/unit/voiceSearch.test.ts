import { describe, expect, it } from 'vitest';
import { joinFinals } from '../../src/lib/useVoiceSearch';

describe('voice search', () => {
  it('joins final pieces, including a pause between quantity and item', () => {
    expect(joinFinals(['I need 8 packs of', ' takeaway boxes'])).toBe('I need 8 packs of takeaway boxes');
  });
  it('does not repeat words when a browser resends earlier words', () => {
    expect(joinFinals(['8 packs', '8 packs of takeaway boxes'])).toBe('8 packs of takeaway boxes');
    expect(joinFinals(['8 packs of takeaway boxes', '8 packs'])).toBe('8 packs of takeaway boxes');
    expect(joinFinals(['', '  '])).toBe('');
  });
});
