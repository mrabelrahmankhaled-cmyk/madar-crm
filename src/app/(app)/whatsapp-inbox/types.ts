// ─────────────────────────────────────────────────────────────────────────────
//  Shared types for the WhatsApp Inbox feature.
//  Imported by InboxClient, ChatList, ChatWindow, MessageBubble.
// ─────────────────────────────────────────────────────────────────────────────

export interface PhoneAccountSlim {
  id: string
  phone_number: string
  display_name: string
}

export interface Chat {
  id: string
  customer_phone: string
  contact_name: string | null
  last_message_at: string | null
  last_message_preview: string | null
  unread_count: number
  is_archived: boolean
  phone_accounts: PhoneAccountSlim | null
}

export type MsgSenderType = 'customer' | 'agent' | 'system'
export type MsgContentType =
  | 'text' | 'image' | 'video' | 'audio' | 'document'
  | 'sticker' | 'location' | 'contact_card' | 'template'
  | 'reaction' | 'unsupported'
export type MsgDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed'

export interface Message {
  id: string
  chat_id: string
  sender_type: MsgSenderType
  /** Canonical content type — maps 1:1 to the msg_content_type DB enum. */
  content_type: MsgContentType
  text_body: string | null
  media_url: string | null
  media_caption: string | null
  media_mime_type: string | null
  delivery_status: MsgDeliveryStatus | null
  sent_at: string
  // Joined from profiles when sender_type = 'agent'
  sent_by_user_id: string | null
}
