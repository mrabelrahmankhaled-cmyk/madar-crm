// Server-only: encryption of the Meta credentials of each WhatsApp number.
//
// AES-256-GCM with a 32-byte key from WA_CREDENTIALS_KEY (base64), generated with
//   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
// Stored format: v1:<iv>:<auth tag>:<ciphertext> (base64 parts).
// Each value is bound to its number and field (additional authenticated data),
// so a ciphertext copied to another row or column does not decrypt.
//
// Fail closed: without a valid key nothing is encrypted or decrypted.
// Changing the key makes every stored credential unreadable (numbers must then
// be re-entered), so keep the same key in every environment that shares a database.
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

export type CredentialField = 'access_token' | 'app_secret' | 'verify_token'

const VERSION = 'v1'
const IV_BYTES = 12

export class CredentialsKeyError extends Error {
  constructor(message = 'WA_CREDENTIALS_KEY is missing or invalid (must be 32 random bytes, base64)') {
    super(message)
    this.name = 'CredentialsKeyError'
  }
}

export class CredentialsDecryptError extends Error {
  constructor(message = 'Stored credential could not be decrypted') {
    super(message)
    this.name = 'CredentialsDecryptError'
  }
}

function loadKey(): Buffer {
  const raw = process.env.WA_CREDENTIALS_KEY?.trim()
  if (!raw) throw new CredentialsKeyError()
  let key: Buffer
  try {
    key = Buffer.from(raw, 'base64')
  } catch {
    throw new CredentialsKeyError()
  }
  if (key.length !== 32) throw new CredentialsKeyError()
  return key
}

/** True when WA_CREDENTIALS_KEY is set to a valid 32-byte key. */
export function isCredentialsKeyConfigured(): boolean {
  try {
    loadKey()
    return true
  } catch {
    return false
  }
}

function aad(phoneAccountId: string, field: CredentialField): Buffer {
  return Buffer.from(`madar:wa:${phoneAccountId}:${field}`, 'utf8')
}

export function encryptCredential(plain: string, phoneAccountId: string, field: CredentialField): string {
  if (!plain) throw new Error('Nothing to encrypt')
  const key = loadKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad(phoneAccountId, field))
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ct.toString('base64')].join(':')
}

export function decryptCredential(stored: string, phoneAccountId: string, field: CredentialField): string {
  const key = loadKey()
  const parts = (stored || '').split(':')
  if (parts.length !== 4 || parts[0] !== VERSION) throw new CredentialsDecryptError()
  try {
    const iv = Buffer.from(parts[1], 'base64')
    const tag = Buffer.from(parts[2], 'base64')
    const ct = Buffer.from(parts[3], 'base64')
    if (iv.length !== IV_BYTES || tag.length !== 16) throw new Error('bad shape')
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(aad(phoneAccountId, field))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
  } catch {
    throw new CredentialsDecryptError()
  }
}

/** "EAAG…9x2a" style hint: first 3 and last 4 characters, never more than a quarter of the value. */
export function maskCredential(value: string): string {
  const v = (value || '').trim()
  if (v.length < 12) return '•••'
  return `${v.slice(0, 3)}•••${v.slice(-4)}`
}

/** Random webhook verify token (URL-safe, 32 bytes of entropy). */
export function generateVerifyToken(): string {
  return randomBytes(32).toString('base64url')
}

/** "•••beef": last 4 characters only (app secrets). */
export function maskSecretTail(value: string): string {
  const v = (value || '').trim()
  return v.length < 12 ? '•••' : `•••${v.slice(-4)}`
}
