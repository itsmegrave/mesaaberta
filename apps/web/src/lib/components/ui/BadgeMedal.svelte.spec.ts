import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import { BADGE_PRESENTATION } from '#lib/badges/presentation.js';
import BadgeMedal from './BadgeMedal.svelte';

/** WCAG contrast of two computed `rgb()` colours. */
const contrast = (a: string, b: string) => {
  const [dark, light] = [a, b]
    .map((colour) => {
      const [red, green, blue] = colour.match(/[\d.]+/g)!.map((part) => {
        const channel = Number(part) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

const medal = () => document.querySelector('[data-badge-medal]');

describe('BadgeMedal', () => {
  it('draws the icon on an earned medal, hidden from screen readers', () => {
    render(BadgeMedal, { icon: 'game-icons:compass' });

    expect(medal()?.getAttribute('data-badge-medal')).toBe('earned');
    expect(medal()?.getAttribute('aria-hidden')).toBe('true');
    expect(medal()?.querySelector('[data-icon="game-icons:compass"]')).not.toBeNull();
  });

  it('draws the mark instead of the icon', () => {
    render(BadgeMedal, { icon: 'game-icons:podium', mark: '100!' });

    expect(medal()?.querySelector('text')?.textContent).toBe('100!');
    expect(medal()?.querySelector('[data-icon]')).toBeNull();
  });

  it('draws a locked medal with a dashed rim', () => {
    render(BadgeMedal, { icon: 'game-icons:compass', locked: true });

    expect(medal()?.getAttribute('data-badge-medal')).toBe('locked');
    expect(medal()?.querySelector('[stroke-dasharray]')).not.toBeNull();
  });

  describe('in Overdrive', () => {
    beforeEach(() => {
      document.documentElement.dataset.theme = 'overdrive';
    });
    afterEach(() => {
      document.documentElement.dataset.theme = 'cerberus';
    });

    it('paints every badge symbol in a colour that stands out from its disc', async () => {
      const lost: string[] = [];
      for (const [id, look] of Object.entries(BADGE_PRESENTATION)) {
        if (look.mark) continue;
        const { container } = await render(BadgeMedal, { icon: look.icon });
        // A drawn sticker paints its own shape; every other symbol takes the svg's colour.
        const drawn = container.querySelector('[data-icon] path[data-ink]');
        const symbol = drawn
          ? getComputedStyle(drawn).fill
          : getComputedStyle(container.querySelector('[data-icon]')!).color;
        const disc = getComputedStyle(container.querySelector('circle')!).fill;
        // The ink edge carries the shape; the fill only has to be seen as another colour.
        if (contrast(symbol, disc) < 2) lost.push(id);
      }

      expect(lost).toEqual([]);
    });
  });
});
