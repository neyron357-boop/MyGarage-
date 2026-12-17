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
  it('no VIN — no VIN line, and it says what to confirm', () => {
    const text = partsAgentPrompt({ make: 'Nissan', model: 'Patrol' }, [{ name: 'RADIATOR', qty: 1 }]);
    expect(text).not.toContain('VIN:');
    expect(text).toContain('ask for the VIN if it is needed');
  });
});
