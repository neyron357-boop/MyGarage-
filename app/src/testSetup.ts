import { TEST_GARAGE } from './testGarage';

// The unit tests' garage (services/newGarage.ts): invented, named as its own settings would be.
(globalThis as { testGarage?: unknown }).testGarage = TEST_GARAGE;
