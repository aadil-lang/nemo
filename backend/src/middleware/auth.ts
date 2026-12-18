import crypto from 'node:crypto';
import { MiddlewareHandler } from 'hono';
import { createRemoteJWKSet, JWTVerifyGetKey, jwtVerify } from 'jose';

export interface VerifiedAuthContext {
  userId: string;
  email?: string;
  role?: string;
}

export type JwtVerifierFn = (token: string) => Promise<VerifiedAuthContext>;

export function createSupabaseJwtVerifier(options: {
  supabaseUrl: string;
  issuer: string;
  keyResolver?: JWTVerifyGetKey;
}): JwtVerifierFn {
  const jwksUrl = new URL(`${options.supabaseUrl.replace(/\/+$/, '')}/auth/v1/.well-known/jwks.json`);
  const resolver = options.keyResolver ?? createRemoteJWKSet(jwksUrl);

  return async (token: string): Promise<VerifiedAuthContext> => {
    const { payload } = await jwtVerify(token, resolver, {
      issuer: options.issuer,
      clockTolerance: 5,
    });

    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      throw new Error('JWT missing subject claim');
    }

    return {
      userId: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role: typeof payload.role === 'string' ? payload.role : undefined,
    };
  };
}

export function requireSupabaseAuth(verifier: JwtVerifierFn): MiddlewareHandler {
  return async (c, next) => {
    const authHeader = c.req.header('authorization') ?? c.req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json(
        {
          error: 'Unauthorized',
          correlationId: c.get('correlationId'),
        },
        401,
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return c.json(
        {
          error: 'Unauthorized',
          correlationId: c.get('correlationId'),
        },
        401,
      );
    }

    try {
      const verified = await verifier(token);
      c.set('auth', verified);
      await next();
    } catch {
      return c.json(
        {
          error: 'Unauthorized',
          correlationId: c.get('correlationId'),
        },
        401,
      );
    }
  };
}

export function requireInternalCronAuth(internalSecret: string): MiddlewareHandler {
  return async (c, next) => {
    const provided = c.req.header('x-internal-cron-secret') ?? '';
    const expectedBuf = Buffer.from(internalSecret, 'utf8');
    const providedBuf = Buffer.from(provided, 'utf8');

    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      return c.json(
        {
          error: 'Forbidden',
          correlationId: c.get('correlationId'),
        },
        403,
      );
    }

    await next();
  };
}
