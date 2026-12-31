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

export type ProfessionCategory = "DOMESTIC" | "BEAUTY_SALON" | "COMMERCIAL";

export interface ReferenceCatalogItem {
  value: string;
  label: string;
  subtitle?: string;
  keywords?: string[];
  category?: ProfessionCategory;
  isBeautySalon?: boolean;
  isCustom?: boolean;
}

export const CUSTOM_PROFESSIONS_STORAGE_KEY = "wasit_custom_professions_v1";

export const STANDARD_PROFESSIONS: ReferenceCatalogItem[] = [
  // --- المهن المنزلية والعناية الشخصية (مساند / الأفراد) ---
  { value: "عاملة منزلية", label: "عاملة منزلية", subtitle: "Housemaid / Domestic Worker", category: "DOMESTIC", keywords: ["شغالة", "خادمة", "تنظيف", "housemaid", "maid", "domestic"] },
  { value: "سائق خاص", label: "سائق خاص", subtitle: "Private Driver", category: "DOMESTIC", keywords: ["سائق", "driver", "private driver"] },
  { value: "سائق عائلي", label: "سائق عائلي", subtitle: "Family Driver", category: "DOMESTIC", keywords: ["سائق", "family driver"] },
  { value: "مربية أطفال", label: "مربية أطفال", subtitle: "Nanny / Babysitter", category: "DOMESTIC", keywords: ["حاضنة", "اطفال", "nanny", "babysitter"] },
  { value: "طباخة منزلية", label: "طباخة منزلية", subtitle: "Home Cook", category: "DOMESTIC", keywords: ["طباخ منزلي", "طاهية منزلية", "طاهيه منزليه", "طباخه منزليه", "home cook"] },
  { value: "رعاية كبار السن", label: "رعاية كبار السن", subtitle: "Elderly Caregiver", category: "DOMESTIC", keywords: ["ممرضة منزلية", "كبار السن", "caregiver"] },
  { value: "عاملة عناية شخصية منزلية", label: "عاملة عناية شخصية منزلية", subtitle: "Home Personal Care Worker (Musaned)", category: "DOMESTIC", keywords: ["عناية شخصية", "عنايه شخصيه", "مساند", "personal care"] },
  { value: "مساعد شخصي", label: "مساعد شخصي", subtitle: "Personal Assistant (Musaned)", category: "DOMESTIC", keywords: ["مساعد شخصي", "مساعدة شخصية", "personal assistant"] },
  { value: "أخصائي نطق وتخاطب منزلي / رعاية خاصة", label: "أخصائي نطق وتخاطب منزلي / رعاية خاصة", subtitle: "Home Special Needs Caregiver", category: "DOMESTIC", keywords: ["ذوي احتياجات خاصة", "تخاطب", "نطق", "special needs"] },
  { value: "ممرض / ممرضة منزلية", label: "ممرض / ممرضة منزلية", subtitle: "Home Care Nurse", category: "DOMESTIC", keywords: ["تمريض منزلي", "رعاية منزلية", "home nurse"] },
  { value: "عامل منزلي / سفرجي", label: "عامل منزلي / سفرجي", subtitle: "Male Domestic Worker / Butler", category: "DOMESTIC", keywords: ["عامل منزلي", "سفرجي", "مباشر", "houseboy", "butler"] },
  { value: "خياط منزلي / خياطة منزلية", label: "خياط منزلي / خياطة منزلية", subtitle: "Home Tailor (Musaned)", category: "DOMESTIC", keywords: ["خياط منزلي", "خياطة منزلية", "تفصيل", "home tailor"] },
  { value: "بستاني منزلي", label: "بستاني منزلي", subtitle: "Gardener", category: "DOMESTIC", keywords: ["حدائق", "بستاني", "gardener"] },
  { value: "مزارع منزلي", label: "مزارع منزلي", subtitle: "Home Farmer", category: "DOMESTIC", keywords: ["مزارع", "زراعة", "farmer"] },
  { value: "حارس منزلي", label: "حارس منزلي", subtitle: "Home Guard", category: "DOMESTIC", keywords: ["حارس", "أمن منزلي", "guard"] },
  { value: "مدرب / مدربة لياقة منزلية", label: "مدرب / مدربة لياقة منزلية", subtitle: "Home Fitness Coach", category: "DOMESTIC", keywords: ["رياضة", "مدربة", "لياقة", "fitness"] },

  // --- مهن الصالونات النسائية والتجميل والعناية الشخصية (تُظهر تلقائياً: نوع الخدمة) ---
  { value: "كوافيرة شاملة", label: "كوافيرة شاملة", subtitle: "Full-Service Beautician / Salon Artist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["كوافيره", "كوافيرة", "تجميل", "صالون", "beautician", "salon"] },
  { value: "أخصائية تصفيف وتسريح شعر", label: "أخصائية تصفيف وتسريح شعر", subtitle: "Hair Stylist / Blowdry & Updos", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["شعر", "تسريح", "استشوار", "سشوار", "hair stylist", "blowdry"] },
  { value: "أخصائية قص وصبغ وعلاجات شعر", label: "أخصائية قص وصبغ وعلاجات شعر", subtitle: "Hair Colorist, Cut & Keratin Specialist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["صبغة", "صبغ", "قص شعر", "بروتين", "كيراتين", "معالجات شعر", "hair color", "keratin"] },
  { value: "أخصائية مناكير وبديكير وأظافر", label: "أخصائية مناكير وبديكير وأظافر", subtitle: "Nail Technician (Manicure & Pedicure)", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["مناكير", "منيكير", "بديكير", "تقليم", "أظافر", "اظافر", "nail", "manicure", "pedicure"] },
  { value: "أخصائية تركيب جل وأكريليك أظافر", label: "أخصائية تركيب جل وأكريليك أظافر", subtitle: "Gel, Acrylic & Nail Art Specialist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["جل", "اكريليك", "أكريليك", "تركيب أظافر", "nail art", "acrylic", "gel nails"] },
  { value: "خبيرة مكياج وميك آب", label: "خبيرة مكياج وميك آب", subtitle: "Makeup Artist / Bridal Makeup", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["مكياج", "ميك اب", "ميك آب", "عرائس", "makeup", "mua"] },
  { value: "أخصائية عناية بالبشرة وتنظيف بشرة", label: "أخصائية عناية بالبشرة وتنظيف بشرة", subtitle: "Esthetician / Facial & Skin Care", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["بشرة", "بشره", "تنظيف بشرة", "فيشل", "هايدرافيشل", "facial", "skin care", "esthetician"] },
  { value: "أخصائية إزالة شعر وواكس وشمع", label: "أخصائية إزالة شعر وواكس وشمع", subtitle: "Waxing, Sugaring & Hair Removal Specialist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["ازالة شعر", "إزالة شعر", "واكس", "شمع", "حلاوة", "wax", "hair removal"] },
  { value: "أخصائية تركيب رموش ورفع حواجب", label: "أخصائية تركيب رموش ورفع حواجب", subtitle: "Lash Extensions & Brow Lamination Artist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["رموش", "حواجب", "تشكيل حواجب", "لاشنق", "lash", "brow", "eyelash"] },
  { value: "أخصائية حناء ونقش حناء", label: "أخصائية حناء ونقش حناء", subtitle: "Henna Artist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["حناء", "حنا", "نقش", "henna"] },
  { value: "أخصائية مساج واسترخاء وسبا", label: "أخصائية مساج واسترخاء وسبا", subtitle: "Spa & Massage Therapist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["مساج", "سبا", "تدليك", "استرخاء", "spa", "massage", "therapist"] },
  { value: "أخصائية حمام مغربي وتجهيز عرائس", label: "أخصائية حمام مغربي وتجهيز عرائس", subtitle: "Moroccan Bath & Bridal Care Specialist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["حمام مغربي", "حمام تركي", "عرائس", "تجهيز عرائس", "moroccan bath", "bridal"] },
  { value: "أخصائية ضفائر وتجديل شعر", label: "أخصائية ضفائر وتجديل شعر", subtitle: "Hair Braiding & Textured Hair Specialist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["ضفائر", "تجديل", "كيرلي", "braids", "braiding"] },
  { value: "مصففة صالون أطفال", label: "مصففة صالون أطفال", subtitle: "Kids Salon Stylist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["صالون اطفال", "قص اطفال", "kids salon"] },
  { value: "حلاق رجالي / كوافير", label: "حلاق رجالي / كوافير", subtitle: "Men's Barber / Hair Stylist", category: "BEAUTY_SALON", isBeautySalon: true, keywords: ["حلاق", "حلاقة", "صالون رجالي", "barber", "haircut"] },

  // --- المهن التجارية والفنية والطبية والضيافة (المنشآت والشركات) ---
  { value: "عامل نظافة / عاملة نظافة", label: "عامل نظافة / عاملة نظافة", subtitle: "Cleaner", category: "COMMERCIAL", keywords: ["تنظيف", "نظافة", "cleaner"] },
  { value: "عامل مستودع", label: "عامل مستودع", subtitle: "Warehouse Worker", category: "COMMERCIAL", keywords: ["مستودع", "تخزين", "warehouse"] },
  { value: "عامل تحميل وتنزيل", label: "عامل تحميل وتنزيل", subtitle: "Loader", category: "COMMERCIAL", keywords: ["تحميل", "تنزيل", "loader"] },
  { value: "عامل زراعي", label: "عامل زراعي", subtitle: "Agricultural Worker", category: "COMMERCIAL", keywords: ["مزرعة", "زراعة", "farm"] },
  { value: "سائق شاحنة / نقل ثقيل", label: "سائق شاحنة / نقل ثقيل", subtitle: "Heavy Truck Driver", category: "COMMERCIAL", keywords: ["تريلا", "شاحنة", "نقل", "truck driver"] },
  { value: "سائق توصيل", label: "سائق توصيل", subtitle: "Delivery Driver", category: "COMMERCIAL", keywords: ["مندوب توصيل", "delivery"] },
  { value: "مقدم طعام / نادل", label: "مقدم طعام / نادل", subtitle: "Waiter / Server", category: "COMMERCIAL", keywords: ["نادل", "كابتن صالة", "مطعم", "waiter"] },
  { value: "طباخ / شيف مطعم", label: "طباخ / شيف مطعم", subtitle: "Restaurant Chef", category: "COMMERCIAL", keywords: ["شيف", "طباخ", "مطعم", "chef", "cook"] },
  { value: "باريستا / محضر قهوة", label: "باريستا / محضر قهوة", subtitle: "Barista", category: "COMMERCIAL", keywords: ["كافيه", "قهوة", "باريستا", "barista"] },
  { value: "عامل مغسلة", label: "عامل مغسلة", subtitle: "Laundry Worker", category: "COMMERCIAL", keywords: ["مغسلة", "كوي", "laundry"] },
  { value: "بائع / موظف مبيعات", label: "بائع / موظف مبيعات", subtitle: "Sales Associate", category: "COMMERCIAL", keywords: ["كاشير", "مبيعات", "معرض", "sales"] },
  { value: "موظف استقبال / ضيافة فندقية", label: "موظف استقبال / ضيافة فندقية", subtitle: "Receptionist / Hospitality", category: "COMMERCIAL", keywords: ["استقبال", "فندق", "ضيافة", "receptionist"] },
  { value: "ممرض / ممرضة", label: "ممرض / ممرضة", subtitle: "Nurse", category: "COMMERCIAL", keywords: ["تمريض", "مستشفى", "عيادة", "nurse"] },
  { value: "فني كهرباء", label: "فني كهرباء", subtitle: "Electrician", category: "COMMERCIAL", keywords: ["كهربائي", "صيانة", "electrician"] },
  { value: "فني سباكة", label: "فني سباكة", subtitle: "Plumber", category: "COMMERCIAL", keywords: ["سباك", "صيانة", "plumber"] },
  { value: "فني تكييف وتبريد", label: "فني تكييف وتبريد", subtitle: "HVAC Technician", category: "COMMERCIAL", keywords: ["تكييف", "تبريد", "hvac"] },
  { value: "فني صيانة عامة", label: "فني صيانة عامة", subtitle: "General Maintenance Tech", category: "COMMERCIAL", keywords: ["صيانة", "فني", "maintenance"] },
  { value: "نجار / حداد / دهان", label: "نجار / حداد / دهان", subtitle: "Carpenter / Welder / Painter", category: "COMMERCIAL", keywords: ["نجار", "حداد", "دهان", "carpenter", "welder"] },
  { value: "عامل بناء / مقاولات", label: "عامل بناء / مقاولات", subtitle: "Construction Worker", category: "COMMERCIAL", keywords: ["بناء", "مقاولات", "construction"] },
  { value: "خياط / خياطة مشغل", label: "خياط / خياطة مشغل", subtitle: "Salon / Atelier Tailor", category: "COMMERCIAL", keywords: ["خياطة", "مشغل", "تفصيل", "tailor"] },
];

export interface CustomProfessionRecord {
  value: string;
  label: string;
  subtitle?: string;
  isBeautySalon: boolean;
  createdAt: string;
}

export function loadCustomProfessions(): CustomProfessionRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PROFESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is CustomProfessionRecord =>
        Boolean(x && typeof x.value === "string" && x.value.trim() && typeof x.isBeautySalon === "boolean")
    );
  } catch {
    return [];
  }
}

export function saveCustomProfession(params: {
  name: string;
  isBeautySalon: boolean;
  subtitle?: string;
}): CustomProfessionRecord[] {
  const cleanName = params.name.trim();
  if (!cleanName) return loadCustomProfessions();
  const norm = normalizeArabicSearch(cleanName);
  const existing = loadCustomProfessions();
  const filtered = existing.filter((p) => normalizeArabicSearch(p.value) !== norm);
  const entry: CustomProfessionRecord = {
    value: cleanName,
    label: cleanName,
    subtitle:
      params.subtitle?.trim() ||
      (params.isBeautySalon ? "Beauty & Salon (Custom)" : "Custom Profession"),
    isBeautySalon: params.isBeautySalon,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...filtered];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CUSTOM_PROFESSIONS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("wasit:professions-updated", { detail: entry }));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function getAllProfessionsCatalog(): ReferenceCatalogItem[] {
  const custom = loadCustomProfessions();
  const seen = new Set(STANDARD_PROFESSIONS.map((p) => normalizeArabicSearch(p.value)));
  const merged: ReferenceCatalogItem[] = [...STANDARD_PROFESSIONS];
  for (const c of custom) {
    const norm = normalizeArabicSearch(c.value);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    merged.push({
      value: c.value,
      label: c.label,
      subtitle: c.subtitle,
      category: c.isBeautySalon ? "BEAUTY_SALON" : "COMMERCIAL",
      isBeautySalon: c.isBeautySalon,
      isCustom: true,
      keywords: [c.value, c.isBeautySalon ? "تجميل صالون beauty salon" : ""],
    });
  }
  return merged;
}

export function isRegisteredBeautyProfession(professionName?: string | null): boolean {
  const norm = normalizeArabicSearch(professionName || "");
  if (!norm) return false;
  const stdHit = STANDARD_PROFESSIONS.find(
    (p) =>
      p.isBeautySalon &&
      (normalizeArabicSearch(p.value) === norm ||
        (p.subtitle && normalizeArabicSearch(p.subtitle) === norm))
  );
  if (stdHit) return true;
  const customHit = loadCustomProfessions().find(
    (p) => p.isBeautySalon && normalizeArabicSearch(p.value) === norm
  );
  return Boolean(customHit);
}

export function isProfessionKnownInCatalog(professionName?: string | null): boolean {
  const norm = normalizeArabicSearch(professionName || "");
  if (!norm) return true;
  return getAllProfessionsCatalog().some(
    (p) =>
      normalizeArabicSearch(p.value) === norm ||
      normalizeArabicSearch(p.label) === norm ||
      (p.subtitle && normalizeArabicSearch(p.subtitle) === norm)
  );
}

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

