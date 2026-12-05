// Lifetime of a refresh token: the JWT `exp` and the `expiresAt` of its refresh_tokens row.
// Keep the two in step.
export const REFRESH_TOKEN_EXPIRES_IN = '15d';
export const REFRESH_TOKEN_TTL_MS = 15 * 24 * 60 * 60 * 1000;
