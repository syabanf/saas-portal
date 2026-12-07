import type { Db } from '../db/client'
import type { GoogleVerifier } from '../auth/google'
import type { SessionOptions } from '../auth/principal'
import type { Mailer } from '../lib/mailer'

export interface AuthLimits {
  signupPerHour: number
  loginPerWindow: number
  otpPerWindow: number
  resendCooldownMs: number
}

export const DEFAULT_LIMITS: AuthLimits = { signupPerHour: 10, loginPerWindow: 10, otpPerWindow: 10, resendCooldownMs: 60_000 }

export interface ApiContext {
  db: Db
  mailer: Mailer
  google?: GoogleVerifier
  session: SessionOptions
  appUrl: string
  limits: AuthLimits
  listOrgs: (userId: string) => Promise<Array<{ id: string; name: string; role: string }>>
}
