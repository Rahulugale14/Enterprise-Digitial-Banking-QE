import { describe, expect, it } from 'vitest';
import { formatMoney, parseRupees } from '../api';

describe('money helpers (integer minor units, no floats)', () => {
  it.each([[0, '₹0.00'], [1, '₹0.01'], [99, '₹0.99'], [100, '₹1.00'], [123456, '₹1,234.56'], [100000000, '₹1,000,000.00'], [-250, '-₹2.50']])('formats %i as %s', (minor, text) => {
    expect(formatMoney(minor)).toBe(text);
  });
  it.each([['1', 100], ['1.5', 150], ['1.50', 150], ['0.01', 1], ['1234.56', 123456], [' 10 ', 1000]])('parses valid %j to %i', (s, minor) => expect(parseRupees(s)).toBe(minor));
  it.each([[''], ['abc'], ['-1'], ['1.234'], ['1e3'], ['1,000'], ['.5'], ['1.'], ['0x10'], ['١٢٣']])('rejects %j', (s) => expect(parseRupees(s)).toBeNull());
  it('never produces floating point drift (0.1 + 0.2 style cases)', () => {
    expect(parseRupees('0.10')! + parseRupees('0.20')!).toBe(parseRupees('0.30'));
    expect(parseRupees('19.99')).toBe(1999);
    expect(parseRupees('1000000000.00')).toBe(100_000_000_000);
  });
});
