// ─────────────────────────────────────────────────────────────────────────────
//  Shared TypeScript types for the WhatsApp Monitoring Service
//  These mirror the Supabase DB schema from migration 0033.
// ─────────────────────────────────────────────────────────────────────────────

/** Matches `public.phone_account_status` ENUM */
export type PhoneAccountStatus = 'active' | 'inactive' | 'suspended' | 'pending';

/** Matches `public.wa_access_role` ENUM */
export type WaAccessRole = 'admin' | 'monitor';

/** Matches `public.msg_sender_type` ENUM */
export type MsgSenderType = 'customer' | 'agent' | 'system';

/** Matches `public.msg_content_type` ENUM */
export type MsgContentType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker'
  | 'location'
  | 'contact_card'
  | 'template'
  | 'reaction'
  | 'unsupported';

/** Matches `public.msg_delivery_status` ENUM */
export type MsgDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

// ─── DB Row shapes (subset of columns we work with) ──────────────────────────

export interface PhoneAccountRow {
  id: string;
  phone_number: string;
  display_name: string;
  status: PhoneAccountStatus;
  wa_account_id: string | null;
}

export interface ChatRow {
  id: string;
  phone_account_id: string;
  customer_phone: string;
  contact_name: string | null;
  lead_id: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  unread_count: number;
  is_archived: boolean;
}

export interface MessageRow {
  id: string;
  chat_id: string;
  sender_type: MsgSenderType;
  sent_by_user_id: string | null;
  content_type: MsgContentType;
  text_body: string | null;
  media_caption: string | null;
  media_url: string | null;
  media_mime_type: string | null;
  media_size_bytes: number | null;
  template_name: string | null;
  metadata: Record<string, unknown>;
  wa_message_id: string | null;
  delivery_status: MsgDeliveryStatus | null;
  error_details: Record<string, unknown> | null;
  reply_to_message_id: string | null;
  sent_at: string;
  created_at: string;
}

// ─── Session state tracked per phone account ──────────────────────────────────

export type SessionStatus =
  | 'initializing'   // Socket created, waiting for first connection event
  | 'qr_pending'     // QR generated, waiting for scan
  | 'connected'      // Fully authenticated and syncing
  | 'reconnecting'   // Lost connection, retrying with backoff
  | 'logged_out'     // Auth was explicitly revoked (need new QR)
  | 'error';         // Fatal error, requires manual intervention

export interface SessionState {
  phoneAccountId: string;
  status: SessionStatus;
  /** Current QR string (raw, not base64 image — convert with qrcode library) */
  currentQr: string | null;
  /** Number of reconnection attempts since last successful connect */
  retryCount: number;
  /** Timer handle for the next reconnection attempt */
  retryTimer: ReturnType<typeof setTimeout> | null;
}

// ─── API payload types ────────────────────────────────────────────────────────

export interface SendMessagePayload {
  chat_id: string;
  text: string;
  sent_by_user_id: string;
  media_url?: string;
  media_type?: 'image' | 'audio';
}

export interface SendMessageResult {
  success: boolean;
  message_id?: string;
  wa_message_id?: string;
  error?: string;
}

export interface QrEventPayload {
  phone_account_id: string;
  qr_base64: string; // PNG data URL: "data:image/png;base64,..."
}
