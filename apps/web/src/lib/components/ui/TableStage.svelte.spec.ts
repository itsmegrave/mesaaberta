import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import TableStage from './TableStage.svelte';

describe('TableStage', () => {
  it('draws the stage with the GM star and no seat per player', () => {
    render(TableStage, { capacity: 5, seatsLeft: 2 });

    const star = document.querySelector('[data-gm-star]');
    expect(star?.getAttribute('fill')).toMatch(/^url\(#.+\)$/);
    expect(document.querySelectorAll('linearGradient stop').length).toBe(3);
    expect(document.querySelectorAll('[data-chair]').length).toBe(0);
  });

  it('says how many seats are taken', () => {
    render(TableStage, { capacity: 5, seatsLeft: 2 });
    expect(document.querySelector('svg')?.getAttribute('aria-label')).toBe('3 de 5 vagas ocupadas');
  });

  it('counts a full table', () => {
    render(TableStage, { capacity: 4, seatsLeft: 0 });
    expect(document.querySelector('svg')?.getAttribute('aria-label')).toBe('4 de 4 vagas ocupadas');
  });

  it('counts an empty table', () => {
    render(TableStage, { capacity: 6, seatsLeft: 6 });
    expect(document.querySelector('svg')?.getAttribute('aria-label')).toBe('0 de 6 vagas ocupadas');
  });

  it('prefers the given label and size', () => {
    render(TableStage, { capacity: 5, seatsLeft: 2, size: 112, label: 'resumo' });

    const svg = document.querySelector('svg');
    expect(svg?.getAttribute('aria-label')).toBe('resumo');
    expect(svg?.getAttribute('width')).toBe('112');
    expect(svg?.getAttribute('height')).toBe('112');
  });
});
