export type StarterIngredient = {
  name: string;
  unit: "гр" | "мл" | "ш";
};

export type StarterRecipeLine = {
  ingredientName: string;
  amount: number;
};

export type StarterVariant = {
  size: "S" | "M" | "L";
  productName: string;
  recipe: StarterRecipeLine[];
};

export type StarterDrinkGroup = {
  id: string;
  name: string;
  category: "HOT_BEVERAGE" | "COLD_BEVERAGE";
  categoryLabel: string;
  variants: StarterVariant[];
};

export const STARTER_INGREDIENTS: StarterIngredient[] = [
  { name: "Кофены үр (эспрессо)", unit: "гр" },
  { name: "Сүү", unit: "мл" },
  { name: "Ус (шүүсэн)", unit: "мл" },
  { name: "Мөс", unit: "гр" },
  { name: "Ваниль сироп", unit: "мл" },
  { name: "Карамель сироп", unit: "мл" },
  { name: "Шоколад соус", unit: "мл" },
  { name: "Матча нунтаг", unit: "гр" },
  { name: "Хар цай", unit: "гр" },
  { name: "Ногоон цай", unit: "гр" },
  { name: "Нимбэг", unit: "гр" },
  { name: "Зөгийн бал / чихрийн сироп", unit: "мл" },
  { name: "Аяга S (8oz)", unit: "ш" },
  { name: "Аяга M (12oz)", unit: "ш" },
  { name: "Аяга L (16oz)", unit: "ш" },
  { name: "Таг", unit: "ш" },
];

const CUP_BY_SIZE: Record<"S" | "M" | "L", string> = {
  S: "Аяга S (8oz)",
  M: "Аяга M (12oz)",
  L: "Аяга L (16oz)",
};

function withCup(size: "S" | "M" | "L", lines: StarterRecipeLine[]): StarterRecipeLine[] {
  return [...lines, { ingredientName: CUP_BY_SIZE[size], amount: 1 }, { ingredientName: "Таг", amount: 1 }];
}

export const STARTER_DRINKS: StarterDrinkGroup[] = [
  {
    id: "americano",
    name: "Американо",
    category: "HOT_BEVERAGE",
    categoryLabel: "Халуун кофе",
    variants: [
      { size: "S", productName: "Американо S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Ус (шүүсэн)", amount: 180 }]) },
      { size: "M", productName: "Американо M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Ус (шүүсэн)", amount: 260 }]) },
      { size: "L", productName: "Американо L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Ус (шүүсэн)", amount: 340 }]) },
    ],
  },
  {
    id: "iced-americano",
    name: "Мөстэй Американо",
    category: "COLD_BEVERAGE",
    categoryLabel: "Хүйтэн кофе",
    variants: [
      { size: "S", productName: "Мөстэй Американо S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Ус (шүүсэн)", amount: 140 }, { ingredientName: "Мөс", amount: 100 }]) },
      { size: "M", productName: "Мөстэй Американо M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Ус (шүүсэн)", amount: 200 }, { ingredientName: "Мөс", amount: 140 }]) },
      { size: "L", productName: "Мөстэй Американо L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Ус (шүүсэн)", amount: 260 }, { ingredientName: "Мөс", amount: 180 }]) },
    ],
  },
  {
    id: "latte",
    name: "Латте",
    category: "HOT_BEVERAGE",
    categoryLabel: "Халуун кофе",
    variants: [
      { size: "S", productName: "Латте S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 180 }]) },
      { size: "M", productName: "Латте M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 240 }]) },
      { size: "L", productName: "Латте L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Сүү", amount: 320 }]) },
    ],
  },
  {
    id: "iced-latte",
    name: "Мөстэй Латте",
    category: "COLD_BEVERAGE",
    categoryLabel: "Хүйтэн кофе",
    variants: [
      { size: "S", productName: "Мөстэй Латте S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 150 }, { ingredientName: "Мөс", amount: 100 }]) },
      { size: "M", productName: "Мөстэй Латте M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 200 }, { ingredientName: "Мөс", amount: 140 }]) },
      { size: "L", productName: "Мөстэй Латте L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Сүү", amount: 260 }, { ingredientName: "Мөс", amount: 180 }]) },
    ],
  },
  {
    id: "cappuccino",
    name: "Капучино",
    category: "HOT_BEVERAGE",
    categoryLabel: "Халуун кофе",
    variants: [
      { size: "S", productName: "Капучино S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 160 }]) },
      { size: "M", productName: "Капучино M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 220 }]) },
      { size: "L", productName: "Капучино L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Сүү", amount: 280 }]) },
    ],
  },
  {
    id: "vanilla-latte",
    name: "Ваниль Латте",
    category: "HOT_BEVERAGE",
    categoryLabel: "Халуун кофе",
    variants: [
      { size: "S", productName: "Ваниль Латте S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 170 }, { ingredientName: "Ваниль сироп", amount: 15 }]) },
      { size: "M", productName: "Ваниль Латте M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 230 }, { ingredientName: "Ваниль сироп", amount: 20 }]) },
      { size: "L", productName: "Ваниль Латте L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Сүү", amount: 300 }, { ingredientName: "Ваниль сироп", amount: 25 }]) },
    ],
  },
  {
    id: "caramel-macchiato",
    name: "Карамель Маккиато",
    category: "HOT_BEVERAGE",
    categoryLabel: "Халуун кофе",
    variants: [
      { size: "S", productName: "Карамель Маккиато S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 170 }, { ingredientName: "Карамель сироп", amount: 15 }]) },
      { size: "M", productName: "Карамель Маккиато M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 230 }, { ingredientName: "Карамель сироп", amount: 20 }]) },
      { size: "L", productName: "Карамель Маккиато L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Сүү", amount: 300 }, { ingredientName: "Карамель сироп", amount: 25 }]) },
    ],
  },
  {
    id: "mocha",
    name: "Мокка",
    category: "HOT_BEVERAGE",
    categoryLabel: "Халуун кофе",
    variants: [
      { size: "S", productName: "Мокка S", recipe: withCup("S", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 170 }, { ingredientName: "Шоколад соус", amount: 20 }]) },
      { size: "M", productName: "Мокка M", recipe: withCup("M", [{ ingredientName: "Кофены үр (эспрессо)", amount: 18 }, { ingredientName: "Сүү", amount: 230 }, { ingredientName: "Шоколад соус", amount: 25 }]) },
      { size: "L", productName: "Мокка L", recipe: withCup("L", [{ ingredientName: "Кофены үр (эспрессо)", amount: 20 }, { ingredientName: "Сүү", amount: 300 }, { ingredientName: "Шоколад соус", amount: 30 }]) },
    ],
  },
  {
    id: "matcha-latte",
    name: "Матча Латте",
    category: "HOT_BEVERAGE",
    categoryLabel: "Цай",
    variants: [
      { size: "S", productName: "Матча Латте S", recipe: withCup("S", [{ ingredientName: "Матча нунтаг", amount: 3 }, { ingredientName: "Сүү", amount: 180 }, { ingredientName: "Зөгийн бал / чихрийн сироп", amount: 10 }]) },
      { size: "M", productName: "Матча Латте M", recipe: withCup("M", [{ ingredientName: "Матча нунтаг", amount: 4 }, { ingredientName: "Сүү", amount: 240 }, { ingredientName: "Зөгийн бал / чихрийн сироп", amount: 15 }]) },
      { size: "L", productName: "Матча Латте L", recipe: withCup("L", [{ ingredientName: "Матча нунтаг", amount: 5 }, { ingredientName: "Сүү", amount: 300 }, { ingredientName: "Зөгийн бал / чихрийн сироп", amount: 15 }]) },
    ],
  },
  {
    id: "black-tea",
    name: "Хар цай",
    category: "HOT_BEVERAGE",
    categoryLabel: "Цай",
    variants: [
      { size: "S", productName: "Хар цай S", recipe: withCup("S", [{ ingredientName: "Хар цай", amount: 3 }, { ingredientName: "Ус (шүүсэн)", amount: 200 }]) },
      { size: "M", productName: "Хар цай M", recipe: withCup("M", [{ ingredientName: "Хар цай", amount: 4 }, { ingredientName: "Ус (шүүсэн)", amount: 280 }]) },
      { size: "L", productName: "Хар цай L", recipe: withCup("L", [{ ingredientName: "Хар цай", amount: 5 }, { ingredientName: "Ус (шүүсэн)", amount: 360 }]) },
    ],
  },
  {
    id: "green-tea",
    name: "Ногоон цай",
    category: "HOT_BEVERAGE",
    categoryLabel: "Цай",
    variants: [
      { size: "S", productName: "Ногоон цай S", recipe: withCup("S", [{ ingredientName: "Ногоон цай", amount: 3 }, { ingredientName: "Ус (шүүсэн)", amount: 200 }]) },
      { size: "M", productName: "Ногоон цай M", recipe: withCup("M", [{ ingredientName: "Ногоон цай", amount: 4 }, { ingredientName: "Ус (шүүсэн)", amount: 280 }]) },
      { size: "L", productName: "Ногоон цай L", recipe: withCup("L", [{ ingredientName: "Ногоон цай", amount: 5 }, { ingredientName: "Ус (шүүсэн)", amount: 360 }]) },
    ],
  },
  {
    id: "lemon-tea",
    name: "Нимбэгтэй цай",
    category: "HOT_BEVERAGE",
    categoryLabel: "Цай",
    variants: [
      { size: "S", productName: "Нимбэгтэй цай S", recipe: withCup("S", [{ ingredientName: "Хар цай", amount: 3 }, { ingredientName: "Ус (шүүсэн)", amount: 180 }, { ingredientName: "Нимбэг", amount: 20 }, { ingredientName: "Зөгийн бал / чихрийн сироп", amount: 15 }]) },
      { size: "M", productName: "Нимбэгтэй цай M", recipe: withCup("M", [{ ingredientName: "Хар цай", amount: 4 }, { ingredientName: "Ус (шүүсэн)", amount: 250 }, { ingredientName: "Нимбэг", amount: 25 }, { ingredientName: "Зөгийн бал / чихрийн сироп", amount: 20 }]) },
      { size: "L", productName: "Нимбэгтэй цай L", recipe: withCup("L", [{ ingredientName: "Хар цай", amount: 5 }, { ingredientName: "Ус (шүүсэн)", amount: 320 }, { ingredientName: "Нимбэг", amount: 30 }, { ingredientName: "Зөгийн бал / чихрийн сироп", amount: 25 }]) },
    ],
  },
];
