const { fold } = require('./foodSearch');

const words = (value) => fold(value).replace(/[^a-z0-9]+/g, ' ').trim();

function ingredientCondition(name) {
  const text = words(name);
  const storage = /\b(frozen|surgeles?|congeles?)\b/.test(text) ? 'Frozen' : 'Fresh';
  return { storage, cooked: nutritionState(text) === 'cooked' };
}

function nutritionState(name) {
  const text = words(name);
  if (/\b(raw|uncooked|unprepared|partially cooked|not (?:fully )?cooked|not ready to eat|needs cooking|cru(?:e|s|es)?)\b/.test(text)) return 'raw';
  if (/\b(cooked|roasted|grilled|broiled|baked|fried|boiled|steamed|canned|ready to eat)\b/.test(text)) return 'cooked';
  return null;
}

function foodType(name) {
  const text = words(name);
  // The timed presets are for plain individual pieces.
  if (/\b(breaded|battered|stuffed|stuffing|bone in|with bone|bone and|whole chicken|whole fish|strips|tenders|nuggets)\b/.test(text)) return null;
  if (/\b(chicken breasts?|breasts? chicken|chicken broilers or fryers breasts?|poitrines? de poulet)\b/.test(text)) return 'chicken breast';
  if (/\btilapia\b/.test(text)) return 'tilapia';
  if (/\b(beef (patty|patties|burgers?)|ground beef|beef ground)\b/.test(text)) return 'beef patty';
  if (/\b(broccoli|brocoli)\b/.test(text)) return 'broccoli';
  return null;
}

function internalTemp(name) {
  const text = words(name);
  // Health Canada safe internal cooking temperatures: canada.ca/foodsafety
  if (/\b(whole chicken|chicken whole|whole turkey|turkey whole)\b/.test(text)) return '82°C (180°F)';
  if (/\b(chicken|poulet|turkey|eggs?|shrimp)\b/.test(text)) return '74°C (165°F)';
  if (/\b(ground beef|beef ground|beef patties|beef patty|beef burgers?|pork)\b/.test(text)) return '71°C (160°F)';
  if (/\b(tilapia|salmon|cod|fish|tuna|trout)\b/.test(text)) return '70°C (158°F)';
  return null;
}

// Starting times are based on Midea's chicken guide, the air-fried tilapia recipe on Samsung Food,
// Little Sunny Kitchen's patty chart and Well Plated's broccoli recipe. Use the food temperature
// rather than the timer to finish meat and fish, especially with thicker pieces.
function airFryerPlan(type, frozen) {
  switch (type) {
    case 'chicken breast':
      return frozen ? {
        setting: '360°F (180°C) · set an 18-minute timer',
        steps: [
          'Place separated boneless breasts in a single layer straight from frozen.',
          'At 5 minutes, add any paprika, garlic powder, or pepper you have on both sides. Return them to the basket.',
          'At 9 minutes, flip the breasts. Check the thickest part at 18 minutes. If needed, add 2 minutes and recheck until it reaches 74°C (165°F).',
          'Rest 5 minutes before slicing.',
        ],
      } : {
        setting: '375°F (190°C) · set a 10-minute timer',
        steps: [
          'Pat boneless breasts dry. Aim for even thickness. Season both sides with available paprika, garlic powder, or pepper before cooking.',
          'Arrange in a single layer. Flip at 5 minutes. At 10 minutes check the thickest part, earlier for thin cutlets. Add 2 minutes at a time until it reaches 74°C (165°F).',
          'Rest 5 minutes before slicing.',
        ],
      };
    case 'tilapia':
      return frozen ? {
        setting: '400°F (200°C) · set a 7-minute timer',
        steps: [
          'Take the fillets out of any packaging. Arrange the separate frozen fillets in one layer and season the exposed side with any lemon pepper or garlic powder you have.',
          'After 3–4 minutes, flip carefully and season the other side. At 7 minutes, check the thickest part. Add 1–2 minutes at a time until it reaches 70°C (158°F).',
        ],
      } : {
        setting: '400°F (200°C) · set a 6-minute timer',
        steps: [
          'Pat fresh or thawed fillets dry. Add any lemon pepper or garlic powder you have and lay the fillets flat with space between them.',
          'Turn carefully after about 3 minutes. At 6 minutes, check the thickest part. Add 1–2 minutes at a time until it reaches 70°C (158°F).',
        ],
      };
    case 'beef patty':
      return frozen ? {
        setting: '375°F (190°C) · set a 12-minute timer',
        steps: [
          'Lay separate patties flat in one layer. At 6 minutes, flip and season with any pepper or garlic powder you have.',
          'At 12 minutes, insert a thermometer through the side into the centre. Add 2 minutes at a time until it reaches 71°C (160°F).',
        ],
      } : {
        setting: '375°F (190°C) · set an 8-minute timer',
        steps: [
          'Use patties about 1 inch thick if shaping them yourself. Season and arrange them in a single layer.',
          'Flip after 4 minutes. At 8 minutes, insert a thermometer through the side into the centre. Add 2 minutes at a time until it reaches 71°C (160°F).',
        ],
      };
    case 'broccoli':
      return frozen ? {
        setting: '400°F (200°C) · start with 5 minutes',
        steps: [
          'Spread frozen florets in one layer. At 5 minutes, toss with any garlic powder or pepper you have.',
          'Air fry another 6–10 minutes, shaking the basket halfway through. Follow any package cooking directions and cook until hot and tender throughout.',
        ],
      } : {
        setting: '400°F (200°C) · set an 8-minute timer',
        steps: [
          'Wash, dry and cut the broccoli into bite-size florets. Season before cooking, then spread in a single layer.',
          'Shake the basket at 4 minutes. Check at 8 minutes and add up to 4 minutes for larger florets or more browning.',
        ],
      };
    default:
      return null;
  }
}

function cookIngredient(item, method) {
  if (item.food.directions) return [`${item.name} · Confirmed package directions`, item.food.directions,
    'Use the cooking method and starting state printed on the package.'];
  const name = [item.name, item.food.name].join(' ');
  const defaultCondition = ingredientCondition(item.name);
  const frozen = (item.storage ?? defaultCondition.storage) === 'Frozen';
  const cooked = item.cooked ?? defaultCondition.cooked;
  const type = foodType(name);
  const target = internalTemp(name);
  if (cooked) {
    if (frozen && target) return [`Reheat ${item.name} from frozen according to its label. Check the centre reaches 74°C (165°F).`];
    if (frozen) return [`Prepare ${item.name} from frozen using its package directions.`];
    if (target) return [`Slice or portion ${item.name}. If the label says ready to eat, you can add it cold after the other ingredients are cooked. To serve it hot, use the package reheating directions.`];
    return [];
  }

  if (method === 'Air fryer') {
    const plan = airFryerPlan(type, frozen);
    if (plan) return [`${item.name} · Air Fry · ${plan.setting}. Preheat if your model calls for it.`, ...plan.steps];
  }
  if (item.role === 'protein') return [
    `Cook ${item.name}${frozen ? ' from frozen only if its package gives that option' : ''} following its package directions${target ? `. Check the centre reaches ${target}` : ''}.`,
  ];
  if (item.role === 'base' || (frozen && ['vegetable', 'fruit'].includes(item.role))) {
    return [`Prepare ${item.name} according to its package directions.`];
  }
  if (item.role === 'vegetable' || item.role === 'fruit') return [`Wash and cut ${item.name} before adding it.`];
  return [];
}

function cookingSteps(items, method, servings) {
  const steps = items.flatMap((item) => cookIngredient(item, method));
  if (method === 'Air fryer' && items.filter((item) => !item.cooked && !item.food.directions && foodType([item.name, item.food.name].join(' '))).length > 1) {
    steps.unshift('Cook the air-fryer ingredients separately so each gets its own temperature and timer.');
  }
  if (method === 'Air fryer' && servings > 1) steps.unshift('Cook in batches if needed to keep a single layer.');
  if (items.length > 1) steps.push(servings > 1 ? 'Assemble the finished ingredients and divide into equal servings.' : 'Assemble the finished ingredients for one serving.');
  return steps.length ? steps : ['Measure the listed portion and serve.'];
}

module.exports = { ingredientCondition, nutritionState, cookingSteps };
