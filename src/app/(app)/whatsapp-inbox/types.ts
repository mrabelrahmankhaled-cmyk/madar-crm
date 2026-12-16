// Shared types for the WhatsApp inbox.

export interface Chat {
  id: string
  phone_account_id: string
  customer_phone: string
  contact_name: string | null
  lead_id: string | null
  assigned_to: string | null
  assigned_at: string | null
  last_inbound_at: string | null
  last_message_at: string | null
  last_message_preview: string | null
  unread_count: number
  is_archived: boolean
  phone_accounts: { id: string; display_name: string; phone_number: string | null } | null
  leads: { id: string; lead_name: string } | null
}

export const CHAT_SELECT =
  'id, phone_account_id, customer_phone, contact_name, lead_id, assigned_to, assigned_at, last_inbound_at, ' +
  'last_message_at, last_message_preview, unread_count, is_archived, ' +
  'phone_accounts ( id, display_name, phone_number ), leads ( id, lead_name )'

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
  content_type: MsgContentType
  text_body: string | null
  media_url: string | null
  media_caption: string | null
  media_mime_type: string | null
  template_name: string | null
  metadata: Record<string, any> | null
  delivery_status: MsgDeliveryStatus | null
  error_details: Record<string, any> | null
  sent_at: string
  sent_by_user_id: string | null
}

export const MESSAGE_SELECT =
  'id, chat_id, sender_type, content_type, text_body, media_url, media_caption, media_mime_type, template_name, ' +
  'metadata, delivery_status, error_details, sent_at, sent_by_user_id'

export interface InboxViewer {
  userId: string
  tenantId: string
  canReply: boolean
  canConvert: boolean
  members: Record<string, string>
}
