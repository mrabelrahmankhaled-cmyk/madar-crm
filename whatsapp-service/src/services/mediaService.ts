import { supabase } from '../supabase.js';
import { logger } from '../logger.js';

const log = logger.child({ module: 'MediaService' });

// ─────────────────────────────────────────────────────────────────────────────
//  MIME → file extension mapping
//  Extend as more media types are encountered.
// ─────────────────────────────────────────────────────────────────────────────
const MIME_TO_EXT: Record<string, string> = {
  // Images
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  // Audio
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/amr': 'amr',
  'audio/opus': 'opus',
  'audio/wav': 'wav',
  // Video
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'video/webm': 'webm',
  // Documents
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/csv': 'csv',
};

/**
 * Resolves a MIME type to a file extension string (without the leading dot).
 * Falls back to the subtype portion of the MIME type (e.g. "jpeg") if unknown.
 */
function extensionFromMimeType(mimeType: string): string {
  // Strip any codec parameters (e.g. "audio/ogg; codecs=opus" -> "audio/ogg")
  const normalised = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_TO_EXT[normalised] ?? normalised.split('/')[1] ?? 'bin';
}

// ─────────────────────────────────────────────────────────────────────────────
//  Result types
// ─────────────────────────────────────────────────────────────────────────────

export interface DownloadedMedia {
  buffer: Buffer;
  mimeType: string;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Step 1 — Resolve media URL from Meta and download binary payload
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Downloads a media object from the Meta Graph API.
 *
 * Flow:
 *   1. GET `/{version}/{mediaId}` -> resolves to `{ url, mime_type, ... }`
 *   2. GET the resolved CDN `url` -> binary payload
 *
 * Both requests carry a Bearer token from META_ACCESS_TOKEN.
 *
 * @throws Error if either network call fails or the payload is malformed.
 */
export async function downloadMetaMedia(mediaId: string): Promise<DownloadedMedia> {
  const apiVersion = process.env.META_API_VERSION ?? 'v21.0';
  const accessToken = process.env.META_ACCESS_TOKEN;

  if (!accessToken) {
    throw new Error('META_ACCESS_TOKEN environment variable is not configured.');
  }

  const metaApiUrl = `https://graph.facebook.com/${apiVersion}/${mediaId}`;

  log.debug({ mediaId, metaApiUrl }, 'Resolving Meta media URL');

  // -- Step 1: Resolve CDN URL and MIME type ----------------------------------
  const metaRes = await fetch(metaApiUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!metaRes.ok) {
    const errText = await metaRes.text().catch(() => '(no body)');
    throw new Error(
      `Meta Graph API returned ${metaRes.status} for mediaId=${mediaId}: ${errText}`,
    );
  }

  const metaJson = (await metaRes.json()) as {
    url?: string;
    mime_type?: string;
    file_size?: number;
    sha256?: string;
    messaging_product?: string;
    id?: string;
  };

  const { url: cdnUrl, mime_type: mimeType } = metaJson;

  if (!cdnUrl || !mimeType) {
    throw new Error(
      `Unexpected Meta API response for mediaId=${mediaId}: missing url or mime_type. ` +
        `Got: ${JSON.stringify(metaJson)}`,
    );
  }

  log.debug({ mediaId, mimeType }, 'Resolved Meta media CDN URL, downloading binary');

  // -- Step 2: Download the binary payload from Meta's CDN --------------------
  const cdnRes = await fetch(cdnUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!cdnRes.ok) {
    throw new Error(
      `CDN download failed for mediaId=${mediaId}: HTTP ${cdnRes.status}`,
    );
  }

  const arrayBuffer = await cdnRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  log.info(
    { mediaId, mimeType, sizeBytes: buffer.byteLength },
    'Meta media downloaded successfully',
  );

  return { buffer, mimeType };
}

// ─────────────────────────────────────────────────────────────────────────────
//  Step 2 — Upload buffer to Supabase Storage and return the public URL
// ─────────────────────────────────────────────────────────────────────────────

const STORAGE_BUCKET = 'whatsapp_media';

/**
 * Uploads a media buffer to the `whatsapp_media` Supabase Storage bucket.
 *
 * File path convention: `inbound/{timestamp}_{mediaId}.{ext}`
 *
 * @returns The public URL of the uploaded file.
 * @throws Error if the upload fails.
 */
export async function uploadToSupabaseStorage(
  buffer: Buffer,
  mimeType: string,
  mediaId: string,
): Promise<string> {
  const ext = extensionFromMimeType(mimeType);
  const filePath = `inbound/${Date.now()}_${mediaId}.${ext}`;

  log.debug({ mediaId, filePath, mimeType }, 'Uploading media to Supabase Storage');

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, buffer, {
      contentType: mimeType,
      // Do not overwrite if the exact same mediaId+timestamp somehow collides
      upsert: false,
    });

  if (uploadError) {
    throw new Error(
      `Supabase Storage upload failed for mediaId=${mediaId}: ${uploadError.message}`,
    );
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(filePath);

  log.info({ mediaId, filePath, publicUrl }, 'Media uploaded to Supabase Storage');

  return publicUrl;
}
