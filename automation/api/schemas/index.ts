import { z } from 'zod';

const minor = z.number().int();
export const AccountSchema = z.looseObject({
  id: z.string(), account_number: z.string(), customer_id: z.string(), account_type: z.enum(['SAVINGS', 'CURRENT']),
  status: z.enum(['ACTIVE', 'FROZEN', 'CLOSED']), balance: minor, available_balance: minor, currency: z.literal('INR'),
});
export const CustomerSchema = z.looseObject({
  id: z.string(), email: z.string(), status: z.enum(['PENDING_KYC', 'ACTIVE', 'REJECTED']),
  kyc_status: z.enum(['NOT_SUBMITTED', 'KYC_SUBMITTED', 'VERIFIED', 'REJECTED']),
});
export const TransactionSchema = z.looseObject({
  id: z.string(), reference: z.string().regex(/^(TXN|REV)\d{6}\d{9}$/), type: z.string(), mode: z.string().nullable(),
  status: z.enum(['INITIATED', 'PENDING', 'SUCCESS', 'FAILED', 'REVERSED']), amount: minor.positive(),
  source_account_id: z.string().nullable(), destination_account_id: z.string().nullable(), failure_reason: z.string().nullable(), created_at: z.string(),
});
export const BeneficiarySchema = z.looseObject({
  id: z.string(), name: z.string(), account_number: z.string(), ifsc: z.string(), status: z.enum(['ADDED', 'VERIFIED', 'ACTIVE']),
});
export const FixedDepositSchema = z.looseObject({
  id: z.string(), principal: minor, tenure_months: z.number().int(), interest_rate_bps: z.number().int(), maturity_amount: minor,
  status: z.enum(['ACTIVE', 'MATURED', 'WITHDRAWN_EARLY']),
});
export const LoanSchema = z.looseObject({
  id: z.string(), loan_type: z.enum(['PERSONAL', 'AUTO', 'HOME']), principal: minor, emi: minor, outstanding_principal: minor,
  status: z.enum(['PENDING_APPROVAL', 'REJECTED', 'ACTIVE', 'CLOSED']), rejection_reasons: z.array(z.string()),
});
export const RepaymentSchema = z.looseObject({
  id: z.string(), amount: minor, interest_component: minor, principal_component: minor, outstanding_after: minor,
});
export const CardSchema = z.looseObject({
  id: z.string(), card_type: z.enum(['DEBIT', 'CREDIT']), last4: z.string().regex(/^\d{4}$/), masked_number: z.string().regex(/^\*{4} \*{4} \*{4} \d{4}$/),
  status: z.enum(['ACTIVE', 'BLOCKED']), daily_limit: minor,
});
export const CardTxnSchema = z.looseObject({ id: z.string(), status: z.enum(['APPROVED', 'DECLINED']), decline_reason: z.string().nullable() });
export const ApiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown() }), correlation_id: z.string().nullable(),
});
export const TokenSchema = z.looseObject({
  access_token: z.string().min(20), refresh_token: z.string().min(20), token_type: z.literal('Bearer'), expires_in: z.number().int().positive(),
  user: z.looseObject({ id: z.string(), username: z.string(), roles: z.array(z.string()), customer_id: z.string().nullable() }),
});
export const PageOf = <T extends z.ZodType>(item: T) => z.looseObject({
  items: z.array(item), total: z.number().int(), page: z.number().int(), page_size: z.number().int(), total_pages: z.number().int(),
});
export const AuditLogSchema = z.looseObject({ id: z.string(), action: z.string(), outcome: z.enum(['SUCCESS', 'FAILURE']), created_at: z.string() });

export type Account = z.infer<typeof AccountSchema>;
export type Customer = z.infer<typeof CustomerSchema>;
export type Transaction = z.infer<typeof TransactionSchema>;
export type Beneficiary = z.infer<typeof BeneficiarySchema>;
export type FixedDeposit = z.infer<typeof FixedDepositSchema>;
export type Loan = z.infer<typeof LoanSchema>;
export type Card = z.infer<typeof CardSchema>;
export type Token = z.infer<typeof TokenSchema>;

/** Parse-or-throw with a readable message; the contract check used by every API test. */
export function validate<T extends z.ZodType>(schema: T, value: unknown, label = 'response'): z.infer<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(`Schema violation in ${label}:\n${r.error.issues.map((i) => ` - ${i.path.join('.') || '(root)'}: ${i.message}`).join('\n')}`);
  return r.data;
}
