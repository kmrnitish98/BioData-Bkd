const { SITE_ORIGIN, analyzeContentMetrics, sanitizeBlogHtml } = require('../utils/blogHelpers');

/**
 * Nine original, culturally respectful starter articles for AGUAA Blog.
 * Use `backend/scripts/seed_blogs.js` in isolated/local environments only.
 */
const RAW_STARTER_BLOGS = [
  // ── CATEGORY 1: BIODATA GUIDES ──────────────────────────────────────────────
  {
    title: 'Marriage Biodata Format for Boys: A Practical Guide with Examples',
    slug: 'marriage-biodata-format-for-boys',
    category: 'biodata-guides',
    language: 'en',
    isFeatured: true,
    coverImage: '/blog/cover-boys-biodata.webp',
    imageAlt: 'Indian groom in ivory silk sherwani seated near traditional woodwork with clean biodata stationery',
    author: { name: 'AGUAA Editorial Team', role: 'Matrimonial & Family Guides' },
    tags: ['marriage biodata', 'boys biodata format', 'groom biodata', 'shaadi biodata'],
    excerpt:
      'Learn how to structure a clear, trustworthy marriage biodata for boys with personal details, career summary, family background, and ready-to-adapt sample formats.',
    metaTitle: 'Marriage Biodata Format for Boys with Examples | AGUAA',
    metaDescription:
      'Step-by-step marriage biodata format for boys in India. Includes essential sections, career framing tips, fictional sample biodata, and PDF checklist.',
    faqItems: [
      {
        question: 'How long should a boy’s marriage biodata be?',
        answer:
          'One to two well-spaced A4 pages work best. Families reading on WhatsApp prefer clear headings, concise bullet-like rows, and readable font sizes rather than crowded three-page essays.',
      },
      {
        question: 'Should salary or annual income be written exactly?',
        answer:
          'You may mention a broad range or package (for example, 8–10 LPA) or note "Can be shared during family discussions" if your family prefers privacy on initial circulation.',
      },
      {
        question: 'Which photo style is best for a groom biodata?',
        answer:
          'Choose a recent, clear portrait in natural lighting where the face is clearly visible — either smart formal wear or neat traditional attire such as a kurta or bandhgala.',
      },
    ],
    content: `
      <p>When an Indian family begins looking for a match, the marriage biodata is often the very first introduction. Unlike a corporate resume meant to showcase technical achievements, a thoughtful marriage biodata helps another family understand who you are as a person, the values you grew up with, and the kind of life partnership you hope to build.</p>

      <h2>Why Clarity Matters More Than Fancy Design</h2>
      <p>Whether your biodata is shared in a WhatsApp family group or printed out at a relative's home, elders and prospective partners look for three things right away: accurate basic facts, honest educational and work context, and respectful family details. Clean structure builds trust before the first phone call even happens.</p>

      <h2>Essential Sections in a Boy's Marriage Biodata</h2>
      <h3>1. Personal Information</h3>
      <ul>
        <li><strong>Full Name:</strong> Avoid nicknames; write your full legal name.</li>
        <li><strong>Date of Birth &amp; Age:</strong> Mentioning both date of birth and calculated age avoids confusion.</li>
        <li><strong>Birth Time &amp; Birth Place:</strong> Include these if your family matches kundali or horoscope charts.</li>
        <li><strong>Height, Complexion &amp; Diet:</strong> Keep descriptions simple and factual (for instance, Vegetarian / Eggetarian).</li>
        <li><strong>Religion, Caste &amp; Gotra:</strong> List clearly as appropriate to your community customs.</li>
        <li><strong>Current City &amp; Native Place:</strong> Distinguish where you currently work from your family's ancestral town or village.</li>
      </ul>

      <h3>2. Education &amp; Professional Summary</h3>
      <p>State your highest degree, institution name (if helpful), current role, and employer type (private company, government department, or family business). Avoid internal corporate acronyms that relatives outside your field may not recognize — for example, write "Senior Software Engineer at an IT firm in Pune" rather than "SDE-III (Platform Core)".</p>

      <h3>3. Family Background</h3>
      <p>Indian families deeply value understanding the household environment. List your father's and mother's names along with their occupations or retirement status, number of brothers and sisters (specifying how many are married), and optionally your maternal uncle's family (<em>Nanihal</em>) in regions like Bihar and Uttar Pradesh where both sides are traditionally noted.</p>

      <blockquote>Tip: Mentioning your sibling count clearly — for example, "One elder sister (Married) and one younger brother (Pursuing B.Tech)" — saves repetitive questions on initial calls.</blockquote>

      <h3>4. About Yourself &amp; Partner Expectations</h3>
      <p>Two to four calm sentences make your biodata memorable. Share your nature, core hobbies, and what you appreciate in a life partner without turning expectations into a rigid demand list.</p>

      <h2>Fictional Sample Marriage Biodata (Boy)</h2>
      <table>
        <thead>
          <tr><th>Field</th><th>Example Entry (Fictional)</th></tr>
        </thead>
        <tbody>
          <tr><td>Full Name</td><td>Rohan Kumar Tiwari</td></tr>
          <tr><td>Date of Birth</td><td>14 August 1997 (29 Years)</td></tr>
          <tr><td>Height &amp; Diet</td><td>5'9" · Vegetarian</td></tr>
          <tr><td>Education</td><td>B.Tech (Mechanical Engineering), NIT Patna</td></tr>
          <tr><td>Profession</td><td>Assistant Manager, Public Sector Undertaking, Ranchi</td></tr>
          <tr><td>Father</td><td>Shri Mahendra Tiwari (Retired Bank Officer)</td></tr>
          <tr><td>Mother</td><td>Smt. Sunita Tiwari (Homemaker)</td></tr>
          <tr><td>Siblings</td><td>1 Elder Sister (Married)</td></tr>
          <tr><td>Native Place</td><td>Arrah, Bihar</td></tr>
        </tbody>
      </table>

      <h2>Helpful Next Steps</h2>
      <p>You can explore structured layout examples in our <a href="/biodata-format-for-marriage">Marriage Biodata Format Guide</a> or choose a classic border in <a href="/templates">AGUAA Templates</a>. When your text is ready, download a crisp <a href="/biodata-pdf-download">print-ready A4 PDF</a> in minutes.</p>
    `,
  },
  {
    title: 'Marriage Biodata Format for Girls: Simple and Elegant Examples',
    slug: 'marriage-biodata-format-for-girls',
    category: 'biodata-guides',
    language: 'en',
    isFeatured: false,
    coverImage: '/blog/cover-girls-biodata.webp',
    imageAlt: 'Indian bride in maroon and gold attire holding floral embossed cream stationery card',
    author: { name: 'AGUAA Editorial Team', role: 'Matrimonial & Family Guides' },
    tags: ['girls biodata format', 'bride biodata', 'marriage biodata', 'family biodata'],
    excerpt:
      'A balanced guide to creating a respectful, modern marriage biodata for girls — highlighting education, career or interests, family heritage, and privacy tips.',
    metaTitle: 'Marriage Biodata Format for Girls: Guide & Sample | AGUAA',
    metaDescription:
      'Create an elegant marriage biodata for girls with practical tips on balancing career, personality, family background, privacy, and A4 PDF sharing.',
    faqItems: [
      {
        question: 'Should a girl who is currently a homemaker or preparing for exams still include an About Me note?',
        answer:
          'Yes. Briefly noting competitive exam preparation, creative pursuits, volunteer work, or family interests gives prospective families an authentic sense of her daily life and aspirations.',
      },
      {
        question: 'Whose phone number should be listed on a girl’s biodata?',
        answer:
          'Most Indian families prefer listing a parent or elder sibling as the primary contact on the biodata PDF while keeping personal contact numbers private until mutual interest is confirmed.',
      },
    ],
    content: `
      <p>A well-crafted marriage biodata for a bride respects tradition while presenting her individuality with dignity. Whether she is a working professional, an entrepreneur, pursuing higher studies, or rooted closely in home and family life, a clean layout lets prospective families see both her personality and her family background clearly.</p>

      <h2>What Makes a Girl's Biodata Stand Out Warmly</h2>
      <p>Instead of overly decorative adjectives or generic copied lines, families appreciate genuine warmth, legible typography, and accurate details. An ivory, maroon, or subtle floral border looks graceful both on mobile screens and printed paper.</p>

      <h2>Recommended Structure</h2>
      <h3>Personal &amp; Cultural Details</h3>
      <ul>
        <li><strong>Name &amp; Date of Birth:</strong> Full name and exact DOB with age.</li>
        <li><strong>Height, Dietary Preference &amp; Languages Known:</strong> Simple, honest entries prevent misunderstandings later.</li>
        <li><strong>Community / Gotra / Horoscope Details:</strong> Include birth time and place only if your family practices kundali matching.</li>
      </ul>

      <h3>Education, Career &amp; Personal Interests</h3>
      <p>Highlight degrees, university or college names, and current occupation or academic goals. If she enjoys classical music, cooking, teaching, painting, or travel, include three or four specific hobbies — specific interests spark natural conversation during first meetings.</p>

      <h3>Privacy Best Practice Before Sharing</h3>
      <p>Because biodatas often circulate across WhatsApp groups, avoid putting full residential street addresses, Aadhaar details, or personal social media handles directly inside the document. Mention the city or locality name and a trusted parent's phone number. On <a href="/create">AGUAA Biodata Maker</a>, every new profile stays private by default unless you choose to make it public.</p>

      <h2>Fictional Sample Biodata (Girl)</h2>
      <table>
        <thead>
          <tr><th>Section</th><th>Sample Entry (Fictional)</th></tr>
        </thead>
        <tbody>
          <tr><td>Name</td><td>Aditi Sharma</td></tr>
          <tr><td>Date of Birth</td><td>06 November 1998 (27 Years)</td></tr>
          <tr><td>Height</td><td>5'4"</td></tr>
          <tr><td>Education</td><td>M.Sc. (Mathematics), Banaras Hindu University</td></tr>
          <tr><td>Profession</td><td>Lecturer at a Senior Secondary School, Lucknow</td></tr>
          <tr><td>Hobbies</td><td>Classical vocal music, reading Hindi literature, gardening</td></tr>
          <tr><td>Father</td><td>Shri Rameshwar Sharma (Advocate, High Court)</td></tr>
          <tr><td>Mother</td><td>Smt. Kavita Sharma (Government School Teacher)</td></tr>
          <tr><td>Contact Person</td><td>Shri Rameshwar Sharma (Father) · City: Lucknow</td></tr>
        </tbody>
      </table>

      <p>Ready to format yours neatly? Try <a href="/templates">floral or classic wedding designs</a> or read our <a href="/blog/about-myself-for-marriage-biodata-hindi">Hindi About Me writing guide</a>.</p>
    `,
  },
  {
    title: 'शादी के बायोडाटा में अपने बारे में क्या लिखें? उदाहरण सहित',
    slug: 'about-myself-for-marriage-biodata-hindi',
    category: 'biodata-guides',
    language: 'hi',
    isFeatured: false,
    coverImage: '/blog/cover-hindi-aboutme.webp',
    imageAlt: 'मुस्कुराती भारतीय युवती लकड़ी की मेज़ पर हाथ से हिंदी में शादी के बायोडाटा के नोट्स लिखती हुई',
    author: { name: 'AGUAA संपादकीय टीम', role: 'हिंदी वैवाहिक मार्गदर्शन' },
    tags: ['हिंदी बायोडाटा', 'about myself in hindi', 'शादी बायोडाटा', 'परिचय'],
    excerpt:
      'शादी के बायोडाटा में "मेरे बारे में" (About Me) अनुभाग को सरल, सच्चे और प्रभावशाली हिंदी शब्दों में कैसे लिखें — लड़के और लड़की दोनों के लिए व्यावहारिक उदाहरण।',
    metaTitle: 'शादी के बायोडाटा में अपने बारे में क्या लिखें? | AGUAA',
    metaDescription:
      'विवाह बायोडाटा के लिए हिंदी में About Me लिखने का सही तरीका। लड़के, लड़की और नौकरीपेशा व पारिवारिक पृष्ठभूमि के लिए सरल उदाहरण देखें।',
    faqItems: [
      {
        question: 'क्या हिंदी बायोडाटा में अंग्रेज़ी डिग्री या कंपनी का नाम लिख सकते हैं?',
        answer:
          'हाँ, B.Tech, MBA या कंपनी का नाम अंग्रेज़ी या देवनागरी दोनों में लिखा जा सकता है ताकि हर उम्र के परिजन आसानी से समझ सकें।',
      },
      {
        question: 'अपने बारे में परिचय कितने शब्दों का होना चाहिए?',
        answer:
          '3 से 5 स्पष्ट वाक्य (लगभग 40–70 शब्द) पर्याप्त होते हैं। बहुत लंबा अनुच्छेद मोबाइल स्क्रीन पर पढ़ने में भारी लगता है।',
      },
    ],
    content: `
      <p>विवाह के बायोडाटा में अक्सर परिवार पूरा विवरण तो आसानी से भर लेते हैं, लेकिन जब <strong>"मेरे बारे में" (About Myself)</strong> लिखने की बारी आती है तो लोग रुक जाते हैं। यह छोटा-सा हिस्सा सामने वाले परिवार को यह समझने में मदद करता है कि आपका स्वभाव कैसा है, आप जीवन में किन बातों को महत्व देते हैं और खाली समय में क्या पसंद करते हैं।</p>

      <h2>लिखते समय इन 4 बातों का ध्यान रखें</h2>
      <ol>
        <li><strong>सहज और सच्ची भाषा:</strong> भारी-भरकम किताबी शब्दों के बजाय बोलचाल की सम्मानजनक हिंदी चुनें।</li>
        <li><strong>स्वभाव और मूल्य:</strong> परिवार के प्रति लगाव, शांतिप्रिय या मिलनसार स्वभाव का संक्षिप्त उल्लेख करें।</li>
        <li><strong>काम और रुचियाँ:</strong> वर्तमान कार्य या पढ़ाई के साथ 2–3 वास्तविक शौक लिखें।</li>
        <li><strong>अतिशयोक्ति से बचें:</strong> खुद की बहुत बढ़ा-चढ़ाकर तारीफ़ करने के बजाय विनम्रता रखें।</li>
      </ol>

      <h2>लड़कों के लिए उदाहरण (काव्य/नौकरीपेशा/व्यवसाय)</h2>
      <blockquote>"मैं एक शांत, जिम्मेदार और परिवार-प्रेमी स्वभाव का व्यक्ति हूँ। वर्तमान में पटना में एक निजी बैंक में कार्यरत हूँ और अपने कार्य व पारिवारिक जीवन के बीच संतुलन बनाए रखने में विश्वास रखता हूँ। खाली समय में किताबें पढ़ना, यात्रा करना और माता-पिता के साथ समय बिताना मुझे पसंद है।"</blockquote>

      <h2>लड़कियों के लिए उदाहरण</h2>
      <blockquote>"मैं मिलनसार, सकारात्मक सोच वाली और पारिवारिक संस्कारों का सम्मान करने वाली युवती हूँ। मैंने शिक्षा क्षेत्र में स्नातकोत्तर की पढ़ाई पूरी की है और वर्तमान में अध्यापन से जुड़ी हूँ। मुझे संगीत सुनना, घर सजाना और नई जगहों की संस्कृति जानना पसंद है।"</blockquote>

      <h2>सरकारी या प्रतियोगी परीक्षा की तैयारी करने वालों के लिए</h2>
      <blockquote>"मैं एक मेहनती और अनुशासित व्यक्ति हूँ जो वर्तमान में राज्य सिविल सेवा परीक्षा की तैयारी कर रहा/रही हूँ। संयुक्त परिवार के संस्कारों में पले-बढ़े होने के कारण मैं आपसी सम्मान और सादगी को विशेष महत्व देता/देती हूँ।"</blockquote>

      <p>यदि आप पूरा फॉर्म हिंदी में तैयार करना चाहते हैं, तो हमारे <a href="/hindi-biodata-maker">Hindi Biodata Maker</a> पर जाएँ या <a href="/templates">पारंपरिक विवाह टेम्पलेट्स</a> देखें। तैयार बायोडाटा को आप एक क्लिक में <a href="/biodata-pdf-download">A4 PDF</a> में डाउनलोड कर सकते हैं।</p>
    `,
  },

  // ── CATEGORY 2: MATRIMONIAL ────────────────────────────────────────────────
  {
    title: 'Arranged Marriage में पहली मुलाकात में क्या पूछें?',
    slug: 'arranged-marriage-first-meeting-questions',
    category: 'matrimonial',
    language: 'hi',
    isFeatured: false,
    coverImage: '/blog/cover-first-meeting.webp',
    imageAlt: 'पारंपरिक भारतीय आँगन में चाय के साथ सहज बातचीत करते भावी वर और वधू',
    author: { name: 'AGUAA संपादकीय टीम', role: 'वैवाहिक संवाद मार्गदर्शिका' },
    tags: ['arranged marriage', 'पहली मुलाकात', 'वैवाहिक सवाल', 'rishta'],
    excerpt:
      'पहली मुलाकात में असहज हुए बिना जीवनशैली, करियर, परिवार और भविष्य की सोच समझने के लिए 12 सम्मानजनक और सार्थक प्रश्न।',
    metaTitle: 'Arranged Marriage में पहली मुलाकात में क्या पूछें? | AGUAA',
    metaDescription:
      'अरेंज मैरिज की पहली मुलाकात में लड़का और लड़की आपस में कौन-से सही और सभ्य सवाल पूछ सकते हैं? पूरी सूची हिंदी में पढ़ें।',
    faqItems: [
      {
        question: 'क्या पहली ही मुलाकात में सैलरी या पैसों की बात सीधे पूछनी चाहिए?',
        answer:
          'व्यक्तिगत बचत या सटीक वेतन जैसे संवेदनशील प्रश्न पहली मुलाकात के बजाय परिवारों के अगले चरण की बातचीत के लिए छोड़ना बेहतर रहता है; पहली मुलाकात में जीवनशैली और करियर की दिशा समझना अधिक सहज होता है।',
      },
      {
        question: 'पहली मुलाकात कितनी देर की होनी चाहिए?',
        answer:
          'आमतौर पर 30 से 45 मिनट की शांत बातचीत शुरुआती सहजता और सोच को समझने के लिए पर्याप्त होती है।',
      },
    ],
    content: `
      <p>अरेंज मैरिज में जब दोनों परिवार बायोडाटा देखकर सहमत होते हैं, तो अगला सबसे महत्वपूर्ण कदम लड़के और लड़की की पहली बातचीत होती है। कई बार संकोच या झिझक के कारण बातचीत केवल मौसम या पढ़ाई तक सिमट जाती है और जरूरी विषय छूट जाते हैं।</p>

      <h2>बातचीत की सहज शुरुआत कैसे करें</h2>
      <p>बातचीत को किसी इंटरव्यू की तरह न रखें। हल्की मुस्कान, हालचाल और दोनों के शहरों या रुचियों के सामान्य जिक्र से माहौल सहज बनता है।</p>

      <h2>जीवन और दैनिक दिनचर्या से जुड़े प्रश्न</h2>
      <ul>
        <li>आपका सामान्य सप्ताह या छुट्टी का दिन कैसे बीतता है?</li>
        <li>आप काम और घर-परिवार के समय के बीच संतुलन कैसे देखते हैं?</li>
        <li>शादी के बाद रहने के शहर या करियर को लेकर आपकी क्या योजना है?</li>
      </ul>

      <h2>विचार, मूल्य और आपसी अपेक्षाएँ</h2>
      <ul>
        <li>रिश्ते में आपके लिए सबसे जरूरी गुण क्या हैं — जैसे संवाद, धैर्य या स्वतंत्रता?</li>
        <li>शादी के बाद दोनों के करियर या आगे की पढ़ाई को लेकर आप क्या सोचते हैं?</li>
        <li>परिवार में किसी मतभेद की स्थिति में आप बातचीत से हल निकालना कैसे पसंद करते हैं?</li>
        <li>खान-पान, त्योहारों या व्यक्तिगत आदतों में कोई विशेष पसंद या नियम?</li>
      </ul>

      <blockquote>ध्यान रखें: सवाल पूछने जितना ही जरूरी सामने वाले की बात को बिना जल्दबाजी के ध्यान से सुनना है।</blockquote>

      <h2>परिवार और भविष्य की भूमिका</h2>
      <p>यदि संयुक्त या एकल परिवार से जुड़ा कोई स्पष्ट विचार है, तो उसे विनम्र शब्दों में पहली या दूसरी बातचीत में साझा करना आगे के जीवन में गलतफहमियाँ रोकता है।</p>

      <p>पहली मुलाकात से पहले स्पष्ट जानकारी साझा करने के लिए <a href="/create">अपना सुव्यवस्थित बायोडाटा बनाएँ</a> या <a href="/bihar-up-shaadi-biodata">बिहार-यूपी पारिवारिक बायोडाटा गाइड</a> पढ़ें।</p>
    `,
  },
  {
    title: 'How to Write Partner Expectations in Marriage Biodata',
    slug: 'partner-expectations-for-marriage-biodata',
    category: 'matrimonial',
    language: 'en',
    isFeatured: false,
    coverImage: '/blog/cover-partner-expectations.webp',
    imageAlt: 'Indian family seated comfortably in a sunlit living room discussing wedding albums over tea',
    author: { name: 'AGUAA Editorial Team', role: 'Matrimonial & Family Guides' },
    tags: ['partner expectations', 'biodata tips', 'marriage preferences', 'indian matrimonial'],
    excerpt:
      'How to express genuine preferences for a life partner in your marriage biodata — staying warm, clear, and respectful without sounding rigid.',
    metaTitle: 'How to Write Partner Expectations in Biodata | AGUAA',
    metaDescription:
      'Practical advice and ready examples for writing respectful, clear partner expectations in an Indian marriage biodata for boys and girls.',
    faqItems: [
      {
        question: 'Is it mandatory to fill the Partner Expectations section?',
        answer:
          'No, it is optional. However, two thoughtful sentences help filter compatible matches early and save time for both families.',
      },
      {
        question: 'Should we mention age gap or location preferences here?',
        answer:
          'Yes, mentioning comfortable age range or openness to relocating — or preference for staying near parents — sets clear, respectful expectations early.',
      },
    ],
    content: `
      <p>The Partner Expectations section is one of the most closely read parts of any marriage biodata, yet it is also where people struggle most to strike the right tone. Sounding too vague gives no guidance, while writing a strict checklist can put off warm, compatible families.</p>

      <h2>The Golden Rule: Focus on Values First, Logistics Gently</h2>
      <p>Think about what truly matters over decades of shared life: mutual respect, emotional maturity, family warmth, financial responsibility, and compatible lifestyle habits. When specifying practical details like city preference or working/homemaker preference, phrase them openly and politely.</p>

      <h2>Examples You Can Adapt</h2>
      <h3>Balanced &amp; Family-Oriented</h3>
      <p><em>"Looking for an educated, kind-hearted partner who values family bonds, open communication, and mutual respect. Someone cheerful, balanced in tradition and modern outlook, and supportive of shared life goals."</em></p>

      <h3>Career &amp; Location Conscious</h3>
      <p><em>"Seeking a well-qualified partner working in Delhi NCR or open to relocating after marriage. We appreciate simplicity, honesty, and respect for elders on both sides of the family."</em></p>

      <h3>Simple &amp; Open</h3>
      <p><em>"We welcome proposals from cultured, grounded families where kindness, education, and mutual understanding form the foundation of marriage."</em></p>

      <h2>Phrases Better Avoided</h2>
      <ul>
        <li>Avoid rigid physical demands or harsh negative phrasing ("Strictly no...").</li>
        <li>Avoid copying generic lines that contradict your own profile details.</li>
      </ul>

      <p>When creating your biodata on <a href="/create">AGUAA</a>, you can also enter age range, education, and preferred city chips neatly without writing long paragraphs. Pair this with our <a href="/blog/marriage-biodata-format-for-boys">groom guide</a> or <a href="/blog/marriage-biodata-format-for-girls">bride guide</a>.</p>
    `,
  },
  {
    title: 'Online Matrimonial Safety Tips for Indian Families',
    slug: 'online-matrimonial-safety-tips',
    category: 'matrimonial',
    language: 'en',
    isFeatured: false,
    coverImage: '/blog/cover-online-safety.webp',
    imageAlt: 'Indian father and daughter calmly reviewing online information together at home',
    author: { name: 'AGUAA Editorial Team', role: 'Trust & Family Safety' },
    tags: ['matrimonial safety', 'online safety', 'family verification', 'privacy'],
    excerpt:
      'Practical steps Indian parents and young adults should follow when sharing biodatas online, verifying background details, and spotting financial or identity red flags.',
    metaTitle: 'Online Matrimonial Safety Tips for Families | AGUAA',
    metaDescription:
      'Protect your family privacy and avoid matrimonial fraud with practical verification tips, safe document sharing, and red-flag awareness.',
    faqItems: [
      {
        question: 'What personal documents should never be attached to an initial biodata?',
        answer:
          'Never share PAN, Aadhaar, passport scans, bank statements, or exact residential flat numbers during early introductions.',
      },
      {
        question: 'How does AGUAA protect newly created biodatas?',
        answer:
          'Every newly created biodata on AGUAA is private by default. Even when published, full contact details remain hidden unless you approve an access request.',
      },
    ],
    content: `
      <p>Digital introductions have made finding compatible matches across cities and states much easier for Indian families. At the same time, sharing family information online calls for calm, thoughtful precautions so your family's privacy and safety always come first.</p>

      <h2>1. Guard Private Documents Early On</h2>
      <p>A marriage biodata only needs your city/district, educational qualification, profession, and a parent or guardian phone number. Hold back exact home addresses, personal ID numbers, workplace ID cards, and private family photographs until both families have met and verified mutual trust.</p>

      <h2>2. Watch Out for Financial Red Flags</h2>
      <ul>
        <li>Never send money, gifts, courier clearance fees, or urgent "emergency loans" to someone you have only met online or over phone calls.</li>
        <li>Be cautious if someone repeatedly avoids video calls, avoids introducing parents, or rushes engagement timelines aggressively.</li>
      </ul>

      <h2>3. Independently Verify Education &amp; Workplace Details</h2>
      <p>Genuine families welcome polite background checks. Confirm official company websites, public academic directories, or mutual community acquaintances before taking next steps, and always hold early in-person family meetings in comfortable, familiar, or public settings.</p>

      <h2>4. Use Privacy-First Tools</h2>
      <p>If you publish a profile on <a href="/explore">AGUAA Explore</a>, keep sensitive contact lines protected through request approval, or simply share a <a href="/biodata-pdf-download">private downloaded PDF</a> directly with trusted contacts.</p>
    `,
  },

  // ── CATEGORY 3: WEDDING PLANNING ───────────────────────────────────────────
  {
    title: 'Indian Wedding Planning Checklist for Families',
    slug: 'indian-wedding-planning-checklist',
    category: 'wedding-planning',
    language: 'en',
    isFeatured: false,
    coverImage: '/blog/cover-wedding-checklist.webp',
    imageAlt: 'Overhead flatlay of Indian wedding planning notebook, burgundy silk fabric, gold bangles, and marigolds',
    author: { name: 'AGUAA Editorial Team', role: 'Wedding Planning Guides' },
    tags: ['wedding planning checklist', 'indian wedding', 'shaadi preparation', 'family guide'],
    excerpt:
      'A calm, month-by-month Indian wedding preparation checklist covering venue booking, guest lists, rituals, outfits, catering, and final week coordination.',
    metaTitle: 'Indian Wedding Planning Checklist for Families | AGUAA',
    metaDescription:
      'Organize every stage of an Indian wedding without last-minute stress: timeline from 6 months out to wedding week, guest list, venues, and rituals.',
    faqItems: [
      {
        question: 'When should families start booking a marriage hall or venue?',
        answer:
          'During peak wedding seasons (November–February and April–May), popular venues in Indian cities and towns often fill 4 to 6 months ahead, so shortlisting dates early helps avoid price spikes.',
      },
    ],
    content: `
      <p>Planning an Indian wedding brings together dozens of relatives, multiple ceremonies, and tight seasonal dates. Breaking preparation into calm monthly milestones helps parents and couples enjoy the celebrations rather than burning out in the final week.</p>

      <h2>6 Months to 4 Months Before the Wedding</h2>
      <ul>
        <li>Finalize auspicious dates (<em>Shubh Muhurat</em>) with elders from both sides.</li>
        <li>Agree on an overall family budget ceiling across venue, catering, jewelry, attire, and travel.</li>
        <li>Draft an approximate guest count separately for Engagement/Tilak, Sangeet/Mehendi, Baraat, and Reception.</li>
        <li>Reserve venues/banquet halls and confirm catering policies and power-backup plans.</li>
      </ul>

      <h2>3 Months to 2 Months Before</h2>
      <ul>
        <li>Book photography, videography, and mehendi artists after viewing real full-wedding galleries.</li>
        <li>Confirm priest / qazi / officiant schedules and list ceremonial items needed (<em>Puja Samagri</em> or Nikah requirements).</li>
        <li>Begin bridal and groom attire tailoring with adequate fitting buffer.</li>
        <li>Reserve guest accommodations and outstation train or car pickups.</li>
      </ul>

      <h2>1 Month to Wedding Week</h2>
      <ol>
        <li>Share printed or digital wedding cards and clear venue map links with guests.</li>
        <li>Assign two trusted family coordinators (one for logistics/catering, one for ceremony rituals) so parents are not interrupted during key moments.</li>
        <li>Confirm vendor payment milestones, ring/jewelry safekeeping, and emergency medicine kits.</li>
      </ol>

      <p>Still at the early stage of matching families? Start cleanly with <a href="/create">AGUAA Biodata Maker</a> or explore regional traditions in our <a href="/blog/traditional-bihar-wedding-rituals">Bihar Wedding Rituals guide</a>.</p>
    `,
  },
  {
    title: 'कम बजट में अच्छी शादी की तैयारी कैसे करें?',
    slug: 'budget-wedding-planning-hindi',
    category: 'wedding-planning',
    language: 'hi',
    isFeatured: false,
    coverImage: '/blog/cover-budget-wedding.webp',
    imageAlt: 'गेंदे के फूलों और मिट्टी के दीयों से सजा हुआ सुंदर व सादगीपूर्ण भारतीय घरेलू विवाह मंडप',
    author: { name: 'AGUAA संपादकीय टीम', role: 'शादी बजट व योजना' },
    tags: ['कम बजट शादी', 'budget wedding india', 'शादी की तैयारी', 'indian wedding'],
    excerpt:
      'दिखावे के कर्ज से बचकर सीमित बजट में भी एक गरिमामय, सुंदर और यादगार भारतीय शादी की योजना बनाने के व्यावहारिक तरीके।',
    metaTitle: 'कम बजट में अच्छी शादी की तैयारी कैसे करें? | AGUAA',
    metaDescription:
      'कम बजट में सम्मानजनक और सुंदर शादी कैसे करें? मेहमानों की सूची, सजावट, कैटरिंग और कपड़ों पर बचत के स्मार्ट पारिवारिक उपाय।',
    faqItems: [
      {
        question: 'शादी के बजट में सबसे अधिक खर्च कहाँ बच सकता है?',
        answer:
          'कैटरिंग और वेन्यू कुल खर्च का लगभग आधा हिस्सा लेते हैं। सीमित लेकिन करीबी मेहमानों की सूची और ऑफ-पीक तारीख चुनकर गुणवत्ता से समझौता किए बिना बड़ा खर्च बचाया जा सकता है।',
      },
    ],
    content: `
      <p>भारतीय विवाह की असली खूबसूरती दिल से दिए गए आशीर्वाद और परिवारों के मेलजोल में होती है, न कि अनावश्यक दिखावे या कर्ज के बोझ में। सही योजना के साथ मध्यम या सीमित बजट में भी बेहद गरिमामय और यादगार शादी आयोजित की जा सकती है।</p>

      <h2>1. प्राथमिकताएँ पहले तय करें</h2>
      <p>दोनों परिवार बैठकर यह तय करें कि किन 2–3 चीजों से समझौता नहीं करना है — जैसे स्वादिष्ट और स्वच्छ भोजन, आरामदायक बैठने की व्यवस्था या साफ-सुथरी फोटोग्राफी। बाकी सजावटी खर्चों को सरल रखा जा सकता है।</p>

      <h2>2. मेहमानों की व्यावहारिक सूची बनाएँ</h2>
      <p>प्रत्येक अतिरिक्त प्लेट का सीधा असर बजट पर पड़ता है। सभी रस्मों में सैकड़ों लोगों को बुलाने के बजाय मुख्य परिवार के साथ चुनिंदा स्नेही परिचितों को निमंत्रित करना अधिक आत्मीय और किफायती होता है।</p>

      <h2>3. स्थानीय फूलों और घर/सामुदायिक स्थलों का उपयोग</h2>
      <ul>
        <li>महंगे आयातित फूलों के बजाय ताज़े गेंदे, आम के पत्तों और मिट्टी के दीयों की सजावट पारंपरिक और फोटोजेनिक दिखती है।</li>
        <li>बड़े कमर्शियल होटल के बजाय साफ़ मैरिज लॉन, धर्मशाला या घर का आँगन चुनने से लागत काफी कम होती है।</li>
        <li>मेनू में 25 व्यंजनों के बजाय 6–8 बेहतरीन और ताज़े व्यंजन रखें — भोजन की बर्बादी भी घटेगी और स्वाद भी बढ़ेगा।</li>
      </ul>

      <h2>4. निमंत्रण और पारिवारिक परिचय डिजिटल करें</h2>
      <p>दूर रहने वाले रिश्तेदारों को डिजिटल कार्ड और जानकारी भेजकर समय व छपाई दोनों की बचत की जा सकती है। शुरुआत में रिश्ता तय करने के लिए आप भी <a href="/hindi-biodata-maker">मुफ़्त हिंदी बायोडाटा</a> बनाकर PDF साझा कर सकते हैं।</p>
    `,
  },
  {
    title: 'Traditional Bihar Wedding Rituals and Their Significance',
    slug: 'traditional-bihar-wedding-rituals',
    category: 'wedding-planning',
    language: 'en',
    isFeatured: false,
    coverImage: '/blog/cover-bihar-rituals.webp',
    imageAlt: 'Traditional Bihar wedding kalash with mango leaves, sindoor box, and Kohbar art under candlelight',
    author: { name: 'AGUAA Editorial Team', role: 'Cultural Heritage & Traditions' },
    tags: ['bihar wedding', 'kohbar', 'tilak', 'matkor', 'indian wedding rituals'],
    excerpt:
      'Explore the meaningful ceremonies of a traditional Bihar wedding — from Tilak and Matkor to Kohbar art and Chauthari — while honoring regional community variations.',
    metaTitle: 'Traditional Bihar Wedding Rituals & Significance | AGUAA',
    metaDescription:
      'Understand key Bihar shaadi rituals including Tilak, Haldi, Matkor, Sindoor Daan, Kohbar Ghhar, and Chauthari with cultural sensitivity.',
    faqItems: [
      {
        question: 'Do all families in Bihar follow the exact same wedding rituals?',
        answer:
          'No. Customs vary richly across Mithila, Bhojpur, Magadh, and Anga regions as well as across Hindu, Muslim, and diverse communities across Bihar, UP, and Jharkhand.',
      },
    ],
    content: `
      <p>Weddings in Bihar are deeply rooted in folk songs, earth-honoring blessings, and vibrant participation from extended families. While ceremonies differ across Mithila, Bhojpuri, Magahi, and other cultural regions as well as across communities, many families cherish recurring symbolic traditions that celebrate prosperity, kinship, and new beginnings.</p>

      <h2>Pre-Wedding Ceremonies</h2>
      <h3>Cheka / Engagement &amp; Tilak</h3>
      <p>After elders finalize the match, families formally announce the alliance through an exchange of blessings, sweets, and traditional gifts. Tilak welcomes the groom with prayers for auspicious harmony between the households.</p>

      <h3>Matkor (Mitti-Kor) &amp; Haldi</h3>
      <p>In Matkor, women of the family gather singing traditional folk songs to respectfully collect sacred soil for constructing the wedding <em>Mandap</em> — symbolizing gratitude to nature and fertility. Haldi follows with turmeric paste blessings for warmth and protection.</p>

      <h2>The Wedding Day &amp; Sacred Moments</h2>
      <ul>
        <li><strong>Baraat Swagat &amp; Dwar Puja:</strong> The bride's family welcomes the groom and his relatives warmly at the entrance before rituals begin.</li>
        <li><strong>Kanyadaan, Saat Phere &amp; Sindoor Daan:</strong> Sacred vows around the fire witness two families welcoming each other as one extended unit.</li>
        <li><strong>Kohbar Ghar (Especially Celebrated in Mithila):</strong> Adorned with hand-painted symbolic motifs of lotus, bamboo, and cosmic harmony, the Kohbar space blesses the newlyweds with companionship and abundance.</li>
      </ul>

      <h2>Post-Wedding Warmth: Vidai &amp; Chauthari</h2>
      <p>Following the emotional farewell (<em>Vidai</em>), playful games like finding the ring in turmeric water (in many North Indian homes) help the bride feel at ease with her new sisters-in-law and relatives, culminating in festive Chauthari gatherings days later.</p>

      <p>Preparing a biodata for families in Bihar, Uttar Pradesh, or Jharkhand? See our dedicated <a href="/bihar-up-shaadi-biodata">Bihar &amp; UP Shaadi Biodata Guide</a> or create a clean <a href="/create">bilingual biodata</a> today.</p>
    `,
  },
];

function buildSeedArticles() {
  const baseTime = Date.now() - 10 * 24 * 60 * 60 * 1000;
  return RAW_STARTER_BLOGS.map((item, idx) => {
    const content = sanitizeBlogHtml(item.content);
    const { wordCount, readingTime } = analyzeContentMetrics(content);
    const publishedAt = new Date(baseTime + idx * 24 * 60 * 60 * 1000);
    return {
      ...item,
      content,
      wordCount,
      readingTime,
      status: 'published',
      publishedAt,
      scheduledAt: null,
      canonicalUrl: `${SITE_ORIGIN}/blog/${item.slug}`,
      ogImage: item.coverImage,
    };
  });
}

async function seedStarterBlogs(BlogModel, { defaultStatus = 'published' } = {}) {
  const items = buildSeedArticles();
  const inserted = [];
  for (const item of items) {
    const doc = await BlogModel.findOneAndUpdate(
      { slug: item.slug },
      {
        $setOnInsert: {
          ...item,
          status: defaultStatus,
          publishedAt: defaultStatus === 'published' ? item.publishedAt : null,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
    inserted.push(doc);
  }
  return inserted;
}

module.exports = {
  RAW_STARTER_BLOGS,
  buildSeedArticles,
  seedStarterBlogs,
};
