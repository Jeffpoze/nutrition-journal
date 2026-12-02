const { fold } = require('./foodSearch');

const foods = new Map([
  ['chicken', 'chicken'], ['chicken breast', 'chicken breast'], ['chicken meat', 'chicken'],
  ['grilled chicken', 'grilled chicken'], ['fried chicken', 'fried chicken'], ['beef', 'beef'],
  ['steak', 'steak'], ['salmon', 'salmon'], ['tilapia', 'tilapia'], ['fish fillet', 'fish fillet'],
  ['rice', 'rice'], ['cooked rice', 'cooked rice'], ['fried rice', 'fried rice'], ['pasta', 'pasta'],
  ['spaghetti', 'spaghetti'], ['broccoli', 'broccoli'], ['spinach', 'spinach'], ['carrot', 'carrot'],
  ['carrots', 'carrot'], ['potato', 'potato'], ['french fries', 'french fries'], ['avocado', 'avocado'],
  ['egg', 'egg'], ['eggs', 'egg'], ['fried egg', 'fried egg'], ['omelette', 'omelette'],
  ['banana', 'banana'], ['apple', 'apple'], ['strawberry', 'strawberry'], ['yogurt', 'yogurt'],
  ['sandwich', 'sandwich'], ['hamburger', 'hamburger'], ['salad', 'salad'], ['pizza', 'pizza'],
  ['tofu', 'tofu'], ['lentils', 'lentils'], ['bread', 'bread'], ['cucumber', 'cucumber'],
]);

function mealSuggestions(labels) {
  const mapped = [...new Set(labels.map((label) => foods.get(fold(label).replace(/[_-]+/g, ' ').trim())).filter(Boolean))];
  return mapped.filter((name) => !mapped.some((other) => other !== name && other.split(' ').includes(name))).slice(0, 6);
}

module.exports = { mealSuggestions };
