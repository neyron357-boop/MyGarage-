import './workerWindow';
import { drawStatement, type StatementView } from './statementPage';

/* A statement drawn off the page (v1.170, pdf/statementOff.ts). */
self.onmessage = (e: MessageEvent<StatementView>) => {
  setInterval(() => self.postMessage({ beat: true }), 1000);
  drawStatement(e.data).then(
    (blob) => self.postMessage({ blob }),
    (err) => self.postMessage({ failed: String(err) }),
  );
};
