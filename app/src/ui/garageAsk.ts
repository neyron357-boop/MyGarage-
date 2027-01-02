/*
 * A paper needs the garage's name and there is none (`err.garageName`): `useAction` asks for it and does the thing again. The sheet is
 * features/start/GarageNameAsk.tsx; where it is not on the page, the error is said in words.
 */
type Answer = (named: boolean) => void;
let open: ((answer: Answer) => void) | undefined;

export function setGarageAsk(fn: typeof open): void {
  open = fn;
}

/** True once the name is kept. */
export const askGarageName = (): Promise<boolean> => (open ? new Promise((done) => open!(done)) : Promise.resolve(false));
