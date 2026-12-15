import { NextRequest, NextResponse } from 'next/server';
import { getTenantAdmin, TenantAccessError } from '@/lib/supabase/tenant';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { wa_account_id, lead_id, message_text } = body;

    // Validate required fields
    if (!wa_account_id || !lead_id || !message_text) {
      return NextResponse.json(
        { error: 'Missing required fields: wa_account_id, lead_id, or message_text' },
        { status: 400 }
      );
    }

    // Signed-in user only; every query below is locked to the user's tenant.
    let ctx
    try {
      ctx = await getTenantAdmin();
    } catch (e) {
      if (e instanceof TenantAccessError) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      throw e;
    }
    // Sending from a company WhatsApp Cloud API number: WhatsApp admins only
    // (legacy ADMIN role or the manage_whatsapp permission). The lead itself is
    // still read below through the user's RLS client (their scope only).
    const { data: isWaAdmin } = await (ctx.supabase as any).rpc('is_wa_super_admin');
    if (isWaAdmin !== true) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const supabaseAdmin = ctx.admin as any;

    // 1. Fetch WA Account to get the Meta account ID and access token
    const { data: account, error: accountError } = await supabaseAdmin
      .from('wa_accounts')
      .select()
      .eq('id', wa_account_id)
      .single();

    if (accountError || !account) {
      return NextResponse.json(
        { error: 'WhatsApp account not found or inactive' },
        { status: 404 }
      );
    }

    // 2. Fetch the Lead to get their phone number
    const { data: lead, error: leadError } = await (ctx.supabase as any)
      .from('leads')
      .select()
      .eq('id', lead_id)
      .single();

    if (leadError || !lead || !lead.unified_phone) {
      return NextResponse.json(
        { error: 'Lead or lead phone number not found' },
        { status: 404 }
      );
    }

    // Meta API expects the phone number without leading '+'
    const recipientPhone = lead.unified_phone.replace(/^\+/, '');

    // 3. Make Meta Graph API Call
    const metaApiUrl = `https://graph.facebook.com/v20.0/${account.wa_account_id}/messages`;
    
    const metaResponse = await fetch(metaApiUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${account.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: recipientPhone,
        type: 'text',
        text: { body: message_text },
      }),
    });

    const metaData = await metaResponse.json();

    if (!metaResponse.ok) {
      console.error('Meta API Error:', metaData);
      return NextResponse.json(
        { error: 'Failed to send message via Meta', details: metaData },
        { status: 500 }
      );
    }

    // Extract the message ID provided by Meta
    const meta_message_id = metaData.messages?.[0]?.id;
    if (!meta_message_id) {
      return NextResponse.json(
        { error: 'Meta API succeeded but did not return a message ID' },
        { status: 500 }
      );
    }

    // 4. Database Logging
    let conversationId: string;
    
    // Find or create conversation
    const { data: existingConv } = await supabaseAdmin
      .from('wa_conversations')
      .select()
      .eq('lead_id', lead_id)
      .eq('wa_account_id', wa_account_id)
      .single();

    if (existingConv) {
      conversationId = existingConv.id;
      // Update last_message_at (outbound messages don't increment unread_count)
      await supabaseAdmin
        .from('wa_conversations')
        .update({ last_message_at: new Date().toISOString() })
        .eq('id', conversationId);
    } else {
      // Create new conversation link
      const { data: newConv, error: convError } = await supabaseAdmin
        .from('wa_conversations')
        .insert({
          lead_id: lead_id,
          wa_account_id: wa_account_id,
          last_message_at: new Date().toISOString(),
          unread_count: 0 // Initialize at 0 for outbound
        })
        .select()
        .single();
        
      if (convError || !newConv) {
        console.error('Failed to create wa_conversation:', convError);
        return NextResponse.json(
          { error: 'Message sent, but failed to create conversation log', meta_message_id },
          { status: 500 }
        );
      }
      conversationId = newConv.id;
    }

    // Insert the outbound message record
    const { error: msgError } = await supabaseAdmin
      .from('wa_messages')
      .insert({
        conversation_id: conversationId,
        meta_message_id: meta_message_id,
        direction: 'outbound',
        message_type: 'text',
        content: { text: message_text },
        status: 'sent',
      });

    if (msgError) {
      console.error('Failed to insert outbound message log:', msgError);
      // We still return 200 since the message itself was actually sent successfully via Meta
    }

    return NextResponse.json({ success: true, meta_message_id }, { status: 200 });
  } catch (error) {
    console.error('Error in /api/whatsapp/send:', error);
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    );
  }
}
