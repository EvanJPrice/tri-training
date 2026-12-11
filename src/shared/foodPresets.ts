// Common foods and meals, found by the Food card's search alongside your own until you've logged them yourself:
// typical servings, with nutrition from USDA values for plain foods and labels for packaged ones (gels, bars).

import type { FoodItem } from './food.ts';

export interface Preset {
  name: string;
  items: FoodItem[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** A food by weight, from its nutrition per 100 g (kcal, protein, carbs, fat). */
const g = (name: string, grams: number, kcal: number, protein: number, carbs: number, fat: number): FoodItem => {
  const k = grams / 100;
  return { name, grams, kcal: Math.round(kcal * k), protein: r1(protein * k), carbs: r1(carbs * k), fat: r1(fat * k) };
};
/** A food by the piece, from its label. */
const each = (name: string, grams: number, kcal: number, protein: number, carbs: number, fat: number): FoodItem => ({ name, grams, kcal, protein, carbs, fat });

// Per 100 g, shared by several presets.
const bread = (slices: number) => g(`Whole wheat bread, ${slices} slice${slices > 1 ? 's' : ''}`, 32 * slices, 252, 12.4, 42.7, 3.5);
const milk = (ml: number) => g('Milk, 2%', ml, 50, 3.3, 4.8, 2);
const oil = (grams: number) => g('Olive oil', grams, 884, 0, 0, 100);
const butter = (grams: number) => g('Butter', grams, 717, 0.9, 0.1, 81);
const chicken = (grams: number) => g('Chicken breast, cooked', grams, 165, 31, 0, 3.6);
const rice = (grams: number) => g('White rice, cooked', grams, 130, 2.7, 28.2, 0.3);
const whey = () => each('Whey protein, 1 scoop', 30, 120, 24, 3, 1.5);

export const PRESETS: Preset[] = [
  // Breakfast
  { name: 'Oatmeal with banana', items: [g('Rolled oats (dry weight)', 60, 379, 13.2, 67.7, 6.5), g('Banana', 118, 89, 1.1, 22.8, 0.3)] },
  { name: 'Oatmeal with milk & berries', items: [g('Rolled oats (dry weight)', 60, 379, 13.2, 67.7, 6.5), milk(240), g('Blueberries', 75, 57, 0.7, 14.5, 0.3)] },
  { name: '2 eggs & toast', items: [g('Eggs, scrambled (2)', 100, 143, 12.6, 0.7, 9.5), butter(5), bread(2), butter(10)] },
  { name: 'Peanut butter toast', items: [bread(2), g('Peanut butter, 2 tbsp', 32, 588, 22.5, 22.3, 51.1)] },
  { name: 'Greek yogurt, granola & berries', items: [g('Greek yogurt, 2%', 170, 73, 9.95, 3.9, 1.9), g('Granola', 30, 471, 10, 64, 20), g('Blueberries', 75, 57, 0.7, 14.5, 0.3)] },
  { name: 'Bagel & cream cheese', items: [g('Plain bagel', 105, 257, 10, 50.5, 1.6), g('Cream cheese', 30, 350, 6.2, 5.5, 34.4)] },
  { name: 'Cereal with milk', items: [g('Breakfast cereal (flakes)', 40, 370, 7, 84, 1), milk(240)] },
  { name: 'Breakfast burrito', items: [each('Breakfast burrito (egg, potato, cheese)', 250, 550, 22, 50, 28)] },
  // Lunch and dinner
  { name: 'Chicken, rice & veg', items: [chicken(150), rice(200), g('Broccoli, steamed', 100, 35, 2.4, 7.2, 0.4), oil(10)] },
  { name: 'Spaghetti bolognese', items: [g('Spaghetti, cooked', 250, 158, 5.8, 30.9, 0.9), g('Bolognese sauce (beef)', 200, 115, 8, 6, 6.5), g('Parmesan', 10, 392, 35.8, 3.2, 25.8)] },
  { name: 'Turkey sandwich', items: [bread(2), g('Turkey, deli sliced', 85, 104, 17, 4, 2), g('Cheddar', 20, 403, 22.9, 1.3, 33.3), g('Mayonnaise', 14, 680, 1, 0.6, 75)] },
  { name: 'Chicken burrito', items: [each('Chicken burrito (rice, beans, cheese, salsa)', 450, 900, 50, 105, 30)] },
  { name: 'Salmon, potatoes & salad', items: [g('Salmon, cooked', 150, 206, 22.1, 0, 12.4), g('Potatoes, boiled', 200, 87, 1.9, 20.1, 0.1), g('Side salad with vinaigrette', 80, 100, 1.3, 4, 9.4)] },
  { name: 'Chicken salad', items: [g('Mixed greens & veg', 150, 20, 1.5, 3.5, 0.2), chicken(120), g('Vinaigrette', 30, 400, 0, 10, 40)] },
  { name: 'Pizza, 2 slices', items: [g('Cheese pizza, 2 slices', 214, 266, 11.4, 33, 9.7)] },
  { name: 'Burger & fries', items: [each('Burger (beef patty, bun, cheese)', 220, 540, 30, 40, 28), g('French fries, medium', 117, 312, 3.4, 41, 14.7)] },
  { name: 'Rice bowl with tofu', items: [rice(250), g('Tofu, firm', 150, 144, 17.3, 2.8, 8.7), g('Stir-fried vegetables', 150, 50, 2, 8, 1.5), g('Soy sauce & oil', 20, 300, 4, 4, 30)] },
  // Snacks
  { name: 'Banana', items: [g('Banana', 118, 89, 1.1, 22.8, 0.3)] },
  { name: 'Apple', items: [g('Apple', 182, 52, 0.3, 13.8, 0.2)] },
  { name: 'Almonds, handful', items: [g('Almonds', 28, 579, 21.2, 21.6, 49.9)] },
  { name: 'Protein bar', items: [each('Protein bar', 60, 210, 20, 22, 7)] },
  { name: 'Protein shake', items: [whey()] },
  { name: 'Protein shake with milk', items: [whey(), milk(240)] },
  { name: 'Greek yogurt', items: [g('Greek yogurt, 2%', 170, 73, 9.95, 3.9, 1.9)] },
  { name: 'Cheese & crackers', items: [g('Cheddar', 30, 403, 22.9, 1.3, 33.3), g('Crackers', 30, 480, 8, 66, 20)] },
  { name: 'Hummus & carrots', items: [g('Hummus', 60, 166, 7.9, 14.3, 9.6), g('Baby carrots', 85, 35, 0.6, 8.2, 0.1)] },
  { name: 'Trail mix', items: [g('Trail mix', 40, 462, 13.8, 44.9, 29.4)] },
  { name: 'Peanut butter toast, 1 slice', items: [bread(1), g('Peanut butter, 1 tbsp', 16, 588, 22.5, 22.3, 51.1)] },
  // Fuel for and after training
  { name: 'Energy gel', items: [each('Energy gel', 32, 100, 0, 25, 0)] },
  { name: 'Sports drink, bottle', items: [each('Sports drink, 750 ml (6% carbs)', 750, 180, 0, 45, 0)] },
  { name: 'Energy chews, pack', items: [each('Energy chews, 1 pack', 60, 200, 0, 48, 0)] },
  { name: 'Energy bar', items: [each('Energy bar', 68, 250, 10, 43, 5)] },
  { name: 'Waffle', items: [each('Energy waffle', 30, 150, 1, 21, 7)] },
  { name: 'Chocolate milk, 500 ml', items: [g('Chocolate milk, 1%', 500, 64, 3.4, 10.4, 1)] },
  { name: 'Recovery shake', items: [whey(), g('Banana', 118, 89, 1.1, 22.8, 0.3), milk(300)] },
  // Drinks
  { name: 'Latte, 12 oz', items: [g('Latte, 2% milk, 12 oz', 355, 42, 2.7, 4.1, 1.6)] },
  { name: 'Oat milk latte, 12 oz', items: [g('Oat milk latte, 12 oz', 355, 50, 0.9, 5.5, 2.9)] },
  { name: 'Coffee with milk', items: [milk(60)] },
  { name: 'Orange juice', items: [g('Orange juice', 250, 45, 0.7, 10.4, 0.2)] },
  { name: 'Beer', items: [g('Beer, 12 oz', 355, 43, 0.5, 3.6, 0)] },
  { name: 'Wine, glass', items: [g('Wine, 5 oz', 150, 83, 0.1, 2.7, 0)] },
  { name: 'Soda, can', items: [g('Soda, 12 oz', 355, 41, 0, 10.6, 0)] },
];
