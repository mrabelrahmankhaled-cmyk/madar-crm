import LegalPage, { COMPANY } from '../legal/LegalPage'

export const metadata = { title: 'حذف البيانات | Data Deletion' }

export default function DataDeletionPage() {
  const e = COMPANY.email
  return (
    <LegalPage
      title="تعليمات حذف البيانات"
      titleEn="Data Deletion Instructions"
      ar={[
        { h: 'إذا كنت صاحب حساب شركة على مدار', p: [[
          `أرسل من البريد المسجّل لمدير الشركة رسالة إلى ${e} بعنوان «طلب حذف بيانات» واذكر اسم الشركة.`,
          'سنؤكد هويتك ثم نحذف حساب الشركة وكل بياناتها (المستخدمون والعملاء والملاحظات والمكالمات ورسائل واتساب وتقارير الذكاء الاصطناعي) خلال 30 يوماً.',
          'يمكنك طلب نسخة من بياناتك قبل الحذف.',
          'نحتفظ فقط بما يلزمنا القانون به، مثل سجلات الفواتير.',
        ]] },
        { h: 'إذا كنت عميلاً تواصلت معك شركة تستخدم مدار (مثلاً عبر واتساب)', p: [
          'الشركة التي تواصلت معك هي المسؤولة عن بياناتك. اطلب منها حذف بياناتك مباشرة، ويمكنها حذف سجلك من داخل النظام.',
          `إن لم تتمكن من الوصول إليها، راسلنا على ${e} مع رقم الهاتف واسم الشركة، وسنحوّل الطلب إليها ونتابع تنفيذه.`,
        ] },
        { h: 'تسجيل الدخول عبر فيسبوك أو ربط واتساب', p: ['إذا ربطت حساب Meta بمدار، يمكنك أيضاً إزالة التطبيق من إعدادات حسابك على فيسبوك (الإعدادات ← التطبيقات ومواقع الويب)، ثم مراسلتنا لحذف البيانات المخزّنة لدينا.'] },
      ]}
      en={[
        { h: 'If you own a company account on Madar', p: [[
          `From the company administrator’s registered email, send a message to ${e} with the subject “Data deletion request” and include the company name.`,
          'After verifying your identity we delete the company account and all its data (users, leads, notes, calls, WhatsApp messages and AI reports) within 30 days.',
          'You may request an export of your data before deletion.',
          'We keep only what the law requires, such as billing records.',
        ]] },
        { h: 'If you are a customer contacted by a business that uses Madar (e.g. via WhatsApp)', p: [
          'The business that contacted you controls your data. Ask it to delete your data directly; it can delete your record inside the app.',
          `If you cannot reach it, email us at ${e} with your phone number and the business name, and we will forward the request and follow up.`,
        ] },
        { h: 'Facebook login or WhatsApp connection', p: ['If you connected a Meta account to Madar, you can also remove the app from your Facebook settings (Settings → Apps and Websites), then email us to delete the data we store.'] },
      ]}
    />
  )
}
