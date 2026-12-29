const NIH_MAGNESIUM = "https://ods.od.nih.gov/factsheets/Magnesium-HealthProfessional/";

const EU_CLAIMS = "https://www.legislation.gov.uk/eur/2012/432/data.html";

type Source = { readonly label: string; readonly href: string };

type Line = { readonly lead?: string; readonly text: string; readonly source?: Source };

type Section = { readonly title: string; readonly lines: ReadonlyArray<Line> };

export type ShelfGuide = {
  readonly seoDescription: string;
  readonly question: string;
  readonly answer: string;
  readonly measured?: {
    readonly title: string;
    readonly note: string;
    readonly name: string;
    readonly perServing: ReadonlyMap<string, number>;
  };
  readonly sections: ReadonlyArray<Section>;
  readonly questions: ReadonlyArray<{ readonly question: string; readonly answer: Line }>;
};

const NIH: Source = { label: "NIH", href: NIH_MAGNESIUM };

const EU: Source = { label: "Европын холбооны жагсаалт", href: EU_CLAIMS };

const MAGNESIUM: ShelfGuide = {
  seoDescription:
    "Глицинат, цитрат, малат юугаараа ялгаатай вэ? Цэвэр магни, өдрийн үнээр нь харьцууллаа. Хэдийг уух, хэн эмчээсээ асуух вэ.",
  question: "Ямар магни сайн бэ?",
  answer:
    "Анх удаа авч байгаа бол глицинатаас эхлээрэй. Савны том тоог биш, доторх цэвэр магнийг нь хараарай.",
  measured: {
    title: "Цэвэр магниар нь харьцуулбал",
    note: "Савны нүүрэн дээрх том тоо ихэвчлэн нэгдлийн жин байдаг. Энд шошгоных нь зургийг уншиж шалгасан бараа л байна.",
    name: "цэвэр магни",
    perServing: new Map([
      ["naturebell-magnesium-complex-400-mg-300-capsules", 400],
      ["micro-ingredients-triple-magnesium-complex-400-mg-300-capsules", 400],
      ["micro-ingredients-magnesium-citrate-400-mg-1-000-iu-30-mg-240-capsules", 400],
      ["doctor-s-best-magnesium-lysinate-glycinate-200-mg-240-tablets", 200],
      ["now-magnesium-glycinate-100-mg-180-tablets", 200],
      ["double-wood-magnesium-citrate-800-mg-180-capsules", 112],
      ["double-wood-magnesium-taurate-1-500-mg-210-capsules", 120],
    ]),
  },
  sections: [
    {
      title: "Төрлүүд нь юугаараа ялгаатай вэ?",
      lines: [
        {
          lead: "Глицинат.",
          text: "Магнийг глицин гэдэг амин хүчилтэй холбосон. Нойр муутай 155 хүний судалгаанд 4 долоо хоногийн дараа нойргүйдлийн оноо хоосон капсулаас арай илүү буурсан. Нөлөө нь бага байсан.",
          source: {
            label: "Судалгаа",
            href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12412596/",
          },
        },
        {
          lead: "Цитрат.",
          text: "Жижиг судалгаануудад оксидоос илүү шингэж байсан.",
          source: NIH,
        },
        { lead: "Малат.", text: "Магнийг алимны хүчилтэй холбосон." },
        { lead: "Таурат.", text: "Магнийг таурин гэдэг амин хүчилтэй холбосон." },
        {
          lead: "Оксид.",
          text: "Цитратаас муу шингэдэг, гүйлгэх нь элбэг. Манайд дан оксид байхгүй.",
          source: NIH,
        },
      ],
    },
    {
      title: "Магни юунд хэрэгтэй вэ?",
      lines: [
        {
          text: "Булчин, мэдрэлийн системийн хэвийн ажиллагаанд хэрэгтэй. Яс, шүдийг хэвийн байлгах, ядрахыг багасгахад нэмэр болно.",
          source: EU,
        },
      ],
    },
    {
      title: "Өдөрт хэдийг уух вэ?",
      lines: [
        {
          text: "Насанд хүрсэн эрэгтэй хүнд өдөрт нийт 400–420 мг, эмэгтэй хүнд 310–320 мг магни хэрэгтэй. Үүнд хоолноос авах магни орно.",
          source: NIH,
        },
        {
          text: "Нэмэлтээр авах магнийн дээд хэмжээ насанд хүрсэн хүнд өдөрт 350 мг. 400 мг-тай савны бүтэн тун үүнээс давна.",
          source: NIH,
        },
      ],
    },
    {
      title: "Хэн эмчээсээ асуух вэ?",
      lines: [
        { text: "Бөөрний өвчтэй хүн, жирэмсэн, хөхүүл эх, 18 нас хүрээгүй хүүхэд." },
        {
          text: "Антибиотик, ясны сийрэгжилтийн эм, шээс хөөх эм, ходоодны хүчил бууруулах эм ууж байгаа хүн. Магни зарим эмийн шингэлтэд нөлөөлдөг.",
          source: NIH,
        },
        { text: "Нэмэлт бүтээгдэхүүн эмийг орлохгүй." },
      ],
    },
  ],
  questions: [
    {
      question: "Магнийг өглөө уух уу, орой уух уу?",
      answer: { text: "Аль ч үед ууж болно. Өдөр бүр нэг цагт уувал мартахгүй." },
    },
    {
      question: "Магни уугаад гүйлгэвэл яах вэ?",
      answer: {
        text: "Тунгаа багасгаж, хоолтой хамт уугаарай. Зогсохгүй бол уухаа больж, эмчид хандана.",
        source: NIH,
      },
    },
    {
      question: "Д3, К2-той хамт ууж болох уу?",
      answer: { text: "Болно. Олон бүтээгдэхүүнд хамт ордог." },
    },
  ],
};

const NHS_D3: Source = {
  label: "NHS",
  href: "https://www.nhs.uk/conditions/vitamins-and-minerals/vitamin-d/",
};

const VITAMIN_D: ShelfGuide = {
  seoDescription:
    "1,000, 2,000, 5,000, 10,000 IU-ийн алийг нь авах вэ? Том хүнд аль нь, хүүхдэд аль нь тохирох вэ, К2 хэнд тохирохгүй вэ. Үнэ, хоногоор нь харьцуулаарай.",
  question: "Д3 хэдэн IU-тайг авах вэ?",
  answer: "Том хүн бол 5,000 IU-тайг аваарай. Өдөрт нэг удаа, тостой хоолтой хамт ууна.",
  sections: [
    {
      title: "Алийг нь авах вэ?",
      lines: [
        {
          lead: "5,000 IU.",
          text: "Том хүний өдөр тутмын сонголт. Өдөрт нэг удаа, шошгон дээрх ширхгээр ууна.",
        },
        {
          lead: "10,000 IU.",
          text: "Өвөл нар бараг үздэггүй том хүнд. 2–3 сар уугаад 5,000 руу буугаарай. 55–70 насны 373 хүний 3 жилийн судалгаанд 10,000 IU бага тунтай ойролцоо аюулгүй байсан ч цусны кальци түр ихсэх нь олон гарсан.",
          source: { label: "Судалгаа", href: "https://pubmed.ncbi.nlm.nih.gov/31746327/" },
        },
        {
          lead: "1,000, 2,000 IU.",
          text: "Хүүхэд, наранд өдөр бүр гардаг хүн, Д3-тай өөр витамин ууж байгаа хүнд.",
        },
        {
          lead: "50,000 IU.",
          text: "Долоо хоногт нэгийг ууна. Өдөр бүр ууж болохгүй.",
        },
        {
          text: "Гадаадын ерөнхий зөвлөмжид дээд хэмжээ нь өдөрт 4,000 IU байдаг. Түүнээс дээшийг жилийн турш ууж байгаа бол цусныхаа Д аминдэм, кальцийг жилд нэг шалгуулаарай.",
          source: NHS_D3,
        },
      ],
    },
    {
      title: "Монголд Д аминдэм дутах нь элбэг үү?",
      lines: [
        {
          text: "Элбэг. Найман аймаг, хотын 320 эрүүл хүнийг шинжлэхэд өвөл 80% нь 10 нг/мл-ээс бага гарсан. Хамгийн бага нь Улаанбаатарынхан байсан.",
          source: {
            label: "Судалгаа",
            href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5083980/",
          },
        },
        {
          text: "Арьс наранд Д аминдэмийг өөрөө үүсгэдэг. Өвөл нарны хүч хүрэлцдэггүй.",
          source: NHS_D3,
        },
        {
          text: "Монголын 360 жирэмсэн эхийн судалгаанд өдөрт 600 IU хүрэлцээгүй. 4,000 IU уусан эхчүүдийн Д аминдэм хамгийн их өссөн, Д3-аас болсон гаж нөлөө гараагүй.",
          source: { label: "Судалгаа", href: "https://pubmed.ncbi.nlm.nih.gov/30552064/" },
        },
        { text: "Өөрт чинь дутаж байгаа эсэхийг 25(OH)D гэдэг цусны шинжилгээгээр мэднэ." },
      ],
    },
    {
      title: "Юунд хэрэгтэй вэ?",
      lines: [
        {
          lead: "Д3.",
          text: "Кальци шимэгдэхэд хэрэгтэй. Яс, шүд, булчин, дархлааг хэвийн байлгахад нэмэр болно.",
          source: EU,
        },
        {
          lead: "К2.",
          text: "К аминдэм яс хэвийн байх, цус хэвийн бүлэгнэхэд хэрэгтэй. Манай Д3-ын ихэнхэд хамт орсон байдаг.",
          source: EU,
        },
      ],
    },
    {
      title: "Хэн эмчээсээ асуух вэ?",
      lines: [
        {
          lead: "Варфарин ууж байгаа хүн.",
          text: "К аминдэмтэй нэмэлт ууж болохгүй. К2-той савыг бүү аваарай.",
          source: { label: "NHS", href: "https://www.nhs.uk/medicines/warfarin/" },
        },
        {
          text: "Бөөрний өвчтэй, бөөрний чулуутай, цусны кальци өндөр хүн, жирэмсэн, хөхүүл эх.",
        },
        {
          text: "Удаан хугацаанд хэтрүүлж уувал цусанд кальци ихэсдэг. Энэ нь яс сулруулж, бөөр, зүрх гэмтээж болно.",
          source: NHS_D3,
        },
        { text: "Нэмэлт бүтээгдэхүүн эмийг орлохгүй." },
      ],
    },
  ],
  questions: [
    {
      question: "Хоолтой уух уу, өлөн үед уух уу?",
      answer: {
        text: "Тостой хоолтой хамт уугаарай. 50 хүний судалгаанд тостой хоолтой уусан хүмүүсийн цусанд Д3 32% илүү гарсан.",
        source: { label: "Судалгаа", href: "https://pubmed.ncbi.nlm.nih.gov/25441954/" },
      },
    },
    {
      question: "Зун уух хэрэгтэй юу?",
      answer: {
        text: "Наранд өдөр бүр гардаг бол зун завсарлаж болно. Гэрт, оффист өдрийг өнгөрөөдөг бол жилийн турш уудаг.",
        source: NHS_D3,
      },
    },
    {
      question: "Хүүхдэд өгч болох уу?",
      answer: {
        text: "Болно. 1–10 насанд өдөрт 1,000 IU-тайг өгөөрэй, 2,000 IU-аас хэтрүүлж болохгүй. 11–17 насанд 2,000 IU-тай нь тохирно, дээд хэмжээ нь 4,000 IU. Нэг хүртэлх насны хүүхдийн тунг эмчээс нь асуугаарай.",
        source: NHS_D3,
      },
    },
  ],
};

const EFSA_OMEGA: Source = {
  label: "EFSA",
  href: "https://www.efsa.europa.eu/en/press/news/120727",
};

const NCCIH_OMEGA: Source = {
  label: "NCCIH",
  href: "https://www.nccih.nih.gov/health/tips/things-to-know-about-omegas-for-heart-disease",
};

const OMEGA: ShelfGuide = {
  seoDescription:
    "Загасны тос уу, крилл үү? Савны том тоо биш, EPA, DHA-гийн нийлбэрээр нь харьцууллаа. Өдөрт хэдийг уух, хэн эмчээсээ асуух вэ.",
  question: "Ямар омега-3 сайн бэ?",
  answer:
    "Савны нүүрэн дээрх том тоог биш, ар талын EPA, DHA хоёрын нийлбэрийг хараарай. Өдөрт нийлээд 250 мг байхад хангалттай.",
  measured: {
    title: "EPA, DHA-гаар нь харьцуулбал",
    note: "Савны нүүрэн дээрх тоо нь тосны жин, эсвэл бүх омега-3-ын нийлбэр байдаг. Энд шошгон дээр нь бичсэн EPA, DHA-г нэмж тооцлоо.",
    name: "EPA + DHA",
    perServing: new Map([
      [
        "micro-ingredients-omega-3-fish-oil-4-200-mg-1-200-mg-900-mg-240-softgels-lemon-flavor",
        2100,
      ],
      ["naturebell-omega-3-fish-oil-4-200-mg-1-200-mg-900-mg-180-softgels-lemon-flavor", 2100],
      ["naturebell-antarctic-krill-oil-1-000-mg-240-softgels", 200],
      ["naturebell-antarctic-krill-oil-2-000-mg-240-softgels-vanilla-flavor", 400],
      ["nordic-naturals-omega-3-fish-oil-2-840-mg-237-ml-liquid-lemon-flavor", 2470],
      ["nordic-naturals-omega-3-fish-oil-830-mg-90-softgels", 685],
      ["nordic-naturals-ultimate-omega-1-280-mg-180-softgels-great-lemon-flavor", 1100],
      ["nordic-naturals-ultimate-omega-1-280-mg-60-softgels-lemon-flavor", 1100],
      ["nordic-naturals-ultimate-omega-2-150-mg-120-softgels-lemon-flavor", 2000],
      ["nordic-naturals-ultimate-omega-2-840-mg-119-ml-liquid-lemon-flavor", 2470],
      ["now-omega-3-fish-oil-1-000-mg-200-softgels", 600],
    ]),
  },
  sections: [
    {
      title: "Загас уу, крилл үү?",
      lines: [
        {
          lead: "Загасны тос.",
          text: "Анчоус, сардин зэрэг жижиг загаснаас гаргадаг. Нэг удаад EPA, DHA ихтэй.",
        },
        {
          lead: "Криллийн тос.",
          text: "Далайн жижиг хавчнаас гаргадаг. EPA, DHA-г нь тэнцүүлж өгсөн 4 долоо хоногийн судалгаанд загасны тостой ойролцоо шингэсэн.",
          source: {
            label: "Судалгаа",
            href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4557744/",
          },
        },
      ],
    },
    {
      title: "Юунд хэрэгтэй вэ?",
      lines: [
        {
          lead: "EPA, DHA.",
          text: "Өдөрт хоёулаа нийлээд 250 мг байхад зүрх хэвийн ажиллахад нэмэр болно.",
          source: EU,
        },
        {
          lead: "DHA.",
          text: "Өдөрт 250 мг байхад тархи хэвийн ажиллах, хараа хэвийн байхад нэмэр болно.",
          source: EU,
        },
      ],
    },
    {
      title: "Өдөрт хэдийг уух вэ?",
      lines: [
        { text: "Шошгон дээрх хэмжээгээр нь ууна. Ихийг уусан нь илүү сайн гэсэн үг биш." },
        {
          text: "Насанд хүрсэн хүнд нэмэлтээр өдөрт 5 г хүртэл EPA, DHA аюулгүй гэж Европын хүнсний аюулгүй байдлын газар үзсэн.",
          source: EFSA_OMEGA,
        },
      ],
    },
    {
      title: "Хэн эмчээсээ асуух вэ?",
      lines: [
        {
          text: "Цус шингэлэх эм ууж байгаа хүн. Омега-3 цус тогтох хугацааг уртасгаж болно.",
          source: NCCIH_OMEGA,
        },
        {
          text: "Загас, хавчны харшилтай хүн, жирэмсэн, хөхүүл эх.",
          source: NCCIH_OMEGA,
        },
        { text: "Нэмэлт бүтээгдэхүүн эмийг орлохгүй." },
      ],
    },
  ],
  questions: [
    {
      question: "Хэзээ уувал дээр вэ?",
      answer: { text: "Хоолтой хамт уугаарай. Өглөө, оройн аль нь ч болно." },
    },
    {
      question: "Д3-тай хамт ууж болох уу?",
      answer: {
        text: "Болно. Зарим омега-3-т Д3 орсон байдаг тул шошгыг нь хараад хоёрын Д3-ыг нэмж тооцоорой.",
      },
    },
    {
      question: "Хүүхдэд өгч болох уу?",
      answer: {
        text: "Хүүхдийн савнаас сонгоорой. Хэдэн наснаас, хэдийг өгөхийг шошгон дээр нь бичсэн байдаг.",
      },
    },
  ],
};

export const SHELF_GUIDES: ReadonlyMap<string, ShelfGuide> = new Map([
  ["magnesium", MAGNESIUM],
  ["vitamin-d", VITAMIN_D],
  ["omega", OMEGA],
  ["omega-3", OMEGA],
]);
