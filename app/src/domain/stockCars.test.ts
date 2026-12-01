import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CAR_CATALOG } from './carCatalog';
import { STOCK_CAR_FILES } from './stockCarIndex';
import { catalogueCar, stockCarFile } from './stockCars';

describe('the catalogue car of a car as written', () => {
  it('takes the catalogue spelling', () => {
    expect(catalogueCar('toyota', 'land cruiser')).toEqual({ make: 'Toyota', model: 'Land Cruiser' });
    expect(catalogueCar('Mazda', 'CX5')).toEqual({ make: 'Mazda', model: 'CX-5' });
    expect(catalogueCar('Lexus', 'LX570')).toEqual({ make: 'Lexus', model: 'LX 570' });
  });

  it('the longest model the name begins with, whole words', () => {
    expect(catalogueCar('Toyota', 'Land Cruiser 300 GXR')).toEqual({ make: 'Toyota', model: 'Land Cruiser' });
    expect(catalogueCar('Toyota', 'Landcruiser 200')).toEqual({ make: 'Toyota', model: 'Land Cruiser' });
    expect(catalogueCar('Toyota', 'Land Cruiser Prado TXL')).toEqual({ make: 'Toyota', model: 'Land Cruiser Prado' });
    expect(catalogueCar('Lexus', 'LX 570 Sport')).toEqual({ make: 'Lexus', model: 'LX 570' });
    expect(catalogueCar('Nissan', 'Patrol LE Platinum')).toEqual({ make: 'Nissan', model: 'Patrol' });
    // Not a word's beginning: «Land» is no model, «M340i» is not the M3.
    expect(catalogueCar('Toyota', 'Land')).toBeUndefined();
    expect(catalogueCar('BMW', 'M340i')).toEqual({ make: 'BMW', model: '3 Series' });
  });

  it('makes and models the way people write them', () => {
    expect(catalogueCar('Mercedes', 'C200')).toEqual({ make: 'Mercedes-Benz', model: 'C-Class' });
    expect(catalogueCar('Benz', 'S 580')).toEqual({ make: 'Mercedes-Benz', model: 'S-Class' });
    expect(catalogueCar('Mercedes-Benz', 'GLE 450')).toEqual({ make: 'Mercedes-Benz', model: 'GLE' });
    expect(catalogueCar('BMW', '530i')).toEqual({ make: 'BMW', model: '5 Series' });
    expect(catalogueCar('VW', 'Tiguan')).toEqual({ make: 'Volkswagen', model: 'Tiguan' });
    expect(catalogueCar('Chevy', 'Tahoe LT')).toEqual({ make: 'Chevrolet', model: 'Tahoe' });
    expect(catalogueCar('Toyota', 'Prado')).toEqual({ make: 'Toyota', model: 'Land Cruiser Prado' });
    expect(catalogueCar('Range Rover', 'Sport')).toEqual({ make: 'Land Rover', model: 'Range Rover Sport' });
  });

  it('nothing for what the catalogue does not know', () => {
    expect(catalogueCar('', 'Camry')).toBeUndefined();
    expect(catalogueCar('Toyota', '')).toBeUndefined();
    expect(catalogueCar('Daewoo', 'Nexia')).toBeUndefined();
    expect(catalogueCar('Toyota', 'Pickup')).toBeUndefined();
  });
});

describe('the reference photos', () => {
  it('every photo named is in public/cars, every name is the catalogue’s', () => {
    const dir = join(__dirname, '..', '..', 'public', 'cars');
    for (const [k, file] of Object.entries(STOCK_CAR_FILES)) {
      const [make, model] = k.split('|');
      expect(CAR_CATALOG[make], k).toContain(model);
      expect(existsSync(join(dir, `${file}.jpg`)), file).toBe(true);
    }
  });

  it('the common cars have one', () => {
    for (const [make, model] of [
      ['Toyota', 'Land Cruiser'],
      ['Toyota', 'Camry'],
      ['Nissan', 'Patrol'],
      ['Nissan', 'Sunny'],
      ['Mitsubishi', 'Pajero'],
      ['Hyundai', 'Tucson'],
      ['Lexus', 'LX'],
      ['Ford', 'Explorer'],
    ])
      expect(stockCarFile(make, model), `${make} ${model}`).toBeTruthy();
    // A trim of a model — the model's photo.
    expect(stockCarFile('Toyota', 'Land Cruiser 300 GXR')).toBe(stockCarFile('Toyota', 'Land Cruiser'));
    expect(stockCarFile('Daewoo', 'Nexia')).toBeUndefined();
  });
});
