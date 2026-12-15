import LegalPage, { COMPANY } from '../legal/LegalPage'

export const metadata = { title: 'شروط الاستخدام | Terms of Service' }

export default function TermsPage() {
  const e = COMPANY.email
  return (
    <LegalPage
      title="شروط الاستخدام"
      titleEn="Terms of Service"
      ar={[
        { h: '1. القبول', p: [`باستخدامك «مدار» المقدَّم من ${COMPANY.name} فإنك توافق على هذه الشروط نيابة عن نفسك وعن الشركة التي تمثّلها.`] },
        { h: '2. الحساب', p: ['أنت مسؤول عن سرية بيانات الدخول وعن كل نشاط يتم من حسابات شركتك. يحدد مدير الشركة المستخدمين وصلاحياتهم.'] },
        { h: '3. الاشتراك والدفع', p: ['تبدأ الخدمة بفترة تجريبية، ثم تستمر وفق الباقة المختارة. عند انتهاء الفترة التجريبية أو تأخر الدفع قد يُقفل الوصول إلى الحساب حتى التجديد، مع الاحتفاظ بالبيانات وفق سياسة الخصوصية. الأسعار المعلنة لا تشمل الضرائب ما لم يُذكر غير ذلك.'] },
        { h: '4. الاستخدام المقبول', p: [[
          'لا تستخدم الخدمة لإرسال رسائل مزعجة أو رسائل لأشخاص لم يوافقوا على التواصل معهم.',
          'التزم بسياسات واتساب ومنصات التواصل التي تربطها بالنظام.',
          'لا تحاول الوصول إلى بيانات شركات أخرى أو تعطيل الخدمة.',
          'لا تُدخل بيانات تخالف القانون أو لا تملك حق معالجتها.',
        ]] },
        { h: '5. بياناتك', p: ['تبقى بياناتك ملكاً لشركتك. تمنحنا الحق في معالجتها فقط بالقدر اللازم لتقديم الخدمة. يمكنك طلب تصدير بياناتك أو حذفها في أي وقت.'] },
        { h: '6. الذكاء الاصطناعي', p: ['مخرجات المساعد الذكي اقتراحات قد تحتوي على أخطاء، وأنت مسؤول عن مراجعتها قبل الاعتماد عليها أو إرسالها لعملائك. الأرقام في تقارير المدير محسوبة من قاعدة البيانات مباشرة.'] },
        { h: '7. التوفر', p: ['نبذل جهداً معقولاً لإبقاء الخدمة متاحة، لكننا لا نضمن عملها دون انقطاع، خاصة الخدمات التي تعتمد على أطراف خارجية مثل واتساب أو مزوّد الذكاء الاصطناعي.'] },
        { h: '8. حدود المسؤولية', p: ['في الحدود التي يسمح بها القانون، لا تتجاوز مسؤوليتنا الإجمالية المبالغ التي دفعتها شركتك خلال الأشهر الثلاثة السابقة للمطالبة، ولا نتحمل الخسائر غير المباشرة.'] },
        { h: '9. الإنهاء', p: ['يمكنك إلغاء الاشتراك في أي وقت. يحق لنا إيقاف الحساب عند مخالفة هذه الشروط بعد إشعار، إلا في حالات الخطر العاجل على الخدمة أو على الآخرين.'] },
        { h: '10. التواصل', p: [`للاستفسارات: ${e}. يحكم هذه الشروط قانون [الدولة]، وتختص محاكم [المدينة] بأي نزاع.`] },
      ]}
      en={[
        { h: '1. Acceptance', p: [`By using Madar, provided by ${COMPANY.nameEn}, you agree to these terms on your own behalf and on behalf of the company you represent.`] },
        { h: '2. Accounts', p: ['You are responsible for keeping sign-in details confidential and for all activity under your company’s accounts. The company administrator manages users and their permissions.'] },
        { h: '3. Subscription and payment', p: ['The service starts with a trial period and then continues under the selected plan. When a trial ends or payment is overdue, access may be locked until renewal; data is retained as described in the Privacy Policy. Listed prices exclude taxes unless stated otherwise.'] },
        { h: '4. Acceptable use', p: [[
          'Do not use the service to send spam or to message people who have not agreed to be contacted.',
          'Comply with the policies of WhatsApp and any platform you connect.',
          'Do not attempt to access other companies’ data or disrupt the service.',
          'Do not upload unlawful data or data you have no right to process.',
        ]] },
        { h: '5. Your data', p: ['Your data remains your company’s property. You grant us the right to process it only as needed to provide the service. You may request an export or deletion of your data at any time.'] },
        { h: '6. AI features', p: ['AI assistant outputs are suggestions that may contain mistakes; you are responsible for reviewing them before relying on them or sending them to customers. Figures in manager reports are computed directly from the database.'] },
        { h: '7. Availability', p: ['We make reasonable efforts to keep the service available but do not guarantee uninterrupted operation, especially for features that depend on third parties such as WhatsApp or the AI provider.'] },
        { h: '8. Limitation of liability', p: ['To the extent permitted by law, our total liability will not exceed the amounts paid by your company in the three months before the claim, and we are not liable for indirect losses.'] },
        { h: '9. Termination', p: ['You may cancel at any time. We may suspend an account that breaches these terms after notice, except in cases of urgent risk to the service or others.'] },
        { h: '10. Contact', p: [`Questions: ${e}. These terms are governed by the laws of [Country], and the courts of [City] have jurisdiction over any dispute.`] },
      ]}
    />
  )
}
