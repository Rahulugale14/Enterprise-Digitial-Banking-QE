import { faker } from '@faker-js/faker';

export interface BeneficiaryInput { name: string; account_number: string; ifsc: string; bank_name?: string }
export const externalBeneficiary = (over: Partial<BeneficiaryInput> = {}): BeneficiaryInput => ({
  name: `${faker.person.firstName().replace(/[^A-Za-z]/g, 'a')} ${faker.person.lastName().replace(/[^A-Za-z]/g, 'a')}`,
  account_number: `EXT${faker.string.numeric(10)}`, ifsc: 'HDFC0001234', bank_name: 'Sample Bank', ...over,
});
export const internalBeneficiary = (accountNumber: string, name = 'Internal Payee'): BeneficiaryInput => ({ name, account_number: accountNumber, ifsc: 'EDBL0000001' });
