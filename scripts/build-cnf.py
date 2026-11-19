"""Builds src/data/cnf.json from Health Canada's Canadian Nutrient File (CNF 2015) CSV export.

Source: https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/nutrient-data/canadian-nutrient-file-2015-download-files.html
Licence: Open Government Licence - Canada (attribution required; shown in the app's Settings).

Usage: python3 scripts/build-cnf.py /path/to/unzipped/cnf-csv-folder
Each food is [id, english name, french name, kcal, protein, carbs, fat, fibre, servings], with
nutrients per 100 g (null when CNF has no value) and servings as [[english, french, grams], ...].
"""
import csv
import json
import pathlib
import sys

NUTRIENTS = {208: 0, 203: 1, 205: 2, 204: 3, 291: 4}  # kcal, protein, carbs, fat, total dietary fibre
MAX_SERVINGS = 6


def rows(folder, name):
    with open(folder / name, encoding='latin-1', newline='') as handle:
        yield from csv.DictReader(handle)


def number(text):
    value = round(float(text), 2)
    return int(value) if value == int(value) else value


def main(folder):
    folder = pathlib.Path(folder)
    measures = {int(row['MeasureID']): (row['MeasureDescription'].strip(), row['MeasureDescriptionF'].strip())
                for row in rows(folder, 'MEASURE NAME.csv') if row['MeasureID']}
    values = {}
    for row in rows(folder, 'NUTRIENT AMOUNT.csv'):
        slot = NUTRIENTS.get(int(row['NutrientID']))
        if slot is not None and row['NutrientValue'] != '':
            values.setdefault(int(row['FoodID']), [None] * 5)[slot] = number(row['NutrientValue'])
    servings = {}
    for row in rows(folder, 'CONVERSION FACTOR.csv'):
        measure = measures.get(int(row['MeasureID']))
        grams = float(row['ConversionFactorValue']) * 100
        # Skip the plain "100 g" measure: the serving screen always offers grams.
        if measure and grams > 0 and measure[0].lower() not in ('100g', '100 g'):
            servings.setdefault(int(row['FoodID']), []).append([measure[0], measure[1], number(grams)])
    foods = []
    for row in rows(folder, 'FOOD NAME.csv'):
        food_id = int(row['FoodID'])
        nutrients = values.get(food_id, [None] * 5)
        if nutrients[0] is None:
            continue
        # Pieces and sizes ("1 medium") are faster to pick than volumes, so they come first.
        options = sorted(servings.get(food_id, []), key=lambda serving: 'ml' in serving[0].lower())
        foods.append([food_id, row['FoodDescription'].strip(), row['FoodDescriptionF'].strip(), *nutrients,
                      options[:MAX_SERVINGS]])
    foods.sort(key=lambda food: food[1].lower())
    target = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'data' / 'cnf.json'
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps({'source': 'Canadian Nutrient File 2015, Health Canada', 'licence': 'Open Government Licence - Canada',
                                  'foods': foods}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(foods)} foods written to {target} ({target.stat().st_size // 1024} KB)')


if __name__ == '__main__':
    main(sys.argv[1])
