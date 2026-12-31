const fractions = new Map([
  ["¼", 1 / 4], ["½", 1 / 2], ["¾", 3 / 4], ["⅓", 1 / 3], ["⅔", 2 / 3],
  ["⅛", 1 / 8], ["⅜", 3 / 8], ["⅝", 5 / 8], ["⅞", 7 / 8],
  ["⅕", 1 / 5], ["⅖", 2 / 5], ["⅗", 3 / 5], ["⅘", 4 / 5],
  ["⅙", 1 / 6], ["⅚", 5 / 6], ["⅐", 1 / 7], ["⅑", 1 / 9], ["⅒", 1 / 10],
]);

const units = new Map([
  ["g", ["g", "gram", "grams"]],
  ["kg", ["kg", "kilogram", "kilograms", "kgs"]],
  ["ml", ["ml", "milliliter", "milliliters", "millilitre", "millilitres"]],
  ["l", ["l", "liter", "liters", "litre", "litres"]],
  ["tsp", ["tsp", "tsps", "teaspoon", "teaspoons"]],
  ["tbsp", ["tbsp", "tbsps", "tbs", "tablespoon", "tablespoons"]],
  ["cup", ["cup", "cups"]],
  ["oz", ["oz", "ounce", "ounces"]],
  ["lb", ["lb", "lbs", "pound", "pounds"]],
  ["clove", ["clove", "cloves"]],
  ["pinch", ["pinch", "pinches"]],
  ["can", ["can", "cans"]],
  ["handful", ["handful", "handfuls"]],
  ["bunch", ["bunch", "bunches"]],
  ["slice", ["slice", "slices"]],
  ["sheet", ["sheet", "sheets"]],
  ["package", ["package", "packages", "packet", "packets"]],
  ["block", ["block", "blocks"]],
  ["sprig", ["sprig", "sprigs"]],
  ["head", ["head", "heads"]],
  ["piece", ["piece", "pieces"]],
  ["inch", ["inch", "inches"]],
  ["stalk", ["stalk", "stalks"]],
]);

export const recipeUnits = [...units.keys()];
const unitBySpelling = new Map([...units].flatMap(([key, spellings]) => spellings.map(spelling => [spelling, key])));
const unitPattern = new RegExp("^(" + [...unitBySpelling.keys()].sort((a, b) => b.length - a.length).join("|") + ")\\.?(?=\\s|$)\\s*", "iu");

const numberPattern = "(?:\\d+\\s+\\d+\\s*[/⁄]\\s*\\d+|\\d+\\s*[/⁄]\\s*\\d+|\\d*\\s*[¼½¾⅐-⅞]|\\d+(?:\\.\\d+)?|\\.\\d+)";
const rangePattern = numberPattern + "(?:\\s*(?:[-–—]|\\bto\\b)\\s*" + numberPattern + ")?";
const ingredientPrefix = new RegExp("^(" + rangePattern + ")(?=\\s|[a-z])\\s*", "iu");

export const ingredientKey = value => value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
const decimalFormat = new Intl.NumberFormat("en", { useGrouping: false, maximumSignificantDigits: 6 });

function numberValue(text) {
  const unicode = /^(\d*)\s*([¼½¾⅐-⅞])$/u.exec(text);
  if (unicode) return Number(unicode[1]) + fractions.get(unicode[2]);
  const fraction = /^(?:(\d+)\s+)?(\d+)\s*[/⁄]\s*(\d+)$/u.exec(text);
  if (fraction) return Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3]);
  return /^\d+(?:\.\d+)?$|^\.\d+$/u.test(text) ? Number(text) : NaN;
}

export function parseAmount(input) {
  const text = input.trim();
  if (!text) return { amount: null, amountMax: null };
  const [lower, upper, ...extra] = text.split(/\s*(?:[-–—]|\bto\b)\s*/iu);
  const amount = numberValue(lower);
  const amountMax = upper === undefined ? null : numberValue(upper);
  const valid = value => Number.isFinite(value) && value > 0 && value <= 1_000_000;
  if (extra.length || !valid(amount) || (amountMax !== null && (!valid(amountMax) || amountMax < amount))) return null;
  return { amount, amountMax: amountMax === amount ? null : amountMax };
}

export function parseIngredientLine(line) {
  const prefix = ingredientPrefix.exec(line);
  if (!prefix) return null;
  const amounts = parseAmount(prefix[1]);
  if (!amounts || amounts.amount === null) return null;

  let remaining = line.slice(prefix[0].length);
  const unitMatch = unitPattern.exec(remaining);
  if (unitMatch) remaining = remaining.slice(unitMatch[0].length).replace(/^of\s+/iu, "");
  // Leave attached unknown units, sizes and compound amounts for manual review.
  if ((!unitMatch && !/\s$/u.test(prefix[0])) || !/^\p{L}/u.test(remaining)) return null;
  if (/^(?:or|and|plus|to|x)\s+(?:\d|[¼½¾⅐-⅞])/iu.test(remaining)) return null;
  return { ...amounts, unit: unitMatch ? unitBySpelling.get(unitMatch[1].toLowerCase()) : null, description: remaining };
}

export function inferServings(lines) {
  for (const line of lines) {
    if (line.kind === "step") continue;
    const text = line.text.trim().replace(/^\((.*)\)$/u, "$1").replace(/[.:]$/u, "");
    const match = /^(?:serves\s+(\d+)|(?:makes\s+)?(\d+)\s+servings)$/iu.exec(text);
    if (match && Number(match[1] ?? match[2]) <= 999 && Number(match[1] ?? match[2]) >= 1) return Number(match[1] ?? match[2]);
  }
  return null;
}

function formatNumber(value) {
  const whole = Math.floor(value);
  for (const [symbol, fraction] of fractions) {
    if (Math.abs(value - whole - fraction) < 1e-7) return whole ? whole + " " + symbol : symbol;
  }
  return decimalFormat.format(value);
}

export function formatAmount(amount, amountMax, ratio = 1) {
  if (amount === null) return "";
  const lower = formatNumber(amount * ratio);
  return amountMax === null ? lower : lower + "–" + formatNumber(amountMax * ratio);
}

export function formatIngredient({ amount, amountMax, unit, description }, ratio = 1) {
  let label = unit;
  const scaled = (amountMax ?? amount ?? 1) * ratio;
  if (unit && scaled > 1 && !["g", "kg", "ml", "l", "tsp", "tbsp", "oz", "lb"].includes(unit)) {
    label = ["pinch", "bunch", "inch"].includes(unit) ? unit + "es" : unit + "s";
  }
  return [formatAmount(amount, amountMax, ratio), label, description].filter(Boolean).join(" ");
}

const quantity = /^(?:about\s+|approx\.?\s+|~\s*)?(?:\d+\/\d+|\d+(?:[.,]\d+)?|[¼-¾⅐-⅞])+(?:(?:\s*(?:[–—-]|to)\s*|\s+)(?:\d+\/\d+|\d+(?:[.,]\d+)?|[¼-¾⅐-⅞])+)?\s*/iu;
const measurement = /^(?:(?:cups?|tablespoons?|teaspoons?|tbsp?s?|tsps?|ounces?|oz|pounds?|lbs?|kilograms?|kg|grams?|g|ml|liters?|litres?|cloves?|pinch(?:es)?|handfuls?|cans?|packages?|bags?|blocks?|bunch(?:es)?|heads?|pieces?|sheets?|slices?)(?:\s+of)?\.?(?=\s|$)\s*)+/iu;
const leadingDetail = /^(?:(?:very|small|medium|large|extra-large|freshly|finely|roughly|thinly|chopped|minced|grated|ground)\s+)+/iu;
const aliases = new Map([
  ["carrots", "carrot"], ["eggs", "egg"], ["lemons", "lemon"], ["limes", "lime"],
  ["onions", "onion"], ["shallots", "shallot"], ["potatoes", "potato"],
  ["tomatoes", "tomato"], ["cucumbers", "cucumber"], ["scallions", "scallion"],
  ["spring onion", "scallion"], ["spring onions", "scallion"], ["green onions", "scallion"],
  ["bell peppers", "bell pepper"], ["garlic cloves", "garlic"], ["garlic clove", "garlic"],
  ["extra virgin olive oil", "olive oil"], ["extra-virgin olive oil", "olive oil"],
  ["kosher salt", "salt"], ["sea salt", "salt"], ["table salt", "salt"],
]);

export function ingredientName(line) {
  const name = line.toLowerCase()
    .replace(quantity, "")
    .replace(/^\([^)]*\)\s*/u, "")
    .replace(measurement, "")
    .replace(leadingDetail, "")
    .replace(measurement, "")
    .split(/[,;(]|\s+(?:for serving|to taste|as needed|of your choice)\b/u, 1)[0]
    .replace(/^(?:(?:zest|juice) (?:and (?:zest|juice) )?of\s+)/u, "")
    .replace(quantity, "")
    .replace(/\s+/gu, " ")
    .trim().replace(/[.:]+$/u, "");
  if (!/^\p{L}/u.test(name) || name.length > 80) return null;
  return ingredientKey(aliases.get(name) ?? name);
}
