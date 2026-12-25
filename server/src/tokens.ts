import crypto from 'node:crypto';

/** Who is calling: clinic staff, or the patient of one visit. */
export type Claims = { role: 'desk'; staffName: string } | { role: 'patient'; visitId: string };

const b64 = (buf: string | Buffer) => Buffer.from(buf).toString('base64url');

/** Signed, expiring bearer tokens: `<payload>.<hmac>`. Roles: desk (clinic staff) and patient (one visit). */
export function signToken(secret: string, payload: Claims, ttlSeconds: number): string {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const mac = b64(crypto.createHmac('sha256', secret).update(body).digest());
  return `${body}.${mac}`;
}

export function verifyToken(secret: string, token: unknown): Claims | null {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body = '', mac = ''] = token.split('.');
  const expected = b64(crypto.createHmac('sha256', secret).update(body).digest());
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    // The signature is right, so this server wrote it.
    const payload: Claims & { exp?: number } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Verifies MediaSFU's x-webhook-signature: hex HMAC-SHA256 of the raw request body. */
export function verifyWebhookSignature(secret: string, rawBody: Buffer, signature: unknown): boolean {
  if (!secret || typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(signature, 'hex'));
}

export const constantTimeEquals = (a: string, b: string): boolean => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
