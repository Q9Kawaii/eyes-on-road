import { describe, expect, it } from 'vitest';
import { toAdminError } from './adminApi';

const failure = (status: number, body: unknown) => ({ context: new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }) });

describe('toAdminError', () => {
  it('uses the message and code from the function', async () => {
    const error = await toAdminError(failure(409, { error: 'This Driver ID is already used in the company.', code: 'conflict' }));
    expect(error.message).toMatch(/already used/);
    expect(error.code).toBe('conflict');
    expect(error.status).toBe(409);
  });

  it('falls back to a message for the status when the body is not JSON', async () => {
    expect((await toAdminError(failure(403, 'nope'))).message).toMatch(/permission/);
    expect((await toAdminError(failure(401, 'x'))).message).toMatch(/Sign in/);
  });

  it('reports an unreachable server', async () => {
    const error = await toAdminError(new Error('Failed to send a request'));
    expect(error.code).toBe('network');
  });
});
