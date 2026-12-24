const NIH_MAGNESIUM = "https://ods.od.nih.gov/factsheets/Magnesium-HealthProfessional/";

const EU_CLAIMS = "https://www.legislation.gov.uk/eur/2012/432/data.html";

type Source = { readonly label: string; readonly href: string };

type Line = { readonly lead?: string; readonly text: string; readonly source?: Source };

type Section = { readonly title: string; readonly lines: ReadonlyArray<Line> };

export type ShelfGuide = {
  readonly seoTitle: string;
  readonly seoDescription: string;
  readonly question: string;
  readonly answer: string;
  readonly measured: {
    readonly title: string;
    readonly note: string;
    readonly name: string;
    readonly perServing: ReadonlyMap<string, number>;
  };
  readonly sections: ReadonlyArray<Section>;
  readonly questions: ReadonlyArray<{ readonly question: string; readonly answer: Line }>;
};

const NIH: Source = { label: "NIH", href: NIH_MAGNESIUM };

const MAGNESIUM: ShelfGuide = {
  seoTitle: "Ямар магни сайн бэ? Глицинат, цитрат, үнэ — Amerik Vitamin",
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
          source: { label: "Европын холбооны жагсаалт", href: EU_CLAIMS },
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

export const SHELF_GUIDES: ReadonlyMap<string, ShelfGuide> = new Map([["magnesium", MAGNESIUM]]);
