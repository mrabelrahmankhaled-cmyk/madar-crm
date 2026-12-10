import { Router, type Request, type Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '../supabase.js';
import { logger } from '../logger.js';
import type { SendMessagePayload, SendMessageResult } from '../types.js';

const log = logger.child({ module: 'Route:Send' });

/**
 * Verifies the caller's Supabase session token (Authorization: Bearer <jwt>)
 * and returns the user id, or null when missing/invalid/expired.
 */
async function authenticateAgent(req: Request): Promise<{ userId: string; token: string } | null> {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return { userId: data.user.id, token };
}

/**
 * Client that runs queries AS the agent (their JWT), so Row Level Security
 * decides which chats they may access - exactly the same rules the CRM inbox
 * uses to show them the chat in the first place.
 */
function clientAsAgent(token: string) {
  // Anon key + the agent's JWT is the documented "act as this user" pattern.
  // (Falls back to the service key as apikey; the Authorization header still
  // carries the agent's JWT, so PostgREST evaluates RLS as that agent.)
  const apiKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(process.env.SUPABASE_URL!, apiKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

// -----------------------------------------------------------------------------
//  POST /api/whatsapp/send
//
//  Sends a reply message from a company WhatsApp number to a customer via
//  the Official Meta Graph API.
//
//  Request body (JSON):
//    {
//      "chat_id":         "<uuid>",    // The chat record in the `chats` table
//      "text":            "Hello!",    // Plain text message body
//      "sent_by_user_id": "<uuid>"     // CRM user who triggered the send
//    }
// -----------------------------------------------------------------------------

export function createSendRouter(): Router {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    try {
      // -- 0. Authenticate the CRM agent ----------------------------------------
      const agent = await authenticateAgent(req);
      if (!agent) {
        res.status(401).json({ error: 'Unauthorized: missing or invalid session' });
        return;
      }

      // -- Validate request body -----------------------------------------------
      const body = req.body as Partial<SendMessagePayload>;
      const { chat_id, text = '', media_url, media_type } = body;
      // Never trust the client for identity: the sender is the authenticated agent.
      const sent_by_user_id = agent.userId;

      const validationErrors: string[] = [];

      if (!chat_id || typeof chat_id !== 'string') {
        validationErrors.push('chat_id is required and must be a string (UUID)');
      }
      
      // If neither text nor media is provided, it's an error
      if ((!text || typeof text !== 'string' || text.trim().length === 0) && !media_url) {
        validationErrors.push('text or media_url is required');
      }
      
      if (text && text.length > 4096) {
        validationErrors.push('text exceeds WhatsApp maximum message length of 4096 characters');
      }

      if (validationErrors.length > 0) {
        res.status(400).json({ error: 'Validation failed', details: validationErrors });
        return;
      }

      // -- 1. Retrieve the Chat (as the agent: RLS = may this agent use this chat?)
      const { data: chatData, error: chatError } = await clientAsAgent(agent.token)
        .from('chats')
        .select('customer_phone, phone_account_id')
        .eq('id', chat_id)
        .single();

      if (chatError || !chatData) {
        log.warn({ chat_id, err: chatError }, 'Chat not found');
        res.status(404).json({ error: 'Chat not found' });
        return;
      }

      const { customer_phone } = chatData;

      // Make sure it is purely numeric for the Cloud API (usually doesn't need '+')
      const cleanPhone = customer_phone.replace(/^\+/, '');

      // -- 2. Build the Payload for Meta Graph API -----------------------------
      const metaToken = process.env.META_ACCESS_TOKEN;
      const phoneNumberId = process.env.PHONE_NUMBER_ID;
      const apiVersion = process.env.META_API_VERSION || 'v21.0';

      if (!metaToken || !phoneNumberId) {
        log.error('Missing META_ACCESS_TOKEN or PHONE_NUMBER_ID in env.');
        res.status(500).json({ error: 'Server configuration error' });
        return;
      }

      // We send a text message format as per Meta Docs
      const metaPayload = {
        messaging_product: 'whatsapp',
        to: cleanPhone,
        type: 'text',
        text: {
          body: text,
        },
      };

      // -- 3. Send to Meta Graph API -------------------------------------------
      log.info({ chat_id, customer_phone: cleanPhone }, 'Sending message via Meta Graph API');
      
      const response = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${metaToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metaPayload),
      });

      const responseData = (await response.json()) as any;

      if (!response.ok) {
        log.error({ status: response.status, responseData }, 'Failed to send message via Graph API');
        res.status(500).json({ error: 'Failed to send WhatsApp message', details: responseData });
        return;
      }

      // Extract the WhatsApp assigned message ID
      const waMessageId = responseData.messages?.[0]?.id || 'unknown';

      // -- 4. Save to Database -------------------------------------------------
      // Normally we wait for the Webhook to tell us it's sent, but for optimistic UI,
      // we can save the outbound message directly to Supabase now.
      const { error: msgInsertError } = await supabase
        .from('messages')
        .insert({
          chat_id,
          phone_account_id: chatData.phone_account_id,
          sent_by_user_id,
          customer_phone,
          message_type: 'text',
          direction: 'outbound',
          text_body: text,
          status: 'sent',
          wa_message_id: waMessageId,
        });

      if (msgInsertError) {
        log.error({ err: msgInsertError }, 'Failed to insert outbound message to DB');
        // We still return success because WhatsApp DID send it
      } else {
        // Update chat's last message
        await supabase
          .from('chats')
          .update({
            last_message_at: new Date().toISOString(),
            last_message_preview: text.substring(0, 100),
            unread_count: 0 // Reset unread since agent replied
          })
          .eq('id', chat_id);
      }

      // -- 5. Return success ---------------------------------------------------
      const result: SendMessageResult = {
        success: true,
        wa_message_id: waMessageId,
      };

      res.status(200).json(result);
    } catch (err) {
      log.error({ err }, 'Unhandled error in send endpoint');
      res.status(500).json({ error: 'Internal Server Error' });
    }
  });

  return router;
}
