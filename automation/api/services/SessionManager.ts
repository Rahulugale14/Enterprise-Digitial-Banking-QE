import { config } from '../../config';
import { sleep } from '../../utils/wait';
import type { ApiServices } from './services';
import { validate, TokenSchema, type Token } from '../schemas';
import type { Role, TokenPair } from '../../types/domain';

/** Performs the full password + simulated-SMS-OTP login through the real API. */
export class SessionManager {
  private cache = new Map<string, TokenPair>();
  constructor(private readonly api: ApiServices) {}

  /**
   * A new OTP invalidates the previous one for the same user (correct product behaviour). Two workers logging in as the same
   * staff identity at the same moment can therefore race; retry the whole handshake a few times with jitter.
   */
  async login(username: string, password: string): Promise<TokenPair> {
    let last = '';
    for (let attempt = 1; attempt <= 4; attempt++) {
      const step1 = await this.api.auth.login(username, password);
      const mfa = step1.data.mfa_token;
      const peek = await this.api.testSupport.otp(username);
      if (!peek.ok) { last = peek.raw; await sleep(50 * attempt + Math.floor(Math.random() * 100)); continue; } // another login consumed it
      const res = await this.api.auth.verifyMfa(mfa, peek.body.otp);
      if (res.ok) {
        const t: Token = validate(TokenSchema, res.body, 'mfa/verify');
        return { accessToken: t.access_token, refreshToken: t.refresh_token, userId: t.user.id, roles: t.user.roles as Role[], customerId: t.user.customer_id };
      }
      last = res.raw;
      if (!['OTP_NOT_FOUND', 'INVALID_OTP'].includes(res.errorCode ?? '')) break;
      await sleep(50 * attempt + Math.floor(Math.random() * 100));
    }
    throw new Error(`MFA login failed for ${username}: ${last.slice(0, 300)}`);
  }

  /** Cached login for read-mostly staff identities (avoid hammering login + MFA). */
  async staff(kind: 'admin' | 'auditor' | 'rm'): Promise<TokenPair> {
    const hit = this.cache.get(kind);
    if (hit) return hit;
    const c = config.credentials[kind];
    const t = await this.login(c.username, c.password);
    this.cache.set(kind, t);
    return t;
  }
}
