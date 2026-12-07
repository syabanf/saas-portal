import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { unauthorized } from '../lib/errors'

export interface GoogleIdentity {
  sub: string
  email: string
  emailVerified: boolean
  name?: string
}

export interface GoogleVerifier {
  verify(idToken: string): Promise<GoogleIdentity>
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com']

/** Verifies Google ID tokens against a JWKS (Google's by default; injectable for tests). */
export function googleVerifier(clientId: string, jwks: JWTVerifyGetKey = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL))): GoogleVerifier {
  return {
    async verify(idToken) {
      try {
        const { payload } = await jwtVerify(idToken, jwks, { issuer: GOOGLE_ISSUERS, audience: clientId })
        if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') throw new Error('missing claims')
        return {
          sub: payload.sub,
          email: payload.email,
          emailVerified: payload.email_verified === true || payload.email_verified === 'true',
          name: typeof payload.name === 'string' ? payload.name : undefined,
        }
      } catch {
        throw unauthorized('Invalid Google ID token', 'INVALID_GOOGLE_TOKEN')
      }
    },
  }
}
