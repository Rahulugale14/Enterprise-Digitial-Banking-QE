import Decimal from 'decimal.js';
import type { Minor } from '../types/domain';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const rupees = (r: number | string): Minor => new Decimal(r).times(100).toDecimalPlaces(0).toNumber();
export const toRupeeString = (m: Minor): string => new Decimal(m).div(100).toFixed(2);
export const formatInr = (m: Minor): string => {
  const neg = m < 0; const abs = Math.abs(m);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}₹${whole}.${(abs % 100).toString().padStart(2, '0')}`;
};

/** Independent oracle for FD maturity: A = P(1 + r/4)^(4t), rounded half-up to a paisa. Must match the backend. */
export const fdMaturity = (principal: Minor, rateBps: number, months: number): Minor =>
  new Decimal(principal).times(new Decimal(1).plus(new Decimal(rateBps).div(10000).div(4)).pow(new Decimal(months).div(12).times(4))).toDecimalPlaces(0).toNumber();

/** Independent oracle for EMI. */
export const emi = (principal: Minor, rateBps: number, months: number): Minor => {
  const r = new Decimal(rateBps).div(10000).div(12);
  const f = r.plus(1).pow(months);
  return new Decimal(principal).times(r).times(f).div(f.minus(1)).toDecimalPlaces(0).toNumber();
};
export const monthlyInterest = (outstanding: Minor, rateBps: number): Minor =>
  new Decimal(outstanding).times(rateBps).div(10000).div(12).toDecimalPlaces(0).toNumber();
