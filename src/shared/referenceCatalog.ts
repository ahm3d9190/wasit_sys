export interface ReferenceCatalogItem {
  value: string;
  label: string;
  subtitle?: string;
  keywords?: string[];
}

export function normalizeArabicSearch(text: string): string {
  return (text || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

const TOP_RECRUITMENT_COUNTRIES: ReferenceCatalogItem[] = [
  { value: "الفلبين", label: "الفلبين", subtitle: "Philippines", keywords: ["فلبيني", "فلبينيه", "فلبينية", "مانيلا", "philippines", "filipino"] },
  { value: "إندونيسيا", label: "إندونيسيا", subtitle: "Indonesia", keywords: ["اندونيسي", "اندونيسيه", "إندونيسية", "جاكرتا", "indonesia", "indonesian"] },
  { value: "كينيا", label: "كينيا", subtitle: "Kenya", keywords: ["كيني", "كينيه", "كينية", "نيروبي", "kenya", "kenyan"] },
  { value: "أوغندا", label: "أوغندا", subtitle: "Uganda", keywords: ["اوغندي", "اوغنديه", "أوغندية", "كمبالا", "uganda", "ugandan"] },
  { value: "إثيوبيا", label: "إثيوبيا", subtitle: "Ethiopia", keywords: ["اثيوبي", "اثيوبية", "حبشية", "أديس أبابا", "ethiopia", "ethiopian"] },
  { value: "بنغلاديش", label: "بنغلاديش", subtitle: "Bangladesh", keywords: ["بنغلاديشي", "بنغلاديشية", "بنغالي", "داكا", "bangladesh", "bengali"] },
  { value: "الهند", label: "الهند", subtitle: "India", keywords: ["هندي", "هنديه", "هندية", "دلهي", "india", "indian"] },
  { value: "باكستان", label: "باكستان", subtitle: "Pakistan", keywords: ["باكستاني", "باكستانية", "pakistan", "pakistani"] },
  { value: "سريلانكا", label: "سريلانكا", subtitle: "Sri Lanka", keywords: ["سريلانكي", "سريلانكية", "سيلان", "sri lanka", "srilankan"] },
  { value: "نيبال", label: "نيبال", subtitle: "Nepal", keywords: ["نيبالي", "نيبالية", "nepal", "nepalese"] },
  { value: "مصر", label: "مصر", subtitle: "Egypt", keywords: ["مصري", "مصرية", "القاهرة", "egypt", "egyptian"] },
  { value: "السودان", label: "السودان", subtitle: "Sudan", keywords: ["سوداني", "سودانية", "الخرطوم", "sudan", "sudanese"] },
  { value: "اليمن", label: "اليمن", subtitle: "Yemen", keywords: ["يمني", "يمنية", "صنعاء", "yemen", "yemeni"] },
  { value: "المغرب", label: "المغرب", subtitle: "Morocco", keywords: ["مغربي", "مغربية", "الرباط", "morocco", "moroccan"] },
  { value: "تونس", label: "تونس", subtitle: "Tunisia", keywords: ["تونسي", "تونسية", "tunisia", "tunisian"] },
  { value: "الأردن", label: "الأردن", subtitle: "Jordan", keywords: ["اردني", "أردنية", "عمان", "jordan", "jordanian"] },
  { value: "سوريا", label: "سوريا", subtitle: "Syria", keywords: ["سوري", "سورية", "دمشق", "syria", "syrian"] },
  { value: "لبنان", label: "لبنان", subtitle: "Lebanon", keywords: ["لبناني", "لبنانية", "بيروت", "lebanon", "lebanese"] },
  { value: "فيتنام", label: "فيتنام", subtitle: "Vietnam", keywords: ["فيتنامي", "فيتنامية", "vietnam", "vietnamese"] },
  { value: "ميانمار", label: "ميانمار", subtitle: "Myanmar", keywords: ["ميانماري", "بورما", "myanmar", "burma"] },
  { value: "بوروندي", label: "بوروندي", subtitle: "Burundi", keywords: ["بوروندي", "بوروندية", "burundi"] },
  { value: "غانا", label: "غانا", subtitle: "Ghana", keywords: ["غاني", "غانية", "ghana", "ghanaian"] },
  { value: "سيراليون", label: "سيراليون", subtitle: "Sierra Leone", keywords: ["سيراليوني", "سيراليونية", "sierra leone"] },
];

const OTHER_WORLD_COUNTRIES_RAW: Array<[string, string]> = [
  ["أذربيجان", "Azerbaijan"], ["أرمينيا", "Armenia"], ["أستراليا", "Australia"], ["أفغانستان", "Afghanistan"],
  ["ألبانيا", "Albania"], ["ألمانيا", "Germany"], ["أنتيغوا وباربودا", "Antigua and Barbuda"], ["أندورا", "Andorra"],
  ["أنغولا", "Angola"], ["أوروغواي", "Uruguay"], ["أوزبكستان", "Uzbekistan"], ["أوكرانيا", "Ukraine"],
  ["أيرلندا", "Ireland"], ["أيسلندا", "Iceland"], ["إريتريا", "Eritrea"], ["إسبانيا", "Spain"],
  ["إستونيا", "Estonia"], ["إسواتيني", "Eswatini"], ["إكوادور", "Ecuador"], ["إيطاليا", "Italy"],
  ["الأرجنتين", "Argentina"], ["الإمارات", "UAE"], ["البحرين", "Bahrain"], ["البرازيل", "Brazil"],
  ["البرتغال", "Portugal"], ["البوسنة والهرسك", "Bosnia and Herzegovina"], ["التشيك", "Czechia"],
  ["الجزائر", "Algeria"], ["الدنمارك", "Denmark"], ["الرأس الأخضر", "Cabo Verde"], ["السعودية", "Saudi Arabia"],
  ["السلفادور", "El Salvador"], ["السنغال", "Senegal"], ["السويد", "Sweden"], ["الصومال", "Somalia"],
  ["الصين", "China"], ["العراق", "Iraq"], ["الغابون", "Gabon"], ["الكاميرون", "Cameroon"],
  ["الكونغو", "Congo"], ["الكونغو الديمقراطية", "DR Congo"], ["الكويت", "Kuwait"], ["المالديف", "Maldives"],
  ["المجر", "Hungary"], ["المكسيك", "Mexico"], ["المملكة المتحدة", "United Kingdom"], ["النرويج", "Norway"],
  ["النمسا", "Austria"], ["النيجر", "Niger"], ["الولايات المتحدة", "United States"], ["اليابان", "Japan"],
  ["اليونان", "Greece"], ["بابوا غينيا الجديدة", "Papua New Guinea"], ["باراغواي", "Paraguay"],
  ["باربادوس", "Barbados"], ["بالاو", "Palau"], ["باهاماس", "Bahamas"], ["بروناي", "Brunei"],
  ["بلجيكا", "Belgium"], ["بلغاريا", "Bulgaria"], ["بليز", "Belize"], ["بنما", "Panama"],
  ["بنين", "Benin"], ["بوتان", "Bhutan"], ["بوتسوانا", "Botswana"], ["بوركينا فاسو", "Burkina Faso"],
  ["بولندا", "Poland"], ["بوليفيا", "Bolivia"], ["بيرو", "Peru"], ["بيلاروسيا", "Belarus"],
  ["تايلاند", "Thailand"], ["تايوان", "Taiwan"], ["تركمانستان", "Turkmenistan"], ["تركيا", "Turkey"],
  ["ترينيداد وتوباغو", "Trinidad and Tobago"], ["تشاد", "Chad"], ["تشيلي", "Chile"], ["تنزانيا", "Tanzania"],
  ["توغو", "Togo"], ["توفالو", "Tuvalu"], ["تونغا", "Tonga"], ["تيمور الشرقية", "Timor-Leste"],
  ["جامايكا", "Jamaica"], ["جزر القمر", "Comoros"], ["جزر سليمان", "Solomon Islands"],
  ["جزر مارشال", "Marshall Islands"], ["جمهورية أفريقيا الوسطى", "Central African Republic"],
  ["جمهورية الدومينيكان", "Dominican Republic"], ["جنوب أفريقيا", "South Africa"], ["جنوب السودان", "South Sudan"],
  ["جورجيا", "Georgia"], ["جيبوتي", "Djibouti"], ["دومينيكا", "Dominica"], ["رواندا", "Rwanda"],
  ["روسيا", "Russia"], ["رومانيا", "Romania"], ["زامبيا", "Zambia"], ["زيمبابوي", "Zimbabwe"],
  ["ساحل العاج", "Ivory Coast"], ["ساموا", "Samoa"], ["سان مارينو", "San Marino"],
  ["سانت فينسنت والغرينادين", "Saint Vincent"], ["سانت كيتس ونيفيس", "Saint Kitts and Nevis"],
  ["سانت لوسيا", "Saint Lucia"], ["ساو تومي وبرينسيبي", "Sao Tome"], ["سلطنة عمان", "Oman"],
  ["سلوفاكيا", "Slovakia"], ["سلوفينيا", "Slovenia"], ["سنغافورة", "Singapore"], ["سورينام", "Suriname"],
  ["سويسرا", "Switzerland"], ["سيشل", "Seychelles"], ["صربيا", "Serbia"], ["طاجيكستان", "Tajikistan"],
  ["غامبيا", "Gambia"], ["غرينادا", "Grenada"], ["غواتيمالا", "Guatemala"], ["غيانا", "Guyana"],
  ["غينيا", "Guinea"], ["غينيا الاستوائية", "Equatorial Guinea"], ["غينيا بيساو", "Guinea-Bissau"],
  ["فانواتو", "Vanuatu"], ["فرنسا", "France"], ["فلسطين", "Palestine"], ["فنزويلا", "Venezuela"],
  ["فنلندا", "Finland"], ["فيجي", "Fiji"], ["قبرص", "Cyprus"], ["قرغيزستان", "Kyrgyzstan"],
  ["قطر", "Qatar"], ["كازاخستان", "Kazakhstan"], ["كرواتيا", "Croatia"], ["كمبوديا", "Cambodia"],
  ["كندا", "Canada"], ["كوبا", "Cuba"], ["كوريا الجنوبية", "South Korea"], ["كوريا الشمالية", "North Korea"],
  ["كوستاريكا", "Costa Rica"], ["كوسوفو", "Kosovo"], ["كولومبيا", "Colombia"], ["كيريباتي", "Kiribati"],
  ["لاتفيا", "Latvia"], ["لاوس", "Laos"], ["لوكسمبورغ", "Luxembourg"], ["ليبيا", "Libya"],
  ["ليبيريا", "Liberia"], ["ليتوانيا", "Lithuania"], ["ليختنشتاين", "Liechtenstein"], ["ليسوتو", "Lesotho"],
  ["مالاوي", "Malawi"], ["مالطا", "Malta"], ["مالي", "Mali"], ["ماليزيا", "Malaysia"],
  ["مدغشقر", "Madagascar"], ["مقدونيا الشمالية", "North Macedonia"], ["منغوليا", "Mongolia"],
  ["موريتانيا", "Mauritania"], ["موريشيوس", "Mauritius"], ["موزمبيق", "Mozambique"], ["مولدوفا", "Moldova"],
  ["موناكو", "Monaco"], ["ميكرونيزيا", "Micronesia"], ["ناميبيا", "Namibia"], ["ناورو", "Nauru"],
  ["نيجيريا", "Nigeria"], ["نيكاراغوا", "Nicaragua"], ["نيوزيلندا", "New Zealand"], ["هايتي", "Haiti"],
  ["هندوراس", "Honduras"], ["هولندا", "Netherlands"],
];

export const WORLD_NATIONALITIES: ReferenceCatalogItem[] = [
  ...TOP_RECRUITMENT_COUNTRIES,
  ...OTHER_WORLD_COUNTRIES_RAW.map(([ar, en]) => ({
    value: ar,
    label: ar,
    subtitle: en,
    keywords: [ar, en],
  })),
];

export const STANDARD_PROFESSIONS: ReferenceCatalogItem[] = [
  { value: "عاملة منزلية", label: "عاملة منزلية", subtitle: "Housemaid / Domestic Worker", keywords: ["شغالة", "خادمة", "تنظيف", "housemaid", "maid", "domestic"] },
  { value: "سائق خاص", label: "سائق خاص", subtitle: "Private Driver", keywords: ["سائق", "driver", "private driver"] },
  { value: "سائق عائلي", label: "سائق عائلي", subtitle: "Family Driver", keywords: ["سائق", "driver"] },
  { value: "مربية أطفال", label: "مربية أطفال", subtitle: "Nanny / Babysitter", keywords: ["حاضنة", "اطفال", "nanny", "babysitter"] },
  { value: "طباخة منزلية", label: "طباخة منزلية", subtitle: "Home Cook", keywords: ["طباخ منزلي", "طاهية منزلية", "طاهيه منزليه", "طباخه منزليه", "home cook"] },
  { value: "رعاية كبار السن", label: "رعاية كبار السن", subtitle: "Elderly Caregiver", keywords: ["ممرضة منزلية", "كبار السن", "caregiver"] },
  { value: "عامل منزلي", label: "عامل منزلي", subtitle: "Male Domestic Worker", keywords: ["عامل", "houseboy"] },
  { value: "بستاني", label: "بستاني", subtitle: "Gardener", keywords: ["حدائق", "زراعة", "gardener"] },
  { value: "حارس منزلي", label: "حارس منزلي", subtitle: "Home Guard", keywords: ["حارس", "أمن", "guard"] },
  { value: "عامل نظافة", label: "عامل نظافة", subtitle: "Cleaner", keywords: ["تنظيف", "نظافة", "cleaner"] },
  { value: "عامل مستودع", label: "عامل مستودع", subtitle: "Warehouse Worker", keywords: ["مستودع", "تخزين", "warehouse"] },
  { value: "عامل تحميل وتنزيل", label: "عامل تحميل وتنزيل", subtitle: "Loader", keywords: ["تحميل", "تنزيل", "loader"] },
  { value: "عامل زراعي", label: "عامل زراعي", subtitle: "Agricultural Worker", keywords: ["مزرعة", "زراعة", "farm"] },
  { value: "سائق شاحنة / نقل ثقيل", label: "سائق شاحنة / نقل ثقيل", subtitle: "Heavy Truck Driver", keywords: ["تريلا", "شاحنة", "نقل", "truck driver"] },
  { value: "سائق توصيل", label: "سائق توصيل", subtitle: "Delivery Driver", keywords: ["مندوب توصيل", "delivery"] },
  { value: "مقدم طعام / نادل", label: "مقدم طعام / نادل", subtitle: "Waiter / Server", keywords: ["نادل", "كابتن صالة", "مطعم", "waiter"] },
  { value: "طباخ / شيف مطعم", label: "طباخ / شيف مطعم", subtitle: "Restaurant Chef", keywords: ["شيف", "طباخ", "مطعم", "chef", "cook"] },
  { value: "باريستا / محضر قهوة", label: "باريستا / محضر قهوة", subtitle: "Barista", keywords: ["كافيه", "قهوة", "باريستا", "barista"] },
  { value: "عامل مغسلة", label: "عامل مغسلة", subtitle: "Laundry Worker", keywords: ["مغسلة", "كوي", "laundry"] },
  { value: "بائع / موظف مبيعات", label: "بائع / موظف مبيعات", subtitle: "Sales Associate", keywords: ["كاشير", "مبيعات", "معرض", "sales"] },
  { value: "ممرض / ممرضة", label: "ممرض / ممرضة", subtitle: "Nurse", keywords: ["تمريض", "مستشفى", "عيادة", "nurse"] },
  { value: "فني كهرباء", label: "فني كهرباء", subtitle: "Electrician", keywords: ["كهربائي", "صيانة", "electrician"] },
  { value: "فني سباكة", label: "فني سباكة", subtitle: "Plumber", keywords: ["سباك", "صيانة", "plumber"] },
  { value: "فني تكييف وتبريد", label: "فني تكييف وتبريد", subtitle: "HVAC Technician", keywords: ["تكييف", "تبريد", "hvac"] },
  { value: "نجار / حداد / دهان", label: "نجار / حداد / دهان", subtitle: "Carpenter / Welder / Painter", keywords: ["نجار", "حداد", "دهان", "carpenter", "welder"] },
  { value: "عامل بناء / مقاولات", label: "عامل بناء / مقاولات", subtitle: "Construction Worker", keywords: ["بناء", "مقاولات", "construction"] },
  { value: "حلاق / كوافيرة", label: "حلاق / كوافيرة", subtitle: "Barber / Beautician", keywords: ["صالون", "تجميل", "حلاق", "barber", "salon"] },
  { value: "خياط / خياطة", label: "خياط / خياطة", subtitle: "Tailor", keywords: ["خياطة", "مشغل", "tailor"] },
];

export const STANDARD_RELIGIONS: ReferenceCatalogItem[] = [
  { value: "مسلم / مسلمة", label: "مسلم / مسلمة", subtitle: "Muslim", keywords: ["مسلم", "مسلمة", "الاسلام", "islam", "muslim"] },
  { value: "مسيحي / مسيحية", label: "مسيحي / مسيحية", subtitle: "Christian", keywords: ["مسيحي", "مسيحية", "christian"] },
  { value: "غير ذلك", label: "غير ذلك", subtitle: "Other", keywords: ["أخرى", "غير محدد", "other"] },
  { value: "أي ديانة", label: "أي ديانة", subtitle: "Any Religion", keywords: ["الكل", "لا يهم", "any"] },
];

export const STANDARD_EXPENSE_CATEGORIES: ReferenceCatalogItem[] = [
  { value: "تذاكر طيران", label: "تذاكر طيران", subtitle: "Flight Tickets" },
  { value: "رسوم فيزا وتفويض", label: "رسوم فيزا وتفويض", subtitle: "Visa & Authorization Fees" },
  { value: "فحص طبي", label: "فحص طبي", subtitle: "Medical Checkup" },
  { value: "عمولة مندوب خارجي", label: "عمولة مندوب خارجي", subtitle: "External Delegate Commission" },
  { value: "مصاريف مساند وحكومية", label: "مصاريف مساند وحكومية", subtitle: "Musaned & Gov Fees" },
  { value: "إيجار ومرافق المكتب", label: "إيجار ومرافق المكتب", subtitle: "Office Rent & Utilities" },
  { value: "مصاريف إدارية عامة", label: "مصاريف إدارية عامة", subtitle: "General Admin Expenses" },
];

/**
 * Resolves a profession string to its canonical `STANDARD_PROFESSIONS` value
 * using Arabic normalization and non-ambiguous aliases.
 */
const PROFESSION_ALIAS_TO_CANONICAL: Map<string, string> = (() => {
  const counts = new Map<string, number>();
  const firstOwner = new Map<string, string>();
  const map = new Map<string, string>();

  for (const item of STANDARD_PROFESSIONS) {
    const canonical = item.value;
    const primaryTokens = [item.value, item.label, item.subtitle || ""]
      .map(normalizeArabicSearch)
      .filter(Boolean);
    for (const tok of primaryTokens) {
      map.set(tok, canonical);
    }
    for (const kw of item.keywords || []) {
      const normKw = normalizeArabicSearch(kw);
      if (!normKw) continue;
      counts.set(normKw, (counts.get(normKw) || 0) + 1);
      if (!firstOwner.has(normKw)) firstOwner.set(normKw, canonical);
    }
  }

  for (const [kw, count] of counts.entries()) {
    if (count === 1 && !map.has(kw)) {
      const owner = firstOwner.get(kw);
      if (owner) map.set(kw, owner);
    }
  }
  return map;
})();

/**
 * Mandatory Profession Hard Gate:
 * Returns true ONLY if `requiredProfession` and `candidateProfession` represent
 * the same profession (or equivalent spelling/alias of the exact same profession).
 */
export function isProfessionMatch(
  requiredProfession: string,
  candidateProfession: string
): boolean {
  const reqNorm = normalizeArabicSearch(requiredProfession);
  const candNorm = normalizeArabicSearch(candidateProfession);
  if (!reqNorm || !candNorm) return false;
  if (reqNorm === candNorm) return true;

  const reqCanonical = PROFESSION_ALIAS_TO_CANONICAL.get(reqNorm);
  const candCanonical = PROFESSION_ALIAS_TO_CANONICAL.get(candNorm);
  if (reqCanonical && candCanonical) {
    return reqCanonical === candCanonical;
  }
  return false;
}

