/* Made-up scanner sessions for e2e/v1135.cjs: several days, a plate or none, a job or none, one car scanned twice. */
module.exports = async (page) =>
  page.evaluate(async () => {
    const { db } = await import('/src/db/db.ts');
    const { ensureSeed } = await import('/src/services/seed.ts');
    const { checkIn } = await import('/src/services/orders.ts');
    const { settleScanDiags } = await import('/src/services/scanDiags.ts');
    await ensureSeed();
    const now = Date.now();
    const H = 3_600_000;
    const at = (ms) => new Date(ms).toISOString();
    const units = [
      { id: 1, name: 'Engine Control Module (ECM)', nameId: 'ECM' },
      { id: 2, name: 'Anti-lock Braking System (ABS)', nameId: 'ABS' },
      { id: 3, name: 'Body Control Module (BCM)', nameId: 'BCM' },
    ];
    const word = ['Random misfire detected', 'System too lean', 'Wheel speed sensor FL', 'Catalyst efficiency below threshold'];
    const code = ['P0300', 'P0171', 'C1104', 'P0420', 'B1000', 'U0100'];
    // VINs made up: no real car has them
    const cars = [
      ['CHEVROLET', 'TRAVERSE', '2020', '1M8GDM9AXKP042788', 7, 21, true],
      ['NISSAN', 'ALTIMA sedan', '2016', '1M8GDM9A1KP042789', 0, 20, true],
      ['TOYOTA', 'LAND CRUISER', '2019', '1M8GDM9A8KP042790', 34, 27, true],
      ['MERCEDES-BENZ', 'C-CLASS', '2018 - 2020', '1M8GDM9AXKP042791', 2, 46, false],
      ['LEXUS', 'LX570', '2015', '1M8GDM9A1KP042792', 1, 49, true],
      ['BMW', 'X5', '2021', '1M8GDM9A3KP042793', 12, 51, false],
      ['HYUNDAI', 'ELANTRA', '2017', null, 3, 74, false],
      ['CHEVROLET', 'TRAVERSE', '2020', '1M8GDM9AXKP042788', 9, 77, true],
      ['FORD', 'EXPLORER', '2014', '1M8GDM9A7KP042795', 0, 98, false],
      ['LAND ROVER', 'NEW RANGE ROVER', '2016', '1M8GDM9A9KP042796', 21, 101, true],
      ['KIA', 'SPORTAGE', '2022', '1M8GDM9A0KP042797', 5, 150, false],
      ['HONDA', 'CIVIC', '2013', '1M8GDM9A2KP042798', 4, 170, false],
    ];
    let k = 0;
    const seen = new Set();
    for (const [make, model, year, vin, , , job] of cars) {
      if (!job || seen.has(vin)) continue;
      seen.add(vin);
      const nice = { CHEVROLET: 'Chevrolet', NISSAN: 'Nissan', TOYOTA: 'Toyota', LEXUS: 'Lexus', 'LAND ROVER': 'Land Rover' }[make];
      await checkIn({ plate: { emirate: 'DXB', code: 'Q', number: String(31040 + k++) }, make: nice, model, year: parseInt(year, 10), name: `Scan Test ${k}`, phone: '', docLanguage: 'en', complaint: 'Check engine', arrivedNow: true, vin });
    }
    await db.scanDiags.bulkPut(
      cars.map(([make, model, year, vin, n, h], i) => ({
        id: `sd_e2e_${i}`, key: `sn:e2e:${i}`, hash: String(i).padStart(2, '0').repeat(32), vid: 9000 - i, sn: 'E2E', startedRaw: at(now - h * H), startedAt: at(now - h * H),
        receivedAt: at(now - h * H + 60_000), firstReceivedAt: at(now - h * H + 60_000), vin,
        vehicle: { make, model, year, mileage: '120500' }, vinInfo: null, systems: units,
        dtcs: Array.from({ length: n }, (_, j) => ({ id: i * 100 + j, systemId: 1 + (j % 3), code: code[j % 6].slice(0, 3) + String(10 + j), description: word[j % 4], status: j % 3 ? 'History' : 'CRNT' })),
        scannerName: 'LAUNCH Test',
      })),
    );
    await db.scanners.put({ id: 'dev_e2e', name: 'LAUNCH Test', lastSeenAt: at(now - 23 * H), pending: 0 });
    await settleScanDiags();
  });
