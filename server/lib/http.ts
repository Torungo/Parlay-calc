import type { NextFunction, Request, Response } from 'express';
import type { ApiError } from '../../shared/types';

export class HttpError extends Error {
  constructor(public status: number, public code: ApiError['error']['code'], message: string) { super(message); }
}
export function errorHandler(e: unknown, _q: Request, r: Response, next: NextFunction): void {
  if (r.headersSent) return next(e);
  if (e instanceof HttpError) { r.status(e.status).json({ error: { code: e.code, message: e.message } } satisfies ApiError); return; }
  const type = (e as { type?: string })?.type;
  if (type === 'entity.parse.failed' || type === 'entity.too.large') { r.status(400).json({ error: { code: 'bad_request', message: 'That file or request could not be read.' } } satisfies ApiError); return; }
  console.error('[server]', e instanceof Error ? e.message : 'unknown error');
  r.status(502).json({ error: { code: 'upstream', message: 'Something went wrong on the local server.' } } satisfies ApiError);
}
