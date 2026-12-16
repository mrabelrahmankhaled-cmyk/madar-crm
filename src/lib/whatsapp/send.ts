// Server-only: sending through the Cloud API (POST /<phone_number_id>/messages).
import { graphCall, type GraphError } from '@/lib/whatsapp/graph'

export type SendResult = { ok: true; wamid: string } | { ok: false; error: { code: number | null; title: string | null; messageAr: string } }

/** Arabic explanation for the common send errors. */
export function sendErrorMessage(e: GraphError): string {
  if (e.network) return 'تعذّر الاتصال بخوادم ميتا. حاول مرة أخرى.'
  switch (e.code) {
    case 131047: return 'مرّت أكثر من 24 ساعة على آخر رسالة من العميل: أرسل قالبًا معتمدًا.'
    case 131026: return 'تعذّر تسليم الرسالة لهذا الرقم (قد لا يملك واتساب أو لم يقبل الشروط).'
    case 131051: return 'نوع الرسالة غير مدعوم.'
    case 131052: case 131053: return 'تعذّر تجهيز الملف المرفق لدى ميتا.'
    case 131056: return 'أرسلت رسائل كثيرة لهذا العميل في وقت قصير. انتظر قليلًا.'
    case 130429: case 80007: case 4: case 613: return 'تم تجاوز حد الإرسال لدى ميتا. حاول بعد قليل.'
    case 131031: return 'حساب واتساب للأعمال مقفل لدى ميتا.'
    case 131042: return 'مشكلة في وسيلة الدفع بحساب ميتا: راجع WhatsApp Manager.'
    case 132000: return 'عدد متغيرات القالب لا يطابق القالب المعتمد.'
    case 132001: return 'القالب غير موجود أو غير معتمد بهذه اللغة.'
    case 132005: return 'نص القالب بعد التعبئة أطول من المسموح.'
    case 132007: return 'محتوى المتغيرات يخالف سياسة ميتا.'
    case 132012: return 'صيغة متغيرات القالب غير صحيحة.'
    case 368: return 'الرقم محظور مؤقتًا من الإرسال لدى ميتا.'
    case 190: return 'الـ Token غير صالح أو منتهي: حدّثه من إعدادات أرقام واتساب.'
    case 10: case 200: return 'الـ Token لا يملك صلاحية الإرسال (whatsapp_business_messaging).'
    case 100: return 'رفضت ميتا الطلب: راجع محتوى الرسالة.'
    default: return 'رفضت ميتا إرسال الرسالة.'
  }
}

export async function sendCloudMessage(
  phoneNumberId: string,
  creds: { accessToken: string; appSecret: string },
  to: string,
  message: Record<string, unknown>,
): Promise<SendResult> {
  const r = await graphCall<{ messages?: { id: string }[] }>(
    'POST', `${encodeURIComponent(phoneNumberId)}/messages`, creds,
    { body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/\D/g, ''), ...message } },
  )
  if (!r.ok) return { ok: false, error: { code: r.error.code ?? null, title: r.error.message ?? null, messageAr: sendErrorMessage(r.error) } }
  const wamid = r.data.messages?.[0]?.id
  if (!wamid) return { ok: false, error: { code: null, title: 'no message id', messageAr: 'لم تُرجع ميتا معرّف الرسالة.' } }
  return { ok: true, wamid }
}
