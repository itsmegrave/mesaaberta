import { describe, expect, it } from 'vitest';
import { BADGES } from '@mesaaberta/core/server/badges/catalog';
import { COUNT_NAMES, countOf } from '@mesaaberta/core/badges/rule';
import { BY_AMOUNT, BY_EVENT } from '../../routes/admin/badges/[id]/rule/choices';
import { presentationOf } from './presentation';
import { goalText, lookWithRule } from './rule-texts';
import { checkedWhen, ruleWords } from './rule-words';

describe('the words of the badge rules', () => {
  it.each(BADGES.map((rule) => [rule.id, rule] as const))('has them for %s', (id, rule) => {
    expect(ruleWords(id, rule.rule ?? null)?.counts()).not.toBe('');
    expect(checkedWhen('rule', rule.triggers)).not.toBe('');
  });
});

describe('the texts of a rule an admin saved', () => {
  it.each(COUNT_NAMES)('has them for %s, once and many times', (count) => {
    const look = presentationOf('partner')!;
    for (const goal of [1, 7]) {
      const shown = lookWithRule(look, { count, goal });
      expect(shown.goal!()).toMatch(/^[A-Z].*\.$/);
      expect(shown.description()).toMatch(/^[A-Z].*\.$/);
      if (goal > 1) expect(shown.progress!({ current: 2 })).toMatch(/^2 de 7 /);
    }
  });

  it('says at which tables', () => {
    const rule = { count: 'sessions_played', goal: 30 } as const;
    expect(goalText(rule)).toBe('Jogar 30 sessões.');
    expect(goalText({ ...rule, kind: 'one_shot', modality: 'in_person' })).toBe(
      'Jogar 30 sessões em one-shots presenciais.',
    );
    expect(goalText({ ...rule, goal: 1, modality: 'online' })).toBe(
      'Jogar 1 sessão em mesas online.',
    );
  });

  it('offers every count in the builder, except the ones a badge has to itself', () => {
    const offered = [...BY_AMOUNT.flatMap((action) => action.counts), ...BY_EVENT].map(
      (choice) => choice.count,
    );
    expect(offered.toSorted()).toEqual(
      COUNT_NAMES.filter((name) => !countOf(name).only).toSorted(),
    );
  });
});
