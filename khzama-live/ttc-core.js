// GADLYTICS · تعليقات تيك توك — core (F-tt-comments, Dec 17 2026, DEV, not deployed).
// One file used in three places: the extension (importScripts → globalThis.TTC), the site (inlined copy) and node tests (require).
// Pure functions only: Arabic normalisation, the rule-based sentiment classifier, TikTok comment-row parsing, the comment key,
// and the row matcher the hide/unhide executor uses. No network, no DOM access except what callers pass in.
(function (root) {
  'use strict';
  const VERSION = 'ttc-core 0.1.0-dev';

  // ───────── Arabic normalisation ─────────
  // tashkeel + tatweel out; أإآٱ→ا, ى→ي, ة→ه, ؤ→و, ئ→ي; Arabic-Indic digits → 0-9; 3+ repeated letters → 1 («الحذررر» → «الحذر»).
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[ً-ٰٟۖ-ۭ]/g, '')
      .replace(/ـ/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/(\S)\1{2,}/gu, '$1')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a word list → one regex on normalised text; a term matches at word starts (Arabic prefixes و/ف/ب/ال allowed before it)
  // Short terms (≤ 3 letters: كم، هل، وين…) must end at a word end and take only «و» before them, so «لكم» / «كما» / «بكم» never count.
  const B = '(?:^|[\\s.,!؟?،:;"\'()\\-])';
  const lex = (words) => {
    const ws = words.map((w) => norm(w)).sort((a, b) => b.length - a.length);
    const long = ws.filter((w) => w.length > 3).map(esc), short = ws.filter((w) => w.length <= 3).map(esc);
    const parts = [];
    if (long.length) parts.push(B + '(?:و|ف|ب|ل|وال|ال)?(' + long.join('|') + ')');
    if (short.length) parts.push(B + 'و?(' + short.join('|') + ')(?=$|[^\\p{L}])');
    const re = new RegExp(parts.join('|'), 'u');
    return { exec: (s) => { const m = re.exec(s); return m ? [m[0], m.slice(1).find((x) => x)] : null; }, test: (s) => re.test(s) };
  };

  // Each rule: [kind, label shown in the reason, regex]. kind: neg | pos | q | lead. Order inside a kind = priority of the reason text.
  const RULES = [
    ['neg', 'شتيمة', lex(['غبي', 'غبيه', 'اغبي', 'غباء', 'غباوه', 'غباوت', 'غباوتك', 'ثقيل دم', 'ثقيل الدم', 'دمك ثقيل', 'سخيف', 'تافه', 'تفاهه', 'حقير', 'وقح', 'قليل ادب', 'زباله', 'كرهتنا', 'كرهتونا', 'كرهتني', 'مقرف', 'حمار', 'يا كلب', 'تبا لكم', 'اسكت', 'وجهك', 'منافق', 'منافقين', 'لعنه', 'الله يلعن'])],
    ['neg', 'تشكيك / نصب', lex(['الحذر', 'احذروا', 'احذر', 'حذاري', 'انتبهوا', 'نصب', 'نصابين', 'نصاب', 'نصابه', 'احتيال', 'محتال', 'محتالين', 'حراميه', 'حرامي', 'لصوص', 'سرقه', 'يسرقون', 'وهمي', 'وهميه', 'كذب', 'كذاب', 'كذابين', 'مسرحيه', 'تمثيل', 'تمثيليه', 'فلوس الدعايه', 'الدعايه بفلوس', 'ولا بفلوس', 'بكم الاعلان', 'كم اخذ', 'كم ياخذ', 'كم دفعوا', 'كم قبضت', 'متاجره', 'يتاجرون', 'تتاجرون', 'تجاره بالدين', 'ضحك على الناس', 'تضحكون على', 'استغلال', 'يستغلون', 'وين تروح الفلوس', 'وين الفلوس', 'مين يضمن', 'ما نثق', 'ماحد يصدق', 'لا تصدقوا', 'لا تتبرعوا', 'لا تتبرع', 'مو موثوق', 'غير موثوق', 'مش موثوق', 'شحاته', 'شحاذه', 'تسول'])],
    ['neg', 'تضايق', lex(['يا صبر', 'صبر الارض', 'زهقتونا', 'زهقتنا', 'ملينا', 'مليت', 'طفشتونا', 'طفشنا', 'ازعاج', 'مزعج', 'مزعجين', 'كثرتوا', 'خلاص بس', 'حظر', 'بلوك', 'اعلان سخيف', 'كل شوي اعلان'])],
    ['pos', 'دعاء / ذكر', lex(['الله يجزا', 'الله يجزاك', 'الله يجزاكم', 'يجزاك', 'يجزاكم', 'جزاك الله', 'جزاكم الله', 'الحمد لله', 'الحمدلله', 'سبحان الله', 'اللهم', 'تقبل الله', 'الله يتقبل', 'بارك الله', 'الله يبارك', 'ماشاء الله', 'ما شاء الله', 'تبارك الله', 'الله يوفق', 'الله يوفقكم', 'وفقكم الله', 'الله يعطيكم العافيه', 'يعطيك العافيه', 'يعطيكم العافيه', 'الله يرحم', 'رحمه الله', 'امين', 'اللهم امين', 'صلى الله', 'الصلاه والسلام', 'استغفر الله', 'لا اله الا الله', 'الله اكبر', 'في ميزان', 'ميزان حسناتكم', 'ميزان حسناتك', 'صدقه جاريه', 'الله يكتب اجركم', 'الله يكتب اجرك', 'اجركم', 'الله يحفظكم', 'الله يحفظك', 'الله يسعدكم', 'الله يسعدك'])],
    ['pos', 'مدح / شكر', lex(['شكرا', 'مشكورين', 'مشكور', 'احسنت', 'احسنتم', 'مبدع', 'مبدعين', 'رائع', 'روعه', 'جميل', 'كفو', 'ممتاز', 'عمل عظيم', 'عمل جميل', 'بالتوفيق', 'تستاهلون', 'فخر', 'نفع الله بكم'])],
    ['pos', 'تبرع', lex(['تبرعت', 'ساهمت', 'تم التبرع', 'تبرعنا', 'دعمت'])],
    ['lead', 'عرض تبرع عيني / عايز يتبرع', lex(['ابغى اتبرع', 'ابي اتبرع', 'ودي اتبرع', 'اريد التبرع', 'ابغى اساهم', 'ابي اساهم', 'كيف اتبرع', 'كيف اسلم', 'كيف اسلمها', 'كيف اسلمه', 'وين اسلم', 'كيف اوصلها', 'كيف اساهم', 'رقم الحساب', 'رقم التواصل', 'ارقام التواصل', 'تواصلوا معي', 'كلموني', 'اسمنت', 'كيس اسمنت', 'اكياس', 'حديد تسليح', 'مواد بناء', 'بلك', 'طوب', 'تبرع عيني'])],
    ['q', 'سؤال', lex(['كيف', 'وين', 'هل', 'متى', 'ليش', 'ليه', 'كم', 'ايش', 'وش', 'شلون', 'شنو', 'فين', 'ازاي', 'اين', 'لماذا', 'ماذا', 'مين'])],
  ];
  const EMO_NEG = /[😡🤬👎🤮💩😒🙄😤]/u, EMO_POS = /[❤🤍💚💙👍🤲🌹😍🙏✨💯]/u;
  // «هذا نجار مو بناء» — ridiculing the person in the video (X is a Y, not a Z)
  const RIDICULE = /(?:^|\s)(?:هذا|هذي|ذا|هاذا)\s+\S+\s+(?:مو|مش|ماهو|ماهي|ليس)\s+\S+/u;
  // «X ولا بفلوس / مجانا ولا» — an either-or question even without «؟»
  const EITHER_OR = /(?:مجانا|مجاني|ببلاش)\s+ولا\s+\S+/u;

  const LABELS = { neg: 'سيئ', neu: 'عادي', pos: 'إيجابي' };
  // → { label: neg|neu|pos, q: bool, lead: bool, reason: string, hits: [[kind, word]], by: 'rules' }
  function classify(text) {
    const raw = String(text == null ? '' : text), n = norm(raw.replace(/^@\S*:\s*/, ''));  // «@.: …» = reply mention, not content
    const hits = [];
    for (const [kind, lab, re] of RULES) { const m = re.exec(n); if (m) hits.push([kind, lab, m[1]]); }
    if (RIDICULE.test(n)) hits.push(['neg', 'تريقة على اللي في الفيديو', (RIDICULE.exec(n) || [''])[0].trim()]);
    if (EMO_NEG.test(raw)) hits.push(['neg', 'إيموجي سلبي', (EMO_NEG.exec(raw) || [''])[0]]);
    if (EMO_POS.test(raw)) hits.push(['pos', 'إيموجي إيجابي', (EMO_POS.exec(raw) || [''])[0]]);
    const q = /[؟?]/.test(raw) || EITHER_OR.test(n) || hits.some((h) => h[0] === 'q');
    if (/[؟?]/.test(raw) && !hits.some((h) => h[0] === 'q')) hits.push(['q', 'سؤال', '؟']);
    if (EITHER_OR.test(n) && !hits.some((h) => h[0] === 'q')) hits.push(['q', 'سؤال', (EITHER_OR.exec(n) || [''])[0]]);
    const lead = hits.some((h) => h[0] === 'lead') || /(?:^|\s)عند(?:ي|نا)?\s+\d+/.test(n);
    if (lead && !hits.some((h) => h[0] === 'lead')) hits.push(['lead', 'عرض تبرع عيني / عايز يتبرع', (/(?:^|\s)عند(?:ي|نا)?\s+\d+/.exec(n) || [''])[0].trim()]);
    const neg = hits.filter((h) => h[0] === 'neg'), pos = hits.filter((h) => h[0] === 'pos');
    let label = 'neu';
    // a doubt / insult beats a dua in the same comment (a hidden scam warning often ends with «الله يهديكم»)
    if (neg.length) label = 'neg'; else if (pos.length) label = 'pos';
    const why = [];
    if (!n.replace(/[^\p{L}\p{N}]/gu, '')) why.push('مفيش كلام');
    const first = (k) => hits.find((h) => h[0] === k);
    if (label === 'neg') why.push(neg[0][1] + ': «' + neg[0][2] + '»' + (pos.length ? ' (فيه كمان ' + pos[0][1] + ' — السيئ بيكسب)' : ''));
    if (label === 'pos') why.push(pos[0][1] + ': «' + pos[0][2] + '»');
    if (label === 'neu' && why.length === 0) why.push('مفيش كلمة مدح أو هجوم');
    if (lead) why.push('فرصة: ' + first('lead')[1] + ' «' + first('lead')[2] + '»');
    if (q) why.push('استفسار: «' + first('q')[2] + '»');
    return { label, label_ar: LABELS[label], q, lead, reason: why.join(' · '), hits: hits.map((h) => [h[0], h[2]]), by: 'rules' };
  }

  // ───────── row parsing (cells as innerText of `tbody tr` > td, index per the Ads Manager «TikTok Comments» table) ─────────
  // [1]=content [2]=your response [3]=sentiment [4]=contains question [5]=ad type [6]=status [7]=type [8]=replies [9]=likes
  // [10]=created on (page timezone) [11]=ad name+ID [12]=ad group name+ID [13]=campaign name+ID
  const sp = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const idTail = (s) => { const m = /\bID:\s*(\d{5,}|None|0)\s*$/.exec(sp(s)); return m && /^\d{5,}$/.test(m[1]) ? m[1] : null; };
  const nameOf = (s) => sp(s).replace(/\s*\bID:\s*(\d+|None)\s*$/, '').replace(/^-\s*$/, '').trim() || null;
  const tagOf = (s, t) => { const m = new RegExp('(?:^|\\|)\\s*' + t + ':\\s*([^|]+?)\\s*(?=\\||$)').exec(sp(s).replace(/\s*\bID:\s*\d+\s*$/, '')); return m ? m[1].trim() : null; };
  function parseAd(s) {
    const name = nameOf(s), ids = tagOf(s, 'ID');
    return { ad_id: idTail(s), ad_name: name, creative_ids: ids ? ids.split(/[~,]/).map((x) => x.trim()).filter((x) => /^\d{14}$/.test(x)) : [],
      project: tagOf(s, 'PR'), variant: tagOf(s, 'VR'), influencer: tagOf(s, 'IN') };
  }
  function parseCamp(s) { const name = nameOf(s); const m = /^([A-Z]{2,5}-\d{3,6})\b/.exec(name || ''); return { campaign_id: idTail(s), campaign_name: name, campaign_code: m ? m[1] : null }; }
  function parseAdgroup(s) { return { adgroup_id: idTail(s), adgroup_name: nameOf(s) }; }
  function statusOf(s) { const t = sp(s).toLowerCase(); if (/^hidden/.test(t)) return /blocked word/.test(t) ? 'hidden_blocked' : 'hidden'; if (/^public/.test(t)) return 'public'; return t ? 'other:' + t.slice(0, 30) : null; }
  const intOf = (s) => { const x = Number(sp(s).replace(/[,\s]/g, '')); return Number.isFinite(x) ? x : null; };
  // «2026-12-17 13:55:49» shown in the page's timezone → ISO with the offset. tzOffset = '+03:00' for Asia/Riyadh.
  function createdIso(s, tzOffset) { const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/.exec(sp(s)); return m ? m[1] + 'T' + m[2] + (tzOffset || '+03:00') : null; }
  // FNV-1a 32-bit over the UTF-16 code units of the normalised content → 8 hex chars (stable across extension / server / site)
  function hash(s) { let h = 0x811c9dc5; const t = String(s); for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }
  // comment key = created_at + ad_id + hash(content). No TikTok comment id is visible in the table, so this is the identity.
  function commentKey(created_at, ad_id, content) { return (created_at || 'na').replace(/[^0-9]/g, '').slice(0, 14) + '_' + (ad_id || 'noad') + '_' + hash(sp(content)); }
  function parseRow(cells, opt = {}) {
    if (!Array.isArray(cells) || cells.length < 14) return null;
    const content = sp(cells[1]); const ad = parseAd(cells[11]), ag = parseAdgroup(cells[12]), cp = parseCamp(cells[13]);
    const created_at = createdIso(cells[10], opt.tz || '+03:00');
    if (!created_at) return null;
    const cls = classify(content);
    const resp = sp(cells[2]);
    return {
      key: commentKey(created_at, ad.ad_id, content), client: opt.client || null, advertiser_id: opt.acc || null,
      content, created_at, status: statusOf(cells[6]), likes: intOf(cells[9]) || 0, replies: intOf(cells[8]) || 0,
      replied: !!resp && !/^didn'?t reply/i.test(resp) && resp !== '-', tt_sentiment: sp(cells[3]) === '-' ? null : sp(cells[3]) || null,
      tt_question: sp(cells[4]) === '-' ? null : sp(cells[4]) || null, ad_type: sp(cells[5]) || null, type: sp(cells[7]) || null,
      ...ad, ...ag, ...cp,
      label: cls.label, q: cls.q, lead: cls.lead, reason: cls.reason, label_by: 'rules',
    };
  }
  // the hide/unhide executor finds THE row: same content + same created time (+ same ad id when the comment has one)
  function rowMatches(c, cells) {
    if (!c || !Array.isArray(cells) || cells.length < 14) return false;
    if (sp(cells[1]) !== sp(c.content)) return false;
    if (createdIso(cells[10], c.tz || '+03:00') !== c.created_at) return false;
    const ad = idTail(cells[11]);
    return (c.ad_id || null) === (ad || null);
  }
  const api = { VERSION, norm, classify, LABELS, parseRow, parseAd, parseCamp, parseAdgroup, statusOf, createdIso, hash, commentKey, rowMatches };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TTC = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
