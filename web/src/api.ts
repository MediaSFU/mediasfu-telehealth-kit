/** What the kit server refused, with its HTTP status. */
export class ApiError extends Error {
  readonly status: number;
  readonly details: string[] | undefined;

  constructor(message: string, status: number, details?: string[]) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Thin client for the kit server. Every call carries a desk or patient token; never MediaSFU keys. */
export async function api<Answer>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  { token, body }: { token?: string; body?: unknown } = {},
): Promise<Answer> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error, details } = data as { error?: string; details?: string[] };
    throw new ApiError(error || `Request failed (${res.status})`, res.status, details);
  }
  return data as Answer;
}

export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');
