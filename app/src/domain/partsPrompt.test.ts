import { describe, expect, it } from 'vitest';
import { partsAgentPrompt } from './partsPrompt';

describe('the AI agent prompt (v1.93)', () => {
  it('says the car, the VIN, the parts, the task and the one PDF', () => {
    const text = partsAgentPrompt({ make: 'Toyota', model: 'Land Cruiser', year: 2019, engine: '4.6L V8', type: 'suv', vin: 'jtmhv05j904123456', built: 'Japan' }, [
      { name: 'FRONT BRAKE PADS', qty: 2, partNumber: '04465-60320' },
      { name: 'TIE ROD END', qty: 1, detail: 'LEFT' },
    ]);
    expect(text).toContain('- Make: Toyota');
    expect(text).toContain('- Model: Land Cruiser');
    expect(text).toContain('- Year: 2019');
    expect(text).toContain('- Body: SUV');
    expect(text).toContain('- VIN: JTMHV05J904123456 (built in Japan)');
    expect(text).toContain('1. FRONT BRAKE PADS — qty 2 (number on the job: 04465-60320)');
    expect(text).toContain('2. TIE ROD END — qty 1 (LEFT)');
    expect(text).toMatch(/electronic parts catalogue \(EPC\)/);
    expect(text).toMatch(/fits this exact VIN/);
    expect(text).toMatch(/exploded diagram/);
    expect(text).toMatch(/real photo/);
    expect(text).toMatch(/one PDF in English for the mechanic/);
    expect(text).not.toMatch(/undefined/);
  });
  it('v1.98 (note #89): up to ten real shops nearest to the garage, their contacts', () => {
    const text = partsAgentPrompt({ make: 'Toyota', model: 'Hilux' }, [{ name: 'RADIATOR', qty: 1 }], { address: 'Al Qusais Industrial Area 4, Dubai', map: 'https://www.google.com/maps/search/?api=1&query=25.1,55.3' });
    expect(text).toContain('- Location: Al Qusais Industrial Area 4, Dubai');
    expect(text).toContain('- Map: https://www.google.com/maps/search/?api=1&query=25.1,55.3');
    expect(text).toMatch(/up to 10 real shops nearest to the garage/);
    expect(text).toMatch(/phone and WhatsApp number/);
    expect(text).toMatch(/never invent a name or a number/);
    // v1.107 («контакты — не в PDF, а в тексте»): in the reply's words, never a page of the PDF
    expect(text).toContain('RESULT 2 — the nearest shops, as plain text in your reply (NOT in the PDF');
    expect(text).toMatch(/PDF[^]*no shops or contacts[^]*RESULT 2[^]*\+971[^]*easy to tap and copy/);
    expect(text).not.toMatch(/Last page/);
    expect(text).not.toMatch(/undefined/);
    // the garage's place not set — Dubai all the same, no map line
    const bare = partsAgentPrompt({ make: 'Toyota' }, [{ name: 'RADIATOR', qty: 1 }]);
    expect(bare).toContain('- Location: Dubai, UAE');
    expect(bare).not.toContain('- Map:');
  });
  it('no VIN — no VIN line, and it says what to confirm', () => {
    const text = partsAgentPrompt({ make: 'Nissan', model: 'Patrol' }, [{ name: 'RADIATOR', qty: 1 }]);
    expect(text).not.toContain('VIN:');
    expect(text).toContain('ask for the VIN if it is needed');
  });
});
