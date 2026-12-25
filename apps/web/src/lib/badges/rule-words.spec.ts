import { describe, expect, it } from 'vitest';
import { BADGES } from '@mesaaberta/core/server/badges/catalog';
import { checkedWhen, RULE_WORDS } from './rule-words';

describe('the words of the badge rules', () => {
  it.each(BADGES.map((rule) => [rule.id, rule] as const))('has them for %s', (id, rule) => {
    expect(RULE_WORDS[id].counts()).not.toBe('');
    expect(checkedWhen('rule', rule.triggers)).not.toBe('');
  });
});
