import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createTenantAdminClient, tenantForMetaPhoneNumberId } from '@/lib/supabase/tenant';

/**
 * Meta signs every webhook with HMAC-SHA256 of the raw body using the App Secret
 * (header X-Hub-Signature-256). Reject anything that is not signed by Meta.
 */
function isValidMetaSignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret || !signatureHeader?.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  const received = signatureHeader.slice('sha256='.length);
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
}

// Helper function to process the incoming message asynchronously
async function processIncomingMessage(payload: any) {
  try {
    // 2. Parse Payload
    if (!payload.entry || payload.entry.length === 0) return;
    const changes = payload.entry[0].changes;
    if (!changes || changes.length === 0) return;
    const value = changes[0].value;
    
    // We only care about incoming messages for this logic
    if (!value.messages || value.messages.length === 0) return;

    const wa_account_meta_id = value.metadata.phone_number_id;
    const message = value.messages[0];
    
    // Only process text messages for now
    if (message.type !== 'text') {
      console.log(`Received non-text message type: ${message.type}. Skipping.`);
      return;
    }

    const customer_phone = message.from;
    const meta_message_id = message.id;
    const message_text = message.text.body;

    // 3. Resolve the tenant that owns this WhatsApp number, then work only inside it
    const tenantId = await tenantForMetaPhoneNumberId(wa_account_meta_id);
    if (!tenantId) {
      console.error(`No tenant owns Meta WA Account ID: ${wa_account_meta_id}`);
      return;
    }
    const supabaseAdmin = createTenantAdminClient(tenantId) as any;

    const { data: account, error: accountError } = await supabaseAdmin
      .from('wa_accounts')
      .select()
      .eq('wa_account_id', wa_account_meta_id)
      .single();

    if (accountError || !account) {
      console.error(`Could not find internal account for Meta WA Account ID: ${wa_account_meta_id}`);
      return;
    }

    // 4. Match Lead
    const { data: lead, error: leadError } = await supabaseAdmin
      .from('leads')
      .select()
      .eq('unified_phone', customer_phone)
      .single();

    if (leadError || !lead) {
      console.warn(`Received message from unknown phone number: ${customer_phone}. Lead not found.`);
      // Handle the case gracefully as requested (e.g., logging it for now)
      return;
    }

    // 5. Find or Create Conversation (Upsert logic with increment)
    let conversationId: string;
    
    const { data: existingConv } = await supabaseAdmin
      .from('wa_conversations')
      .select()
      .eq('lead_id', lead.id)
      .eq('wa_account_id', account.id)
      .single();

    if (existingConv) {
      conversationId = existingConv.id;
      // Update existing conversation
      await supabaseAdmin
        .from('wa_conversations')
        .update({
          last_message_at: new Date().toISOString(),
          unread_count: existingConv.unread_count + 1
        })
        .eq('id', existingConv.id);
    } else {
      // Create new conversation
      const { data: newConv, error: convError } = await supabaseAdmin
        .from('wa_conversations')
        .insert({
          lead_id: lead.id,
          wa_account_id: account.id,
          last_message_at: new Date().toISOString(),
          unread_count: 1
        })
        .select()
        .single();
        
      if (convError || !newConv) {
        console.error('Failed to create wa_conversation:', convError);
        return;
      }
      conversationId = newConv.id;
    }

    // 6. Insert Message
    const { error: msgError } = await supabaseAdmin
      .from('wa_messages')
      .insert({
        conversation_id: conversationId,
        meta_message_id: meta_message_id,
        direction: 'inbound',
        message_type: 'text',
        content: { text: message_text },
        // status is null for inbound messages initially, or you can map it if preferred
      });

    if (msgError) {
      console.error('Failed to insert wa_messages:', msgError);
    } else {
      console.log(`Successfully saved incoming message ${meta_message_id} from ${customer_phone}`);
    }

  } catch (error) {
    console.error('Error in processIncomingMessage:', error);
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const verifyToken = process.env.WA_VERIFY_TOKEN;

  // Webhook verification from Meta (fails closed without WA_VERIFY_TOKEN;
  // constant-time comparison of equal-length hashes).
  const tokenOk = !!verifyToken && typeof token === 'string' &&
    crypto.timingSafeEqual(
      crypto.createHash('sha256').update(token).digest(),
      crypto.createHash('sha256').update(verifyToken).digest(),
    );
  if (mode === 'subscribe' && tokenOk) {
    // Return just the challenge string as a plain text response
    return new NextResponse(challenge ?? '', { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  } else {
    // Forbidden if tokens don't match
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    if (!isValidMetaSignature(rawBody, request.headers.get('x-hub-signature-256'))) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }
    const body = JSON.parse(rawBody);

    if (body.object === 'whatsapp_business_account') {
      // Awaited: on serverless hosts, work left running after the response
      // is returned may be frozen or killed. Processing is a few quick queries.
      await processIncomingMessage(body);
    }

    // CRUCIAL: Always return a 200 OK response as quickly as possible,
    // otherwise Meta will assume the delivery failed and will keep retrying.
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error('Error parsing WhatsApp webhook:', error);
    // Still return 200 to prevent infinite retries from Meta on malformed requests
    return NextResponse.json({ success: false, message: 'Internal Error' }, { status: 200 });
  }
}
