export type Amount = { amount: number | null; amountMax: number | null };
export type Measurement = Amount & { unit: string | null; description: string };
export const recipeUnits: string[];
export function ingredientKey(value: string): string;
export function parseAmount(input: string): Amount | null;
export function parseIngredientLine(line: string): Measurement | null;
export function inferServings(lines: { kind: string; text: string }[]): number | null;
export function formatAmount(amount: number | null, amountMax: number | null, ratio?: number): string;
export function formatIngredient(value: Measurement, ratio?: number): string;
