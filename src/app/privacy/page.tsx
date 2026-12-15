import LegalPage, { COMPANY } from '../legal/LegalPage'

export const metadata = { title: 'سياسة الخصوصية | Privacy Policy' }

export default function PrivacyPage() {
  const e = COMPANY.email
  return (
    <LegalPage
      title="سياسة الخصوصية"
      titleEn="Privacy Policy"
      ar={[
        { h: '1. من نحن', p: [`«مدار» نظام لإدارة علاقات العملاء (CRM) تقدّمه ${COMPANY.name} للشركات كخدمة اشتراك. توضح هذه السياسة البيانات التي نجمعها وكيف نستخدمها ونحميها. للتواصل: ${e}.`] },
        { h: '2. دورنا تجاه بياناتك', p: ['بالنسبة لبيانات عملائك التي تُدخلها شركتك في مدار (العملاء المحتملون والملاحظات والمكالمات والرسائل)، تكون شركتك هي المسؤولة عن البيانات ونكون نحن معالِجاً لها نيابة عنها ووفق تعليماتها. أما بيانات حساب المستخدم والفوترة فنكون نحن المسؤولين عنها.'] },
        { h: '3. البيانات التي نجمعها', p: [[
          'بيانات الحساب: الاسم والبريد الإلكتروني والدور داخل الشركة.',
          'بيانات الشركة والاشتراك: اسم الشركة والباقة وحالة الدفع (لا نخزّن أرقام البطاقات).',
          'بيانات العملاء التي تُدخلها شركتك: الأسماء وأرقام الهواتف والحالات والملاحظات وسجل المكالمات والمهام.',
          'رسائل واتساب: عند ربط رقم واتساب الخاص بشركتك، نخزّن الرسائل المتبادلة مع عملائكم لعرضها داخل النظام.',
          'بيانات تقنية: سجلات الدخول والأمان وعنوان IP ونوع المتصفح، لأغراض الأمان واستكشاف الأخطاء.',
        ]] },
        { h: '4. كيف نستخدم البيانات', p: [[
          'تشغيل الخدمة وعرض بياناتك للمستخدمين المصرّح لهم داخل شركتك فقط.',
          'إرسال الإشعارات والتقارير اليومية لمديري الشركة.',
          'الفوترة والدعم الفني والتواصل بخصوص الحساب.',
          'حماية الخدمة من إساءة الاستخدام والاختراق.',
        ], 'لا نبيع بياناتك ولا نستخدم بيانات عملائك لأغراض إعلانية.'] },
        { h: '5. ميزات الذكاء الاصطناعي', p: ['عند استخدام ميزات المساعد الذكي (تحليل العميل واقتراح الرسائل ومساعد المدير والتقرير اليومي)، نرسل إلى مزوّد النموذج (Google Gemini عبر واجهة برمجية مدفوعة) الحد الأدنى من البيانات اللازمة للطلب فقط، ولا نرسل أرقام الهواتف أو عناوين البريد. وفق شروط المزوّد للخدمة المدفوعة لا تُستخدم هذه البيانات لتدريب نماذجه. الاقتراحات لا تُرسل لعملائك تلقائياً أبداً؛ يراجعها المستخدم أولاً.'] },
        { h: '6. مزوّدو الخدمة', p: [[
          'Supabase: قاعدة البيانات والمصادقة (خوادم في الاتحاد الأوروبي).',
          'Vercel: استضافة التطبيق.',
          'Google (Gemini API): ميزات الذكاء الاصطناعي.',
          'Meta (WhatsApp): عند ربط واتساب من قِبل شركتك.',
        ], 'يلتزم كل مزوّد بمعالجة البيانات لتقديم خدمته لنا فقط.'] },
        { h: '7. العزل والأمان', p: ['بيانات كل شركة معزولة عن غيرها على مستوى قاعدة البيانات، ولا يرى كل مستخدم إلا ما تسمح به صلاحياته. نستخدم اتصالاً مشفّراً (HTTPS) وتشفير البيانات المخزّنة لدى مزوّد قاعدة البيانات، ونحتفظ بسجل تدقيق للتغييرات الحساسة.'] },
        { h: '8. مدة الاحتفاظ', p: ['نحتفظ بالبيانات طوال مدة الاشتراك. عند إلغاء الاشتراك أو طلب الحذف نحذف بيانات الشركة خلال 30 يوماً، باستثناء ما يلزمنا القانون بالاحتفاظ به (مثل سجلات الفوترة). قد تبقى نسخ احتياطية مشفّرة لمدة إضافية محدودة قبل أن تُستبدل تلقائياً.'] },
        { h: '9. حقوقك', p: [`يمكنك طلب الاطلاع على بياناتك أو تصحيحها أو تصديرها أو حذفها. إذا كنت عميلاً لإحدى الشركات التي تستخدم مدار، فتواصل معها أولاً لأنها المسؤولة عن بياناتك، أو راسلنا على ${e} وسنحوّل طلبك إليها. تفاصيل الحذف في صفحة «حذف البيانات».`] },
        { h: '10. التعديلات', p: ['قد نحدّث هذه السياسة، وسنُعلم مديري الحسابات بأي تغيير جوهري قبل سريانه.'] },
      ]}
      en={[
        { h: '1. Who we are', p: [`Madar is a customer relationship management (CRM) service provided by ${COMPANY.nameEn} to businesses on a subscription basis. This policy explains what data we collect, how we use it and how we protect it. Contact: ${e}.`] },
        { h: '2. Our role', p: ['For customer data your company enters into Madar (leads, notes, calls, messages), your company is the data controller and we act as a processor on its behalf and on its instructions. For user account and billing data, we are the controller.'] },
        { h: '3. Data we collect', p: [[
          'Account data: name, email address and role.',
          'Company and subscription data: company name, plan and payment status (we do not store card numbers).',
          'Customer data entered by your company: names, phone numbers, statuses, notes, call logs and tasks.',
          'WhatsApp messages: when your company connects its WhatsApp number, we store messages exchanged with your customers to display them in the app.',
          'Technical data: sign-in and security logs, IP address and browser type, for security and troubleshooting.',
        ]] },
        { h: '4. How we use data', p: [[
          'To operate the service and show data only to authorised users in your company.',
          'To send notifications and daily reports to company managers.',
          'For billing, support and account communications.',
          'To protect the service against abuse and attacks.',
        ], 'We do not sell your data and we do not use your customer data for advertising.'] },
        { h: '5. AI features', p: ['When you use the AI assistant features (lead analysis, reply suggestions, manager assistant and daily report), we send the model provider (Google Gemini, paid API) only the minimum data needed for the request; phone numbers and email addresses are not sent. Under the provider’s paid-service terms this data is not used to train its models. Suggestions are never sent to your customers automatically; a user reviews them first.'] },
        { h: '6. Service providers', p: [[
          'Supabase: database and authentication (EU servers).',
          'Vercel: application hosting.',
          'Google (Gemini API): AI features.',
          'Meta (WhatsApp): when your company connects WhatsApp.',
        ], 'Each provider processes data only to provide its service to us.'] },
        { h: '7. Isolation and security', p: ['Each company’s data is isolated at the database level, and each user sees only what their permissions allow. We use encrypted connections (HTTPS) and encryption at rest provided by our database host, and we keep an audit trail of sensitive changes.'] },
        { h: '8. Retention', p: ['We keep data for the duration of the subscription. When a subscription ends or deletion is requested, we delete the company’s data within 30 days, except where the law requires us to keep it (such as billing records). Encrypted backups may persist for a limited additional period before being overwritten automatically.'] },
        { h: '9. Your rights', p: [`You may request access to, correction, export or deletion of your data. If you are a customer of a company that uses Madar, contact that company first as it controls your data, or email us at ${e} and we will forward your request. See the Data Deletion page for details.`] },
        { h: '10. Changes', p: ['We may update this policy and will notify account administrators of material changes before they take effect.'] },
      ]}
    />
  )
}
