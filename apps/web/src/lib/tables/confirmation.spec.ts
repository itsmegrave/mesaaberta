import { describe, expect, it } from 'vitest';
import { validateStringForm } from '#lib/forms/contract.js';
import { heldSchema } from './confirmation';

describe('heldSchema', () => {
  // With the next session already scheduled, the form shows no date picker, so the field is not
  // posted at all: the api then takes the scheduled session.
  it('accepts a form without the next date', () => {
    const data = new FormData();
    data.set('next', '/t/mesa/manage');
    const form = validateStringForm(data, heldSchema, ['nextStartsAtLocal', 'next']);
    expect(form.errors).toEqual({});
    expect(form.data).toMatchObject({ nextStartsAtLocal: '' });
  });

  it('still refuses a date that is not one', () => {
    expect(heldSchema.safeParse({ nextStartsAtLocal: 'amanhã', next: '/' }).success).toBe(false);
  });
});
