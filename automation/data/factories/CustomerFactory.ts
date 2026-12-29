import { faker } from '@faker-js/faker';
import { runPrefix, uniqueSuffix } from '../../utils/ids';
import { yearsAgo } from '../../utils/dates';
import { rupees } from '../../utils/money';
import type { CustomerProfile } from '../../types/domain';

export const DEFAULT_PASSWORD = 'Valid#Passw0rd1';
const letters = (n: number) => Array.from({ length: n }, () => faker.string.alpha({ length: 1, casing: 'upper' })).join('');

/** Builder with sensible valid defaults; each call returns globally-unique identity data (parallel + repeat safe). */
export class CustomerBuilder {
  private p: CustomerProfile = {
    firstName: faker.person.firstName().replace(/[^A-Za-z]/g, 'a'), lastName: faker.person.lastName().replace(/[^A-Za-z]/g, 'a'),
    email: `${runPrefix()}${uniqueSuffix()}@qe.test`.toLowerCase(), phone: `9${faker.string.numeric(9)}`,
    dateOfBirth: yearsAgo(30), nationalId: `${letters(5)}${faker.string.numeric(4)}${letters(1)}`, monthlyIncome: rupees(200_000),
    address: { line1: `${faker.number.int({ min: 1, max: 999 })} Test Street`, city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
    password: DEFAULT_PASSWORD,
  };
  with(patch: Partial<CustomerProfile>) { this.p = { ...this.p, ...patch }; return this; }
  withAddress(patch: Partial<CustomerProfile['address']>) { this.p = { ...this.p, address: { ...this.p.address, ...patch } }; return this; }
  underage() { return this.with({ dateOfBirth: yearsAgo(17) }); }
  aged(years: number) { return this.with({ dateOfBirth: yearsAgo(years) }); }
  withIncome(r: number) { return this.with({ monthlyIncome: rupees(r) }); }
  build(): CustomerProfile { return structuredClone(this.p); }
}
export const aCustomer = () => new CustomerBuilder();
