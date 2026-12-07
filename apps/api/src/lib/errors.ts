import { z } from 'zod'

/** Domain error rendered by the global error handler as `{ error: { code, message, details?, requestId } }`. */
export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
  }
}

export const badRequest = (msg: string, code = 'BAD_REQUEST') => new AppError(400, code, msg)
export const unauthorized = (msg = 'Authentication required', code = 'UNAUTHENTICATED') => new AppError(401, code, msg)
export const forbidden = (msg = 'Forbidden', code = 'FORBIDDEN') => new AppError(403, code, msg)
export const notFound = (msg = 'Not found', code = 'NOT_FOUND') => new AppError(404, code, msg)
export const conflict = (msg: string, code = 'CONFLICT') => new AppError(409, code, msg)
export const tooMany = (msg: string, code = 'RATE_LIMITED') => new AppError(429, code, msg)

/** Parses input with zod, throwing a 400 VALIDATION_ERROR with field issues on failure. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input ?? {})
  if (!r.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request', r.error.issues.map((i) => ({
      path: i.path.join('.'), message: i.message,
    })))
  }
  return r.data
}
