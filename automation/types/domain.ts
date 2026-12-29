export type Role = 'CUSTOMER' | 'ADMIN' | 'AUDITOR' | 'RELATIONSHIP_MANAGER';
export type TransferMode = 'INTERNAL' | 'NEFT' | 'RTGS' | 'IMPS';
export type TxStatus = 'INITIATED' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'REVERSED';

/** Money is ALWAYS integer minor units (paise). */
export type Minor = number;

export interface CustomerProfile {
  firstName: string; lastName: string; email: string; phone: string; dateOfBirth: string; nationalId: string;
  monthlyIncome: Minor; address: { line1: string; city: string; state: string; postalCode: string }; password: string;
}

export interface TestCustomer {
  customerId: string; email: string; password: string; accountId?: string; accountNumber?: string;
}

export interface TokenPair { accessToken: string; refreshToken: string; userId: string; roles: Role[]; customerId: string | null }
export interface ApiErrorBody { error: { code: string; message: string; details: unknown }; correlation_id: string | null }
