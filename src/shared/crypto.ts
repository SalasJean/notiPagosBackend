import { createHash, randomBytes } from 'node:crypto';

export const sha256Hex = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** Token opaco y aleatorio (256 bits) en base64url. */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
