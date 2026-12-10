import { Router, type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import { logger } from '../logger.js';
import {
  downloadMetaMedia,
  uploadToSupabaseStorage,
} from '../services/mediaService.js';

const log = logger.child({ module: 'Route:Webhook' });

// ─────────────────────────────────────────────────────────────────────────────
//  Media message types reported by the Meta Cloud API
// ─────────────────────────────────────────────────────────────────────────────
const MEDIA_MESSAGE_TYPES = new Set([
  'image',
  'audio',
  'document',
  'video',
  'sticker',
]);

/**
 * Extracts the `id` and optional `caption` from the media-type sub-object
 * of an inbound WhatsApp message.
 *
 * Example message object shape from Meta:
 *   { type: 'image', image: { id: '...', mime_type: '...', caption: '...' } }
 */
function extractMediaId(
  message: Record<string, unknown>,
  type: string,
): { mediaId: string; caption?: string } | null {
  const mediaObj = message[type] as
    | { id?: string; caption?: string }
    | undefined;

  if (!mediaObj?.id) return null;

  return {
    mediaId: mediaObj.id,
    caption: mediaObj.caption,
  };
}

export function createWebhookRouter(): Router {
  const router = Router();

  // ---------------------------------------------------------------------------
  //  Security Middleware: Webhook Signature Verification
  // ---------------------------------------------------------------------------
  // Meta signs the payload with HMAC-SHA256 using the App Secret.
  // We compute the expected signature from the raw body and compare it.
  router.use((req: Request & { rawBody?: Buffer }, res: Response, next: NextFunction) => {
    // Only apply to POST requests
    if (req.method !== 'POST') {
      return next();
    }

    const signatureHeader = req.headers['x-hub-signature-256'];
    const appSecret = process.env.META_APP_SECRET || process.env.APP_SECRET;

    if (!appSecret) {
      // Fail closed: without the secret we cannot tell Meta from an attacker.
      // For local testing only, ALLOW_UNSIGNED_WEBHOOKS=true bypasses this.
      if (process.env.ALLOW_UNSIGNED_WEBHOOKS === 'true') {
        log.warn('META_APP_SECRET not set and ALLOW_UNSIGNED_WEBHOOKS=true - skipping signature check (DEV ONLY).');
        return next();
      }
      log.error('META_APP_SECRET is not configured - rejecting webhook (fail closed).');
      res.status(500).send('Webhook signature secret not configured');
      return;
    }

    if (!signatureHeader || typeof signatureHeader !== 'string') {
      log.warn('Missing X-Hub-Signature-256 header.');
      res.status(401).send('Missing signature');
      return;
    }

    if (!req.rawBody) {
      log.error('req.rawBody is missing. Ensure express.json is configured with verify.');
      res.status(500).send('Internal Server Error');
      return;
    }

    const expectedSignature = `sha256=${crypto
      .createHmac('sha256', appSecret)
      .update(req.rawBody)
      .digest('hex')}`;

    if (
      signatureHeader.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(
        Buffer.from(signatureHeader),
        Buffer.from(expectedSignature)
      )
    ) {
      log.warn('Invalid Webhook Signature.');
      res.status(401).send('Invalid signature');
      return;
    }

    next();
  });

  // ---------------------------------------------------------------------------
  //  GET /api/webhook
  //  Meta Webhook Verification
  // ---------------------------------------------------------------------------
  router.get('/', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    const verifyToken = process.env.WEBHOOK_VERIFY_TOKEN;

    if (!verifyToken) {
      log.error('WEBHOOK_VERIFY_TOKEN is not configured.');
      res.sendStatus(500);
      return;
    }

    if (mode === 'subscribe' && token === verifyToken) {
      log.info('Webhook verified successfully by Meta.');
      res.status(200).send(challenge);
    } else {
      log.warn('Webhook verification failed (invalid token or mode).');
      res.sendStatus(403);
    }
  });

  // ---------------------------------------------------------------------------
  //  POST /api/webhook
  //  Inbound Messages & Status Updates from Meta
  // ---------------------------------------------------------------------------
  router.post('/', (req: Request, res: Response) => {
    // Meta requires us to immediately return 200 OK so they know we received it.
    // All processing happens asynchronously after the response is sent.
    res.status(200).send('EVENT_RECEIVED');

    // Kick off async processing — errors are caught internally so they cannot
    // crash the process or affect the already-sent 200 response.
    processWebhookPayload(req.body).catch((err) => {
      log.error({ err }, 'Unhandled error in async webhook processor');
    });
  });

  return router;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Async webhook processor — runs after the 200 response is sent
// ─────────────────────────────────────────────────────────────────────────────

async function processWebhookPayload(body: unknown): Promise<void> {
  try {
    const payload = body as Record<string, unknown>;

    // Check if it's a WhatsApp API event
    if (payload.object !== 'whatsapp_business_account') {
      return;
    }

    // Payload structure: entry[0].changes[0].value
    const entries = payload.entry as Array<Record<string, unknown>> | undefined;
    const entry = entries?.[0];
    const changes = entry?.changes as Array<Record<string, unknown>> | undefined;
    const change = changes?.[0];
    const value = change?.value as Record<string, unknown> | undefined;

    if (!value) return;

    // ── 1. Handle Inbound Messages ──────────────────────────────────────────
    const messages = value.messages as Array<Record<string, unknown>> | undefined;
    if (messages && messages.length > 0) {
      const message = messages[0];
      const contacts = value.contacts as Array<Record<string, unknown>> | undefined;
      const contact = contacts?.[0];

      // Extract common fields
      const fromPhone = message.from as string | undefined;
      const msgId = message.id as string | undefined;
      const timestamp = message.timestamp as string | undefined;
      const msgType = message.type as string | undefined;

      // Extract wa_id (BSUID) and pushName
      const waId = (contact?.wa_id as string | undefined);
      const pushName = (contact?.profile as Record<string, unknown> | undefined)?.name as
        | string
        | undefined;

      // Handle text bodies
      const textBody =
        (message.text as Record<string, unknown> | undefined)?.body as string | undefined ?? '';

      // Base log context shared across text and media messages
      const baseLogCtx = { fromPhone, msgId, timestamp, waId, pushName, msgType };

      // ── Media message branch ───────────────────────────────────────────────
      if (msgType && MEDIA_MESSAGE_TYPES.has(msgType)) {
        const extracted = extractMediaId(message, msgType);

        if (!extracted) {
          log.warn(
            { ...baseLogCtx },
            'Media message detected but could not extract media id — skipping download',
          );
        } else {
          const { mediaId, caption } = extracted;

          log.info(
            { ...baseLogCtx, mediaId, caption },
            'Inbound media message received — starting download pipeline',
          );

          // Download + upload pipeline — isolated in its own try/catch so
          // a failure here never propagates and crashes the webhook handler.
          try {
            const { buffer, mimeType } = await downloadMetaMedia(mediaId);
            const publicUrl = await uploadToSupabaseStorage(buffer, mimeType, mediaId);

            log.info(
              {
                fromPhone,
                msgId,
                timestamp,
                waId,
                pushName,
                msgType,
                mediaId,
                mimeType,
                caption,
                publicUrl,
              },
              'Inbound media processed and stored in Supabase',
            );

            // TODO: Persist message row to Supabase with media_url = publicUrl
          } catch (mediaErr) {
            log.error(
              { ...baseLogCtx, mediaId, err: mediaErr },
              'Failed to download/upload media — message will be recorded without media_url',
            );
            // Graceful degradation: continue without crashing; the message can
            // still be persisted with a null media_url if desired.
          }
        }
      } else {
        // ── Text (or other non-media) message branch ───────────────────────
        log.info(
          {
            fromPhone,
            msgId,
            timestamp,
            textBody,
            waId,
            pushName,
          },
          'Received inbound message from Meta',
        );

        // TODO: Integrate with Supabase messageHandler.ts
      }
    }

    // ── 2. Handle Message Status Updates (Delivery Receipts) ─────────────────
    const statuses = value.statuses as Array<Record<string, unknown>> | undefined;
    if (statuses && statuses.length > 0) {
      const statusObj = statuses[0];

      const msgId = statusObj.id as string | undefined;
      const status = statusObj.status as string | undefined; // 'sent' | 'delivered' | 'read' | 'failed'
      const recipientId = statusObj.recipient_id as string | undefined;

      log.info(
        { msgId, status, recipientId },
        'Received message status update from Meta',
      );

      // TODO: Update delivery_status in Supabase messages table
    }
  } catch (err) {
    log.error({ err }, 'Error processing webhook payload');
  }
}
