import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import argon2 from 'argon2'

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')
export const otpCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0')
/** OTPs are low entropy; salt with the token row id so hashes stay unique and unguessable offline-cheaply per row. */
export const otpHash = (tokenId: string, code: string) => sha256(`otp:${tokenId}:${code}`)
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export const hashPassword = (pw: string) => argon2.hash(pw, { type: argon2.argon2id })
export const verifyPassword = async (hash: string, pw: string) => {
  try { return await argon2.verify(hash, pw) } catch { return false }
}
/** Pre-computed dummy hash to equalise login timing for unknown emails. */
let dummy: Promise<string> | undefined
export const dummyVerify = async (pw: string) => { dummy ??= hashPassword('dummy-password'); await verifyPassword(await dummy, pw) }
