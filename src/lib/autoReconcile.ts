import { aliasCrossesSizes, sameDrinkSize } from "./drinkSize";
// src/lib/autoReconcile.ts

// =========================================================================
// 1. АВАРГА ТОЛЬ БИЧИГ (100% Complete F&B Dictionary)
// =========================================================================
export const EN_TO_MN_DICT: Record<string, string[]> = {
  // =========================================================
  // Товчлолууд
  // =========================================================
  syr: ["сироп", "шүүс", "бурам"],
  fr: ["жимс", "жимсний", "жимстэй"],
  cr: ["крем", "цөцгий", "хөөс"],
  bl: ["хар", "үхрийн нүд", "хөх"],
  veg: ["ногоо", "ургамлын"],
  vegg: ["ногоо", "хүнсний ногоо"],
  veggies: ["ногоо", "хүнсний ногоо"],
  c: ["цуу", "алимны цуу"],
  can: ["лаазтай", "нөөшилсөн", "лааз"],
  canned: ["лаазтай", "нөөшилсөн"],
  chick: ["тахиа", "тахианы"],
  pickl: ["дарсан", "даршилсан"],
  mascarp: ["маскарпоне"],
  boulillon: ["бульон", "шөл"],

  // =========================================================
  // Сүү, Өндөг, Цөцгий, Бяслаг
  // =========================================================
  milk: ["сүү", "сү", "милк"],
  egg: ["өндөг", "өндөгний"],
  eggs: ["өндөг", "өндөгний"],
  butter: ["масло", "цөцгийн тос"],
  cheese: ["бяслаг", "сыр", "чеддер", "зүссэн бяслаг"],
  cream: ["өрөм", "крем", "балун", "цөцгий", "вип", "зөөхий"],
  creamy: ["цөцгийтэй", "кремтэй"],
  sauer: ["зөөхий", "исгэлэн"],
  sour: ["зөөхий"],
  balloon: ["балун", "бөмбөлөг"],
  yogurt: ["тараг", "иогурт"],
  moloko: ["молоко", "өтгөрүүлсэн сүү"],
  whipped: ["хөөсрүүлсэн", "вип", "хутгасан"],

  // =========================================================
  // Кофе, Цай, Ундаанууд (БҮХ ДУТУУ ЦЭСҮҮДИЙГ НЭМЭВ)
  // =========================================================
  latte: ["латте", "латтэ", "лате", "latte", "lata"],                      // НЭМСЭН (Латте танигдана)
  cappuccino: ["капучино", "капуччино", "cappuccino", "capuccino"],        // НЭМСЭН (Капучино танигдана)
  americano: ["американо", "американо", "americano"],                      // НЭМСЭН (Американо танигдана)
  macchiato: ["макиато", "маккиато", "macchiato"],                         // НЭМСЭН (Макиато танигдана)
  frappuccino: ["фраппучино", "фраппе", "фраппуччино", "frappuccino", "frappe", "frap"], // НЭМСЭН (Фраппе танигдана)
  lemonade: ["лимонад", "lemonade"],                                       // НЭМСЭН (Лимонад танигдана)
  ade: ["эйд", "эйд", "ade"],                                              // НЭМСЭН (Fruit Ade танигдана)
  shake: ["шейк", "милкшейк", "shake", "milkshake"],                       // НЭМСЭН (Шейк танигдана)
  mojito: ["мохито", "mojito"],                                            // НЭМСЭН
  coldbrew: ["колд брью", "хүйтэн ханд", "coldbrew", "cold brew"],         // НЭМСЭН
  hotmilk: ["халуун сүү", "сүүтэй"],                                       // НЭМСЭН
  bean: ["үр", "үрэл", "кофе", "шош"],
  beans: ["үр", "үрэл", "кофе", "шош"],
  coffee: ["кофе", "эспрессо", "caffe", "cafe"],
  espresso: ["эспрессо", "кофе"],
  kick: ["кик", "хүчтэй кофе"],
  tea: ["цай", "байхуу", "хөндмөл", "ханд"],
  teas: ["цай", "цайнууд"],
  brew: ["ханд", "хандалсан", "чанасан"],
  matcha: ["матча", "ногоон цай"],
  chai: ["чай", "цай", "масала"],
  rooibos: ["ройбос", "улаан цай"],
  hibis: ["хибискус", "гибискус", "сарнай"],
  butterfl: ["эрвээхэй", "цэнхэр цай"],
  green: ["ногоон", "ногоон цай"],
  bulbous: ["булцуут", "ургамал"],
  water: ["ус", "цэвэр ус", "рашаан"],
  bonaqua: ["ус", "бонакуа", "бонаква", "bonaqua", "bonaque"],
  soda: ["сода", "хийжүүлсэн", "хийтэй"],
  cola: ["кола", "ундаа", "cola", "coca", "pepsi", "sprite", "fanta"],
  tymbark: ["тимбарк", "түмбарк", "tymbark"],                             // НЭМСЭН
  redbull: ["редбулл", "redbull", "монстер", "monster"],                   // НЭМСЭН
  laaztai: ["лаазтай", "лааз"],
  craft: ["крафт"],
  soft: ["ундаа", "хийжүүлсэн"],
  drink: ["ундаа", "жүүс"],
  juice: ["шүүс", "жүүс", "цэвэр шүүс"],
  calpis: ["калпис"],
  tonic: ["тоник"],
  orice: ["орис", "будааны"],
  smoothie: ["смүүти", "смути"],

  // =========================================================
  // Сироп, Чихэрлэг
  // =========================================================
  flavor: ["flavor", "flavored", "амталсан"],                             // НЭМСЭН
  syrup: ["сироп", "шүүс", "бурам"],
  sugar: ["сахар", "элсэн чихэр"],
  sweetener: ["сахар орлуулагч", "чихэрлэг"],
  honey: ["зөгийн бал", "бал"],
  caramel: ["карамель", "чихэр"],
  vanilla: ["ваниль", "ваниллийн"],
  hazelnut: ["самар", "самрын", "хазелнат"],
  pistacchio: ["пистачио", "фисташка"],
  pistachio: ["пистачио", "фисташка"],
  cinnamon: ["шанц", "синнамон", "синамон", "савхан шанц"],
  chocolate: ["шоколад", "шоко", "какао", "халуун шоколад"],
  choco: ["шоко", "шоколад"],
  cocoa: ["какао"],
  mocha: ["мока", "мокка"],
  mint: ["гаа", "гааны", "минт"],
  curasao: ["кюрасао", "курасао"],
  grenade: ["анар", "гренадин"],

  // =========================================================
  // Мах, Уураг, Хоол (САЛАТ БА ХООЛЫГ НЭМЭВ)
  // =========================================================
  salad: ["салат", "салатны", "salad"],                                    // НЭМСЭН (Салат танигдана!)
  soup: ["шөл", "зутан"],
  sandwich: ["сэндвич", "сендвич"],
  burger: ["бургер", "бургерын"],
  pizza: ["пицца", "pizza"],                                               // НЭМСЭН
  pasta: ["паста", "pasta", "гоймон"],                                     // НЭМСЭН
  steak: ["стейк", "steak"],                                               // НЭМСЭН
  tsuiwan: ["цуйван", "хуушуур", "бууз"],                                  // НЭМСЭН
  meal: ["хоол", "хуурга", "meal"],                                        // НЭМСЭН
  beef: ["үхэр", "үхрийн мах", "үхрийн"],
  pork: ["гахай", "гахайн мах"],
  chicken: ["тахиа", "тахианы мах", "цээж мах", "breast"],
  sheep: ["хонь", "хонины мах", "хонины"],
  lamb: ["хурга", "хурганы мах"],
  bacon: ["бекон", "гахайн мах"],
  salami: ["салями", "хиам", "зайдас"],
  patty: ["таташ", "махан таташ", "бургерын мах"],
  tuna: ["туна", "загас", "загасны мах"],
  ground: ["татсан", "татсан мах"],

  // =========================================================
  // Жимс
  // =========================================================
  apple: ["алим", "алимны"],
  banana: ["гадил", "банан"],
  lemon: ["нимбэг", "лимон", "нимбэгний"],
  orange: ["жүрж", "апельсин"],
  grapefruit: ["бэрсүүт жүрж", "грейпфрут"],
  kiwi: ["киви"],
  peach: ["тоор", "тоорын"],
  mango: ["манго", "мангоны"],
  passion: ["пашн", "маркуяа"],
  cherry: ["интоор", "интоорын"],
  berry: ["жимс", "жимсгэнэ"],
  strawberry: ["гүзээлзгэнэ", "гүзээлзгэний"],
  raspberry: ["бөөрөлзгөнө", "бөөрөлзгөний"],
  blueberry: ["нэрс", "нэрсний"],
  currant: ["үхрийн нүд", "үхрийн нүдний"],
  buckthorn: ["чацаргана", "чацарганы"],
  fruits: ["жимс", "жимснүүд"],
  wildberry: ["зэрлэг жимс", "ойн жимс"],
  sea: ["чацаргана", "далайн"],

  // =========================================================
  // Ногоо, Ургамал
  // =========================================================
  tomato: ["улаан лооль", "помидор", "лооль"],
  tomatoes: ["улаан лооль", "помидор"],
  cucumber: ["өргөст хэмх", "огурцы"],
  carrot: ["лууван", "луувангийн"],
  onion: ["сонгино", "сонгинын"],
  garlic: ["сармис", "сармисны"],
  lettuce: ["салат", "салатны навч", "байцаа"],
  celery: ["селерей", "яншуй"],
  selleries: ["селерей", "яншуй"],
  parsley: ["яншуй", "яншуйны"],
  pepper: ["чинжүү", "перец", "чинжүүний"],
  sweet: ["амтат", "чихэрлэг"],
  corn: ["эрдэнэ шиш", "кукуруз"],
  pumpkin: ["хулуу", "хулууны"],
  ginger: ["цагаан гаа", "гаа"],
  herbs: ["өвс", "ургамал", "хатаасан ногоо"],
  farm: ["фермийн", "ногооны"],
  plant: ["ургамал", "булцуут"],

  // =========================================================
  // Гурил, Сүмс, Нарийн боов & Бэйкэри (КАПКЕЙК, ТОРТ, МЕДОВИКИЙГ НЭМЭВ)
  // =========================================================
  cupcake: ["капкейк", "кэкс", "cupcake", "кэк"],                          // НЭМСЭН (Капкейк танигдана!)
  cake: ["бялуу", "бялууны", "cake", "торт", "медовик", "трюфель"],        // НЭМСЭН (Медовик/Трюфель танигдана!)
  tiramisu: ["тирамису", "тирамисү", "tiramisu"],                          // НЭМСЭН (Тирамису танигдана!)
  croissant: ["круассан", "круассон", "croissant"],                        // НЭМСЭН
  cheesecake: ["чизкейк", "cheesecake"],                                   // НЭМСЭН
  muffin: ["маффин", "muffin"],                                            // НЭМСЭН
  cookie: ["жигнэмэг", "cookie", "cookies"],                               // НЭМСЭН
  donut: ["пончик", "донат", "donut"],                                     // НЭМСЭН
  waffle: ["вафли", "waffle"],                                             // НЭМСЭН
  pie: ["пирог", "пай", "pie", "тарт", "tart"],                            // НЭМСЭН
  dessert: ["десерт", "амттан", "dessert"],                                // НЭМСЭН
  bread: ["талх", "хэрчсэн", "зүссэн"],
  bun: ["талх", "булочка", "бургерын талх"],
  flour: ["гурил", "гурилан"],
  powder: ["нунтаг", "паудэр", "пудр", "хөөлгөгч"],
  power: ["нунтаг", "паудэр"],
  sauce: ["соус", "сүмс", "амтлагч"],
  ketchup: ["кетчуп"],
  mayo: ["майонез"],
  mustard: ["гич", "мустард"],
  oil: ["тос", "ургамлын тос", "олив", "чидун"],
  olive: ["олив", "чидун"],
  vinegar: ["уксус", "цуу"],
  salt: ["давс"],
  tabasco: ["табаско"],
  worchest: ["ворчестер"],
  seasonings: ["амтлагч", "хольц"],
  various: ["төрөл бүрийн", "холимог"],
  chips: ["үртэс", "чипс"],
  slice: ["хэрчим", "зүсэм"],
  piece: ["хэсэг", "хэрчим"],
  stick: ["савх", "мод"],
  velvet: ["велвет", "хамба"],
  ladies: ["савоярди", "хуруу", "жигнэмэг"],
  finger: ["хуруу", "савоярди"],
  baking: ["жигнэх", "хөөлгөгч"],
  dried: ["хатаасан"],
  fresh: ["шинэ", "шинэхэн"],
  sliced: ["зүссэн", "хэрчсэн"],
  hot: ["халуун"],
  black: ["хар", "үхрийн нүд"],
  blue: ["хөх", "цэнхэр"],
  red: ["улаан"],

  // =========================================================
  // Сав баглаа
  // =========================================================
  cup: ["аяга", "стакан"],
  lid: ["таг", "бөглөө"],
  straw: ["соруул", "гуурс"],
  napkin: ["сальфетка", "арчуур", "цаас"],
  bag: ["уут", "тор", "хүүдий"]
};

// 2. СУУРЬ ТОЛЬ БИЧИГ (AI ашиглахгүйгээр 100% үнэн зөв, найдвартай орчуулах)
 export const STATIC_DICT: Record<string, string> = {
    "apple": "Алим",
    "apple c.vinegar": "Алимны цуу",
    "apple syrup": "Алимны сироп",
    "bacon": "Гахайн мах / Бекон",
    "baking powder": "Хөөлгөгч нунтаг",
    "balloon cream": "Балун крем / Цөцгий",
    "banana": "Гадил",
    "beans": "Кофены үр",
    "beef patty": "Үхрийн махан таташ",
    "bl.currant syrup": "Үхрийн нүдний сироп",
    "black currant": "Үхрийн нүд жимс",
    "blue butterfl.tea": "Цэнхэр цай / Butterfly tea",
    "blue curasao s.": "Цэнхэр Кюрасао сироп",
    "blueberry fr.syr.": "Нэрсний жимстэй сироп",
    "bonaque 0.350": "Бонаква ус 0.35л",
    "bonaque 0.5": "Бонаква ус 0.5л",
    "boulillon": "Бульон / Шөл амтлагч",
    "brew teas": "Хандмал цай",
    "bulbous plant tea": "Булцуут цэцгийн цай",
    "bun": "Бургер талх",
    "burger sauce": "Бургер соус",
    "butter": "Цөцгийн тос / Масло",
    "cacao": "Какао",
    "calpis water": "Калпис ундаа",
    "can.farm.vegg.": "Лаазалсан ногоо",
    "canned corn": "Лаазалсан эрдэнэ шиш",
    "canned cucumber": "Дарсан өргөст хэмх",
    "canned moloko": "Молоко / Өтгөрүүлсэн сүү",
    "caramel sauce": "Карамель соус",
    "caramel syrup": "Карамель сироп",
    "carrot": "Лууван",
    "celery": "Селерей / Яншуй",
    "chai powder": "Чай нунтаг",
    "chai spices": "Чай масала амтлагч",
    "cheese slice": "Зүссэн бяслаг",
    "chick.breast patty": "Тахианы цээж махан таташ",
    "chicken breast": "Тахианы цээж мах",
    "chocolate chips": "Шоколадны үртэс",
    "chocolate powder": "Шоколадны нунтаг",
    "chocolate sauce": "Шоколадны соус",
    "cinnamon stick": "Савхан шанц / Синнамон мод",
    "cinnamon syr": "Синнамон / Шанц сироп",
    "cocoa": "Какао",
    "coffee kick": "Хүчтэй кофе ханд",
    "cola": "Кола",
    "cola 300g": "Кола 300г",
    "cola 500g": "Кола 500г",
    "cooking oil / chicken": "Тахиа цахилгаан тос",
    "corn": "Эрдэнэ шиш",
    "craft cola": "Крафт кола",
    "cream powder": "Крем нунтаг",
    "creamy yogurt": "Кремтэй тараг / Иогурт",
    "dried herbs": "Хатаасан ургамал / өвс",
    "eggs": "Өндөг",
    "egg": "Өндөг",
    "espresso": "Эспрессо",
    "fish": "Загас",
    "flour": "Гурил",
    "fresh cucumber": "Шинэ өргөст хэмх",
    "fresh lemon": "Шинэ нимбэг",
    "fresh tomatoes": "Шинэ улаан лооль",
    "fruits": "Жимс",
    "garlic": "Сармис",
    "ginger": "Цагаан гаа",
    "ginger piece": "Цагаан гааны хэрчим",
    "gr/bla/veg.teas": "Ногоон / Хар / Ургамлын цай",
    "grapefruit fr.syr.": "Грейпфрут жимстэй сироп",
    "green tea": "Ногоон цай",
    "grenade syrup": "Гренадин / Анар сироп",
    "ground beef": "Үхрийн татсан мах",
    "ground sheep": "Хонины татсан мах",
    "hazelnut syrup": "Самрын сироп / Hazelnut",
    "hibis.&berry tea": "Гибискус & Жимстэй цай",
    "honey": "Зөгийн бал",
    "hot chocolate powder": "Халуун шоколадны нунтаг",
    "ketchup": "Кетчуп",
    "kiwi fr.syr.": "Киви жимстэй сироп",
    "laaztai cola": "Лаазтай кола",
    "ladies finger": "Савоярди жигнэмэг",
    "lemon": "Нимбэг",
    "lemon juice": "Лимоны шүүс",
    "lemon slice": "Зүссэн нимбэг",
    "lemon syrup": "Лимоны сироп",
    "lettuce": "Салатны навч",
    "lid": "Аяганы таг",
    "lobster": "Хавч / Лобстер",
    "mango fruit fr.s.": "Манго жимстэй сироп",
    "mascarp.cheese": "Маскарпоне бяслаг",
    "matcha powder": "Матча нунтаг",
    "mayo": "Майонез",
    "milk": "Сүү",
    "mint choco. syr.": "Гаатай шоко сироп",
    "mocha powder": "Мока нунтаг",
    "mustard": "Гич",
    "onion": "Сонгино",
    "orange": "Жүрж",
    "orice": "Орис",
    "passion fruit fr.s.": "Пашн жимстэй сироп",
    "peach syrup": "Тоорын сироп",
    "pickl. cucumber": "Даршилсан өргөст хэмх",
    "pistacchio cream": "Пистачио крем",
    "pistachio syrup": "Пистачио сироп",
    "power / powder": "Пудр / Хөөлгөгч",
    "pumpkin": "Хулуу",
    "raspberry fr.syr.": "Бөөрөлзгөнө жимстэй сироп",
    "red velvet powder": "Ред велвет нунтаг",
    "red velvet syrup": "Ред велвет сироп",
    "rooibos tea syr.": "Ройбос цайны сироп",
    "salami": "Салями хиам",
    "salat nawch": "Салатны навч",
    "sandwich talkh": "Сэндвичний талх",
    "sauer cream": "Зөөхий / Исгэлэн цөцгий",
    "sea buckthorn": "Чацаргана",
    "selleries/parsley": "Селерей / Яншуй",
    "sliced bread": "Зүссэн талх",
    "sliced sandwich bread": "Сэндвичний цагаан талх",
    "soda water": "Хийжүүлсэн ус / Сода",
    "soft drink": "Ундаа",
    "sprite 300": "Спрайт 300г",
    "strawberry fr.syr.": "Гүзээлзгэнэ жимстэй сироп",
    "sugar": "Элсэн чихэр",
    "sugar powder": "Элсэн чихрийн пудр",
    "sweet pepper": "Амтат чинжүү",
    "sweetener": "Сахар орлуулагч",
    "tabasco sauce": "Табаско халуун соус",
    "tomato sauce": "Улаан лоолийн соус",
    "tonic water": "Тоник ус",
    "tuna": "Туна загас",
    "vanilla syrup": "Ваниль сироп",
    "various seasonings": "Төрөл бүрийн амтлагч",
    "veg/olive oil": "Ургамлын / Олив тос",
    "veggies": "Хүнсний ногоо",
    "water": "Цэвэр ус",
    "whipped cream": "Хөөсрүүлсэн крем",
    "wildberry fr.syr.": "Зэрлэг жимстэй сироп",
    "worchest. sauce": "Ворчестер соус",
    "yogurt cr.powder": "Тараг крем нунтаг"
  };
// =========================================================================
// 2. ХЭМЖЭЭ, ХЯМДРАЛЫН ҮГС (Эдгээр үг орсон бол эцэг бүтээгдэхүүнийг солихгүй!)
// =========================================================================
export const VARIANT_WORDS = new Set([
  'big', 'small', 'jijig', 'tom', 'mini', 'large', 'medium', 'sale', 'хямдрал', 'discount'
]);

// 3. КИРИЛЛ -> ЛАТИН ХӨРВҮҮЛЭГЧ
const MN_CYRILLIC_MAP: Record<string, string> = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
  'ж': 'j', 'з': 'z', 'и': 'i', 'й': 'i', 'к': 'k', 'л': 'l', 'м': 'm',
  'н': 'n', 'о': 'o', 'ө': 'u', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't',
  'у': 'u', 'ү': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh',
  'щ': 'sh', 'ъ': '', 'ы': 'y', 'ь': 'i', 'э': 'e', 'ю': 'yu', 'я': 'ya'
};

export function transliterate(text: string): string {
  return (text || '').toLowerCase().split('').map(c => MN_CYRILLIC_MAP[c] || c).join('');
}

// ХААЛТ () БОЛОН ТЭМДЭГТҮҮДИЙГ БҮРЭН ЦЭВЭРЛЭХ:
// "Tiramisu (sale)" -> "tiramisu sale"
export function sanitizeName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[«»"'\(\)\[\]\/\\#\.,\+&]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Үсгийн төстэй байдал тооцоолох (Levenshtein)
export function getSimilarity(s1: string, s2: string): number {
  let longer = (s1 || "").toLowerCase().trim();
  let shorter = (s2 || "").toLowerCase().trim();
  if (longer.length < shorter.length) {
    const temp = longer;
    longer = shorter;
    shorter = temp;
  }
  if (longer.length === 0) return 1.0;
  const costs: number[] = [];
  for (let i = 0; i <= longer.length; i++) {
    let lastValue = i;
    for (let j = 0; j <= shorter.length; j++) {
      if (i === 0) costs[j] = j;
      else if (j > 0) {
        let newValue = costs[j - 1];
        if (longer.charAt(i - 1) !== shorter.charAt(j - 1)) {
          newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
        }
        costs[j - 1] = lastValue;
        lastValue = newValue;
      }
    }
    if (i > 0) costs[shorter.length] = lastValue;
  }
  return (longer.length - costs[shorter.length]) / parseFloat(longer.length.toString());
}

export function getVariantModifier(name: string): string | null {
  const cleanName = sanitizeName(name); // cleanName-ийг энд үүсгэж өгнө
  const words = cleanName.split(' ');
  for (const w of words) {
    if (VARIANT_WORDS.has(w)) return w;
  }
  return null;
}

// Мөстэй, хүйтнийг ялгах
export function checkIcedModifier(text: string): boolean {
  const clean = sanitizeName(text);
  return /мөстэй|мөст|хүйтэн|ice|iced|cold/.test(clean);
}

// ҮГЭЭС ТОКЕН САЛГАХ & ОРЧУУЛАХ
export function extractFnbTokens(name: string): Set<string> {
  const clean = sanitizeName(name);
  const rawWords = clean.split(' ').filter(w => w.length >= 2);
  const tokens = new Set<string>();

  for (const word of rawWords) {
    const root = word.replace(/(тай|тэй|той|ын|ийн|ийг|аар|ээр|оор|өөр)$/g, '');
    if (root.length < 2) continue;

    tokens.add(root);
    tokens.add(transliterate(root));

    // Толь бичгээс англи хувилбарыг олох
    for (const [enKey, mnList] of Object.entries(EN_TO_MN_DICT)) {
      if (mnList.some(mn => mn.includes(root) || root.includes(mn))) {
        tokens.add(enKey);
      }
    }
  }
  return tokens;
}
// 5. ТААРАХ ОНООГ ТОГТООХ (80% босго ба Төгсгөлийн 1 үсгийн зөрүүг таних дүрэм)
export function calculateMatchScore(posName: string, candidateName: string): number {
    const posClean = sanitizeName(posName);
  const candClean = sanitizeName(candidateName);

  // Яг ижил нэр хэмжээний дүрмээс үл хамааран үргэлж таарна.
  if (posClean === candClean && posClean !== "") return 1.0;
  if (!sameDrinkSize(posName, candidateName)) return 0;

  // Яг ижил нэр
  if (posClean === candClean) return 1.0;
  if (transliterate(posClean) === transliterate(candClean)) return 0.99;

  // ШИНЭ НЭМЭХ ХАМГААЛАЛТ: (salyami sendvich == salami sandwich-ийг 85%-аар шууд таних)
  const transSim = getSimilarity(transliterate(posClean), transliterate(candClean));
  if (transSim >= 0.75) return Math.max(0.88, transSim);

  if (
    Math.abs(posClean.length - candClean.length) <= 1 &&
    (posClean.startsWith(candClean) || candClean.startsWith(posClean))
  ) {
    return 0.90;
  }

  // БОСГЫГ 0.80 (80%) БОЛГОЖ ЗӨӨЛЛӨВ:
  const sim = getSimilarity(posClean, candClean);
  if (sim >= 0.8) return sim;

  // Токен огтлолцол
  const posTokens = extractFnbTokens(posName);
  const candTokens = extractFnbTokens(candidateName);
  if (posTokens.size === 0 || candTokens.size === 0) return 0;

  let intersection = 0;
  posTokens.forEach(t => {
    if (candTokens.has(t)) {
      intersection++;
    } else {
      for (const ct of candTokens) {
        // Ганц үсэгтэй токен ("c") бараг бүх нэрэнд таардаг тул хэсэгчилсэн тааралтад тооцохгүй.
        if (Math.min(ct.length, t.length) >= 2 && (ct.includes(t) || t.includes(ct))) {
          intersection += 0.7;
          break;
        }
      }
    }
  });

  const posIsIced = checkIcedModifier(posName);
  const candIsIced = checkIcedModifier(candidateName);
  if (posIsIced === candIsIced) {
    intersection += 0.3;
  }

  const score = intersection / posTokens.size;
  return Math.min(1.0, Math.max(score, sim));
}
// [1-р ХАМГААЛАЛТ] ҮНИЙН ОГЦОМ ЗӨРҮҮНИЙ БАМБАЙ (Price Spike Shield)
export function isPriceChangeSafe(menuPrice: number, posPrice: number): boolean {
  if (!menuPrice || menuPrice <= 0 || !posPrice || posPrice <= 0) return true;
  const ratio = posPrice / menuPrice;
  return ratio >= 0.70 && ratio <= 1.50; // 30%-иас их хямдрал эсвэл 50%-иас их өсөлтийг хамгаална
}

// =========================================================================
// 7. [БҮХ ЗОХИЦУУЛАЛТЫГ ХИЙХ ГАНЦХАН ТАРХИ]
// =========================================================================
export interface ReconciliationResult {
  decision: 'AUTO_MERGE' | 'TIE_BREAK' | 'NEW_PRODUCT';
  action?: 'EXACT_MATCH' | 'VARIANT_PRODUCT' | 'TYPO_MERGE' | 'NEW_PRODUCT'; 
  matchedProduct?: any;
  targetProduct?: any;
  canonicalName: string;
  posPrice: number;
  shouldUpdateMenuPrice: boolean;
  shouldUpdatePrice?: boolean;
  tieCandidates?: string[];
  reason: string;
  isVariant?: boolean;
}

// =========================================================================
// 8. EN_TO_MN_DICT-ИЙН БҮХ 142 ҮГИЙН САНХҮҮГИЙН АНГИЛАЛ (100% EXHAUSTIVE)
// =========================================================================
export const FNB_DICT_CATEGORY_MAP: Record<
  string,
  'HOT_BEVERAGE' | 'COLD_BEVERAGE' | 'FOOD_PREP' | 'BAKERY_DESSERT' | 'RETAIL_FMCG' | 'GENERAL'
> = {
  // =========================================================
  // Товчлолууд / EXTRA WORDS
  // =========================================================
  syr: 'GENERAL', // Сироп нь ундааг хүйтэн болгохгүйн тулд GENERAL
  fr: 'GENERAL',  // Жимстэй халуун цайг хүйтэн болгохгүйн тулд GENERAL
  cr: 'BAKERY_DESSERT',
  bl: 'GENERAL',
  veg: 'FOOD_PREP',
  vegg: 'FOOD_PREP',
  veggies: 'FOOD_PREP',
  c: 'FOOD_PREP',
  can: 'RETAIL_FMCG',
  canned: 'RETAIL_FMCG',
  chick: 'FOOD_PREP',
  pickl: 'FOOD_PREP',
  mascarp: 'BAKERY_DESSERT',
  boulillon: 'FOOD_PREP',

  // =========================================================
  // Сүү, Өндөг, Цөцгий, Бяслаг
  // =========================================================
  milk: 'GENERAL',
  egg: 'GENERAL',
  eggs: 'GENERAL',
  butter: 'GENERAL',
  cheese: 'GENERAL',
  cream: 'GENERAL',
  creamy: 'BAKERY_DESSERT',
  sauer: 'FOOD_PREP',
  sour: 'FOOD_PREP',
  balloon: 'GENERAL',
  yogurt: 'GENERAL',
  moloko: 'GENERAL',
  whipped: 'GENERAL',

  // =========================================================
  // Кофе, Цай, Ундаанууд (БҮХ ДУТУУ ЦЭСҮҮДИЙГ НЭМСЭН)
  // =========================================================
  latte: 'HOT_BEVERAGE',       // НЭМСЭН (Caffe latte танигдана)
  cappuccino: 'HOT_BEVERAGE',  // НЭМСЭН (Cappuccino танигдана)
  americano: 'HOT_BEVERAGE',   // НЭМСЭН (Americano танигдана)
  macchiato: 'HOT_BEVERAGE',   // НЭМСЭН (Caramel Macchiato танигдана)
  caffe: 'HOT_BEVERAGE',       // НЭМСЭН
  frappuccino: 'COLD_BEVERAGE',// НЭМСЭН (Frappuccino танигдана)
  frappe: 'COLD_BEVERAGE',     // НЭМСЭН
  lemonade: 'COLD_BEVERAGE',   // НЭМСЭН
  ade: 'COLD_BEVERAGE',        // НЭМСЭН (Fruit Ade танигдана)
  shake: 'COLD_BEVERAGE',      // НЭМСЭН
  coldbrew: 'COLD_BEVERAGE',   // НЭМСЭН
  hotmilk: 'HOT_BEVERAGE',     // НЭМСЭН (Hot Milk with Honey танигдана)
  bean: 'HOT_BEVERAGE',
  beans: 'HOT_BEVERAGE',
  coffee: 'HOT_BEVERAGE',
  espresso: 'HOT_BEVERAGE',
  kick: 'HOT_BEVERAGE',
  tea: 'HOT_BEVERAGE',
  teas: 'HOT_BEVERAGE',
  brew: 'HOT_BEVERAGE',
  matcha: 'HOT_BEVERAGE',
  chai: 'HOT_BEVERAGE',
  rooibos: 'HOT_BEVERAGE',
  hibis: 'HOT_BEVERAGE',
  butterfl: 'HOT_BEVERAGE',
  green: 'HOT_BEVERAGE',
  bulbous: 'HOT_BEVERAGE',
  water: 'COLD_BEVERAGE',
  bonaqua: 'RETAIL_FMCG',
  bonaque: 'RETAIL_FMCG',
  soda: 'COLD_BEVERAGE',
  cola: 'RETAIL_FMCG',
  tymbark: 'RETAIL_FMCG',      // НЭМСЭН
  redbull: 'RETAIL_FMCG',      // НЭМСЭН
  laaztai: 'RETAIL_FMCG',
  craft: 'COLD_BEVERAGE',
  soft: 'COLD_BEVERAGE',
  drink: 'COLD_BEVERAGE',
  juice: 'COLD_BEVERAGE',
  calpis: 'COLD_BEVERAGE',
  tonic: 'COLD_BEVERAGE',
  orice: 'COLD_BEVERAGE',
  smoothie: 'COLD_BEVERAGE',

  // =========================================================
  // Сироп, Чихэрлэг
  // =========================================================
  syrup: 'GENERAL',
  sugar: 'GENERAL',
  sweetener: 'GENERAL',
  honey: 'GENERAL',
  caramel: 'GENERAL',
  vanilla: 'GENERAL',
  hazelnut: 'GENERAL',
  pistacchio: 'GENERAL',
  pistachio: 'GENERAL',
  cinnamon: 'GENERAL',
  chocolate: 'GENERAL',
  choco: 'GENERAL',
  cocoa: 'HOT_BEVERAGE',
  mocha: 'HOT_BEVERAGE',
  mint: 'GENERAL', // Mint Chocolate Latte-г хүйтэн болгохгүйн тулд GENERAL
  curasao: 'COLD_BEVERAGE',
  grenade: 'COLD_BEVERAGE',

  // =========================================================
  // Мах, Уураг, Хоол
  // =========================================================
  salad: 'FOOD_PREP', // НЭМСЭН (Chicken Breast Salad танигдана!)
  soup: 'FOOD_PREP',
  sandwich: 'FOOD_PREP',
  burger: 'FOOD_PREP',
  pizza: 'FOOD_PREP',
  pasta: 'FOOD_PREP',
  steak: 'FOOD_PREP',
  tsuiwan: 'FOOD_PREP',
  meal: 'FOOD_PREP',
  beef: 'GENERAL',
  pork: 'FOOD_PREP',
  chicken: 'GENERAL',
  sheep: 'FOOD_PREP',
  lamb: 'FOOD_PREP',
  bacon: 'FOOD_PREP',
  salami: 'FOOD_PREP',
  patty: 'FOOD_PREP',
  tuna: 'FOOD_PREP',
  ground: 'FOOD_PREP',

  // =========================================================
  // Жимс (Бүгд GENERAL - Ундааны үндсэн суурийг эвдэхгүй)
  // =========================================================
  apple: 'GENERAL',
  banana: 'GENERAL',
  lemon: 'GENERAL',
  orange: 'GENERAL',
  grapefruit: 'GENERAL',
  kiwi: 'GENERAL',
  peach: 'GENERAL',
  mango: 'GENERAL',
  passion: 'GENERAL',
  cherry: 'GENERAL',
  berry: 'GENERAL',
  strawberry: 'GENERAL',
  raspberry: 'GENERAL',
  blueberry: 'GENERAL',
  currant: 'GENERAL',
  buckthorn: 'GENERAL',
  fruits: 'GENERAL',
  wildberry: 'GENERAL',
  sea: 'GENERAL',

  // =========================================================
  // Ногоо, Ургамал
  // =========================================================
  tomato: 'FOOD_PREP',
  tomatoes: 'FOOD_PREP',
  cucumber: 'FOOD_PREP',
  carrot: 'FOOD_PREP',
  onion: 'FOOD_PREP',
  garlic: 'FOOD_PREP',
  lettuce: 'FOOD_PREP',
  celery: 'FOOD_PREP',
  selleries: 'FOOD_PREP',
  parsley: 'FOOD_PREP',
  pepper: 'FOOD_PREP',
  corn: 'FOOD_PREP',
  pumpkin: 'FOOD_PREP',
  ginger: 'HOT_BEVERAGE',
  herbs: 'GENERAL',
  farm: 'FOOD_PREP',
  plant: 'HOT_BEVERAGE',

  // =========================================================
  // Гурил, Сүмс, Нарийн боов & Бэйкэри
  // =========================================================
  cupcake: 'BAKERY_DESSERT',    // НЭМСЭН (Choco chips / Sea buckthorn cupcake танигдана!)
  cake: 'BAKERY_DESSERT',       // НЭМСЭН
  tiramisu: 'BAKERY_DESSERT',   // НЭМСЭН
  croissant: 'BAKERY_DESSERT',  // НЭМСЭН
  cheesecake: 'BAKERY_DESSERT', // НЭМСЭН
  muffin: 'BAKERY_DESSERT',     // НЭМСЭН
  cookie: 'BAKERY_DESSERT',     // НЭМСЭН
  donut: 'BAKERY_DESSERT',      // НЭМСЭН
  medovik: 'BAKERY_DESSERT',    // НЭМСЭН (Трюфель/Медовик танигдана!)
  truffle: 'BAKERY_DESSERT',    // НЭМСЭН
  pie: 'BAKERY_DESSERT',        // НЭМСЭН
  tart: 'BAKERY_DESSERT',       // НЭМСЭН
  dessert: 'BAKERY_DESSERT',    // НЭМСЭН
  bread: 'GENERAL',
  bun: 'GENERAL',
  flour: 'BAKERY_DESSERT',
  powder: 'BAKERY_DESSERT',
  power: 'BAKERY_DESSERT',
  sauce: 'FOOD_PREP',
  ketchup: 'FOOD_PREP',
  mayo: 'FOOD_PREP',
  mustard: 'FOOD_PREP',
  oil: 'FOOD_PREP',
  olive: 'FOOD_PREP',
  vinegar: 'FOOD_PREP',
  salt: 'FOOD_PREP',
  tabasco: 'FOOD_PREP',
  worchest: 'FOOD_PREP',
  seasonings: 'FOOD_PREP',
  chips: 'RETAIL_FMCG',
  stick: 'BAKERY_DESSERT',
  ladies: 'BAKERY_DESSERT',
  finger: 'BAKERY_DESSERT',
  baking: 'BAKERY_DESSERT',
  hot: 'HOT_BEVERAGE',
  black: 'GENERAL',
  blue: 'GENERAL',
  red: 'GENERAL',       // Red Velvet Latte-г бэйкэри болгохгүйн тулд GENERAL
  velvet: 'GENERAL',    // Red Velvet Latte-г бэйкэри болгохгүйн тулд GENERAL

  // =========================================================
  // Тэмдэг нэрүүд / EXTRA WORDS
  // =========================================================
  sweet: 'GENERAL',
  various: 'GENERAL',
  slice: 'GENERAL',
  piece: 'GENERAL',
  dried: 'GENERAL',
  fresh: 'GENERAL',
  sliced: 'GENERAL',

  // =========================================================
  // Сав баглаа
  // =========================================================
  cup: 'GENERAL',
  lid: 'GENERAL',
  straw: 'GENERAL',
  napkin: 'GENERAL',
  bag: 'GENERAL',
};

// 1. ТӨЛӨВ ӨӨРЧЛӨГЧ ТОЛЬ (Temperature Modifiers)
const MODIFIERS = {
  hot: ['халуун', 'hot', 'warm', 'бүлээн'],
  cold: ['мөстэй', 'мөст', 'хүйтэн', 'ice', 'iced', 'cold', 'frappe', 'мөс'],
};

// src/lib/autoReconcile.ts

export function autoCategorizeProduct(
  productName: string, 
  learnedCategories: any[] = [] // Хоёр дахь параметр болгон нэмсэн
): string | null {
  const clean = sanitizeName(productName);
  const lower = clean.toLowerCase();

  // 0. ХЭРЭВ СИСТЕМ ӨМНӨ НЬ СУРСАН БОЛ: Шууд хариулна (0.001ms)
  const learned = learnedCategories.find(lc => sanitizeName(lc.product_name) === clean);
  if (learned) return learned.category;

  const tokens = extractFnbTokens(productName); 
  if (tokens.size === 0) return null;

  let baseCategory: string | null = null;
  let isCold = false;
  let isHot = false;
  let highestConfidence = 0;

  for (const token of tokens) {
    const word = token.toLowerCase();

    if (MODIFIERS.hot.includes(word)) isHot = true;
    if (MODIFIERS.cold.includes(word)) isCold = true;

    for (const [dictWord, cat] of Object.entries(FNB_DICT_CATEGORY_MAP)) {
      if (cat === 'GENERAL') continue;

      const score = getSimilarity(word, dictWord);
      const requiredConfidence = dictWord.length <= 4 ? 1.0 : 0.80; // Богино үгсийг хамгаалах

      if (score > highestConfidence && score >= requiredConfidence) {
        highestConfidence = score;
        baseCategory = cat;
      }
    }
  }

  if (!baseCategory || highestConfidence < 0.80) return null;

  if (baseCategory === 'HOT_BEVERAGE' || baseCategory === 'COLD_BEVERAGE') {
    if (isCold) return 'COLD_BEVERAGE';
    if (isHot) return 'HOT_BEVERAGE';
    if (/чацаргана|аньс|нэрс/i.test(lower)) return 'HOT_BEVERAGE';
  }

  return baseCategory;
}


// Цэс импортод эзний бичсэн ангиллын нэрийг (жишээ нь «ХҮЙТЭН КОФЕ», «Бялуу», «Coffee») системийн 6 ангилалд буулгана.
// Том жижиг үсэг, зай, тэмдэгт хамаарахгүй. Танихгүй бол null.
const MENU_CATEGORY_IDS = ['HOT_BEVERAGE', 'COLD_BEVERAGE', 'FOOD_PREP', 'BAKERY_DESSERT', 'RETAIL_FMCG', 'GENERAL'] as const;
const MENU_CATEGORY_RULES: Array<[(typeof MENU_CATEGORY_IDS)[number], string[]]> = [
  ['BAKERY_DESSERT', ['мөхөөлдөс', 'зайрмаг', 'icecream', 'gelato']],
  ['COLD_BEVERAGE', ['хүйтэн', 'мөстэй', 'мөст', 'iced', 'ice', 'cold', 'frappe', 'фраппе', 'smoothie', 'смүүти', 'лимонад', 'lemonade', 'жүүс', 'juice', 'шүүс', 'shake', 'шейк', 'bubble', 'коктейл', 'cocktail', 'ade']],
  ['HOT_BEVERAGE', ['халуун', 'hot', 'кофе', 'coffee', 'espresso', 'эспрессо', 'цай', 'tea', 'латте', 'latte', 'какао', 'cocoa']],
  ['FOOD_PREP', ['хоол', 'food', 'сэндвич', 'sandwich', 'салат', 'salad', 'бургер', 'burger', 'пицца', 'pizza', 'паста', 'pasta', 'хуушуур', 'бууз', 'шөл', 'soup', 'зууш', 'snack', 'breakfast', 'brunch', 'wrap', 'ролл', 'хачир', 'meal', 'kitchen']],
  ['BAKERY_DESSERT', ['бялуу', 'cake', 'амттан', 'dessert', 'desert', 'талх', 'bread', 'bakery', 'боов', 'pastry', 'круассан', 'croissant', 'cookie', 'күүки', 'печень', 'donut', 'пончик', 'маффин', 'muffin', 'waffle', 'вафли', 'sweet', 'чихэр']],
  ['RETAIL_FMCG', ['ус', 'water', 'soda', 'кола', 'cola', 'energy', 'энерги', 'лааз', 'retail', 'бараа', 'fmcg', 'bottle', 'шил']],
];

export function mapMenuCategoryName(raw: string): string | null {
  const text = (raw || '').toLowerCase().replace(/[«»"'()\[\]\/#.,+&_:;|-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const compact = text.replace(/\s/g, '');
  const exact = MENU_CATEGORY_IDS.find((id) => id.toLowerCase().replace(/_/g, '') === compact);
  if (exact) return exact;
  const tokens = text.split(' ');
  for (const [cat, words] of MENU_CATEGORY_RULES) {
    if (words.some((w) => (w === 'icecream' && compact.includes(w)) || tokens.some((t) => (w.length <= 2 ? t === w : t.startsWith(w))))) return cat;
  }
  return null;
}

// evaluateSaleItem дотор параметрүүдийн дарааллыг зөв тохируулав!
export function evaluateSaleItem(
  rawPosName: string,
  posPrice: number,
  productsList: any[],
  aliasMap: Record<string, string> = {},
  learnedMenus: any[] = [],    // 4-р параметр нь learnedMenus (Array)
  // 5-р параметр нь aliasMap (Record)
): ReconciliationResult {
  const cleanPos = sanitizeName(rawPosName);
  const posIsIced = checkIcedModifier(rawPosName);
  const posModifier = getVariantModifier(cleanPos);

  // 0. ХЭРЭВ ЭЗЭН ӨМНӨ НЬ СОЛЬЖ НЭГТГЭСЭН БОЛ: (Auto-Link)
  const learnedMatch = learnedMenus.find(lm => sanitizeName(lm.pos_name) === cleanPos && !aliasCrossesSizes(rawPosName, String(lm.official_product_name || "")));
  if (learnedMatch) {
    const exactProd = productsList.find(p => sanitizeName(p.name) === sanitizeName(learnedMatch.official_product_name));
    if (exactProd) {
      const isSafe = isPriceChangeSafe(Number(exactProd.selling_price), posPrice);
      return {
        decision: 'AUTO_MERGE',
        matchedProduct: exactProd,
        targetProduct: exactProd,
        canonicalName: exactProd.name,
        posPrice,
        shouldUpdateMenuPrice: isSafe,
        shouldUpdatePrice: isSafe,
        isVariant: false,
        reason: `Систем сурсан (Learned Menu: ${exactProd.name})`
      };
    }
  }

  // А. Яг ижил нэр байна уу?
  const exactProd = productsList.find(p => sanitizeName(p.name) === cleanPos);
  if (exactProd) {
    const isSafe = isPriceChangeSafe(Number(exactProd.selling_price), posPrice);
    return {
      decision: 'AUTO_MERGE',
      matchedProduct: exactProd,
      targetProduct: exactProd,
      canonicalName: exactProd.name,
      posPrice,
      shouldUpdateMenuPrice: isSafe,
      shouldUpdatePrice: isSafe,
      isVariant: false,
      reason: `Ижил бүтээгдэхүүн олдсон`
    };
  }

  // Б. aliasMap санах ойд заасан эсэх
  const directAlias = aliasCrossesSizes(rawPosName, aliasMap[cleanPos] || "") ? undefined : aliasMap[cleanPos];
  if (directAlias) {
    const prod = productsList.find(p => sanitizeName(p.name) === sanitizeName(directAlias));
    if (prod) {
      const isSafe = isPriceChangeSafe(Number(prod.selling_price), posPrice);
      return {
        decision: 'AUTO_MERGE',
        matchedProduct: prod,
        targetProduct: prod,
        canonicalName: prod.name,
        posPrice,
        shouldUpdateMenuPrice: isSafe,
        shouldUpdatePrice: isSafe,
        isVariant: false,
        reason: `Санах ойн холбоос: ${prod.name}`
      };
    }
  }

  // В. Меню дотроос хамгийн өндөр оноотойг хайх
  const scored = productsList.map(prod => {
    let score = calculateMatchScore(rawPosName, prod.name);
    const prodIsIced = checkIcedModifier(prod.name);
    if (!posIsIced && !prodIsIced) score += 0.05;
    else if (posIsIced && prodIsIced) score += 0.10;
    else if (posIsIced !== prodIsIced) score -= 0.20;
    return { prod, score };
  }).sort((a, b) => b.score - a.score);

  const top = scored[0];
  const second = scored[1];

  // Г. Tie-Break (Тэнцсэн үед)
  if (top && second && top.score >= 0.75 && Math.abs(top.score - second.score) < 0.05) {
    return {
      decision: 'TIE_BREAK',
      canonicalName: rawPosName,
      posPrice,
      shouldUpdateMenuPrice: false,
      shouldUpdatePrice: false,
      tieCandidates: [top.prod.name, second.prod.name],
      isVariant: false,
      reason: `Хоёр өөр бүтээгдэхүүний оноо тэнцсэн (${top.prod.name} vs ${second.prod.name})`
    };
  }

  // Д. Өндөр оноотой таарсан үед
  if (top && top.score == 1) {
    const isSafe = isPriceChangeSafe(Number(top.prod.selling_price), posPrice);
    const menuModifier = getVariantModifier(sanitizeName(top.prod.name));
    const isVariant = posModifier !== menuModifier;
    return {
      decision: 'AUTO_MERGE',
      matchedProduct: top.prod,
      targetProduct: top.prod,
      canonicalName: top.prod.name,
      posPrice,
      shouldUpdateMenuPrice: isSafe,
      shouldUpdatePrice: isSafe,
      isVariant: isVariant,
      reason: isVariant ? `${top.prod.name}-ийн хувилбар (${posModifier})` : `Ижил бараа олдсон (${top.prod.name})`
    };
  }

  // Е. Цоо шинэ бараа
  return {
    decision: 'NEW_PRODUCT',
    canonicalName: rawPosName,
    posPrice,
    shouldUpdateMenuPrice: true,
    shouldUpdatePrice: true,
    isVariant: false,
    reason: `Менюд байхгүй шинэ бараа`
  };
}

// Хуучин кодтой нийцүүлэх нөөц Export:
export const findBestRecipeMatch = (posName: string, availableNames: string[], aliasMap: Record<string, string> = {}) => {
  const res = evaluateSaleItem(posName, 0, availableNames.map(n => ({ name: n })), aliasMap);
  return {
    matchedName: res.matchedProduct?.name || null,
    confidence: res.decision === 'AUTO_MERGE' ? 0.90 : 0
  };
};