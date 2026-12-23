/** What can go wrong, in words I can act on. `storage` = the browser would not keep something. */
export type FailCode = 'no_token' | 'bad_token' | 'offline' | 'rate_limited' | 'upstream' | 'not_found' | 'bad_request' | 'storage';
export class ApiFailure extends Error {
  constructor(public code: FailCode, message: string) { super(message); this.name = 'ApiFailure'; }
}
