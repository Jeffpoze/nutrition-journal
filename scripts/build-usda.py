"""Builds src/data/usda.json from USDA FoodData Central SR Legacy (April 2018) CSV export.

Source: https://fdc.nal.usda.gov/download-datasets (SR Legacy, CSV)
Licence: public domain (CC0 1.0). The app credits USDA FoodData Central in Settings.

Usage: python3 scripts/build-usda.py /path/to/FoodData_Central_sr_legacy_food_csv_2018-04
Same shape as cnf.json: [id, name, '', kcal, protein, carbs, fat, fibre, [[label, '', grams], ...]] per 100 g.
"""
import csv
import json
import pathlib
import sys

NUTRIENTS = {1008: 0, 1003: 1, 1005: 2, 1004: 3, 1079: 4}  # kcal, protein, carbs, fat, total dietary fibre
MAX_SERVINGS = 6


def rows(folder, name):
    with open(folder / name, encoding='utf-8', newline='') as handle:
        yield from csv.DictReader(handle)


def number(text):
    value = round(float(text), 2)
    return int(value) if value == int(value) else value


def main(folder):
    folder = pathlib.Path(folder)
    units = {row['id']: row['name'] for row in rows(folder, 'measure_unit.csv')}
    values = {}
    for row in rows(folder, 'food_nutrient.csv'):
        slot = NUTRIENTS.get(int(row['nutrient_id']))
        if slot is not None and row['amount'] != '':
            values.setdefault(row['fdc_id'], [None] * 5)[slot] = number(row['amount'])
    servings = {}
    for row in rows(folder, 'food_portion.csv'):
        grams = float(row['gram_weight'] or 0)
        if grams <= 0:
            continue
        unit = units.get(row['measure_unit_id'], '')
        parts = [row['amount'].rstrip('0').rstrip('.') if '.' in row['amount'] else row['amount'],
                 '' if unit in ('undetermined', '') else unit, row['modifier'] or row['portion_description']]
        label = ' '.join(part for part in parts if part).strip()
        if label:
            servings.setdefault(row['fdc_id'], []).append([label, '', number(grams)])
    foods = []
    for row in rows(folder, 'food.csv'):
        nutrients = values.get(row['fdc_id'], [None] * 5)
        if nutrients[0] is None:
            continue
        options = sorted(servings.get(row['fdc_id'], []), key=lambda serving: any(
            word in serving[0].lower() for word in ('cup', 'tbsp', 'tsp', 'fl oz', 'oz')))
        foods.append([int(row['fdc_id']), row['description'].strip(), '', *nutrients, options[:MAX_SERVINGS]])
    foods.sort(key=lambda food: food[1].lower())
    target = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'data' / 'usda.json'
    target.write_text(json.dumps({'source': 'USDA FoodData Central, SR Legacy (2018)', 'licence': 'CC0 1.0 (public domain)',
                                  'foods': foods}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(foods)} foods written to {target} ({target.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main(sys.argv[1])
