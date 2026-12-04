/** Shared domain error codes used across authentication, access and HTTP boundaries. */
export class AccessError extends Error {constructor(readonly code:string){super(code)}}
