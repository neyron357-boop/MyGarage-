import type { ReactNode } from 'react';
import type { SignName } from '../looks';

/* The signs of the owner's app (v1.112): one hand — a 24 grid, a round 1.8 line; the place he is in — filled. */

const svg = (d: ReactNode, size = 24, w = 1.8) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);
const HOME = 'M4 10.8 12 4.2l8 6.6V19a1.5 1.5 0 0 1-1.5 1.5H15V15H9v5.5H5.5A1.5 1.5 0 0 1 4 19z';
const DOC = 'M7 3.5h6.8L18.5 8.2V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z';

export const Sign = {
  back: svg(<path d="M14.5 5.5 8 12l6.5 6.5" />, 24, 2.2),
  chev: svg(<path d="m9 5 7 7-7 7" />, 14, 2.6),
  down: svg(<path d="m6 9 6 6 6-6" />, 16, 2.4),
  find: svg(<path d="M10.8 17.2a6.4 6.4 0 1 0 0-12.8 6.4 6.4 0 0 0 0 12.8zM15.6 15.6l4.6 4.6" />, 20, 2),
  gear: svg(
    <>
      <path d="M10.21 5.54 10.46 3.03h3.08l.25 2.51 1.51.63 1.95-1.6 2.18 2.18-1.6 1.95.63 1.51 2.51.25v3.08l-2.51.25-.63 1.51 1.6 1.95-2.18 2.18-1.95-1.6-1.51.63-.25 2.51h-3.08l-.25-2.51-1.51-.63-1.95 1.6-2.18-2.18 1.6-1.95-.63-1.51-2.51-.25v-3.08l2.51-.25.63-1.51-1.6-1.95 2.18-2.18 1.95 1.6z" />
      <circle cx="12" cy="12" r="2.8" />
    </>,
    22,
    1.7,
  ),
  bell: svg(
    <>
      <path d="M6 16.6v-5.4a6 6 0 0 1 12 0v5.4l1.4 1.4H4.6z" />
      <path d="M10.2 20.6a2 2 0 0 0 3.6 0" />
    </>,
    21,
  ),
  left: svg(<path d="M14 6l-6 6 6 6" />, 20, 2.3),
  right: svg(<path d="M10 6l6 6-6 6" />, 20, 2.3),
  close: svg(<path d="M6 6l12 12M18 6 6 18" />, 22, 2.2),
  clear: (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="11" fill="currentColor" opacity=".5" />
      <path d="m8.2 8.2 7.6 7.6M15.8 8.2l-7.6 7.6" stroke="var(--fill-solid)" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  check: svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, 22, 2.4),
  tick: svg(<path d="m5 12.5 4.5 4.5L19 7.5" />, 12, 3.4),
  clock: svg(<path d="M12 20.4a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.8zM12 7.4V12l3.1 2.1" />, 13, 2.4),
  dots: svg(<path d="M5 12h.01M12 12h.01M19 12h.01" />, 24, 3.2),
  dotsUp: svg(<path d="M12 5v.01M12 12v.01M12 19v.01" />, 24, 3.2),
  share: svg(<path d="M12 14.6V3.6M8.2 7.2 12 3.4l3.8 3.8M8.2 10.4H6.7a1.5 1.5 0 0 0-1.5 1.5V19a1.5 1.5 0 0 0 1.5 1.5h10.6a1.5 1.5 0 0 0 1.5-1.5v-7.1a1.5 1.5 0 0 0-1.5-1.5h-1.5" />, 22),
  add: svg(<path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM12 8v8M8 12h8" />),
  menu: svg(<path d="M5 6h14v5H5zM5 15h14M5 19h9" />),
  doc: svg(<path d={`${DOC}M9 12.2h6M9 16h4`} />, 21),
  globe: svg(<path d="M12 20.4a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.8zM3.8 12h16.400M12 3.600c2.3 2.3 3.5 5.1 3.5 8.400s-1.2 6.1-3.5 8.400c-2.3-2.3-3.5-5.1-3.5-8.400s1.2-6.1 3.5-8.400z" />, 21),
  phone: svg(<path d="M8 3.500h8a1.5 1.5 0 0 1 1.5 1.500v14a1.5 1.5 0 0 1-1.5 1.500H8A1.5 1.5 0 0 1 6.5 19V5A1.5 1.5 0 0 1 8 3.500zM10.8 17.600h2.4" />, 21),
  calendar: svg(<path d="M6 5.200h12a1.8 1.8 0 0 1 1.8 1.800v11a1.8 1.8 0 0 1-1.8 1.800H6A1.8 1.8 0 0 1 4.2 18V7A1.8 1.8 0 0 1 6 5.200zM4.2 10h15.600M8.2 3.400v3.400M15.8 3.400v3.4" />, 16, 2),
  car: svg(<path d="M4.2 16.500v-3.700l1.9-5a1.8 1.8 0 0 1 1.7-1.200h8.400a1.8 1.8 0 0 1 1.7 1.200l1.9 5v3.700zM5.2 12h13.600M6 16.500v1.900M18 16.500v1.900M7.7 14.300h.01M16.3 14.300h.01" />, 24),
  app: (
    <svg viewBox="112 130 288 252" fill="currentColor" aria-hidden>
      <rect x="112" y="150" width="164" height="36" rx="18" />
      <rect x="340" y="150" width="60" height="36" rx="18" />
      <rect x="112" y="238" width="120" height="36" rx="18" opacity=".55" />
      <rect x="310" y="238" width="90" height="36" rx="18" opacity=".55" />
      <rect x="112" y="326" width="164" height="36" rx="18" />
      <rect x="300" y="326" width="100" height="36" rx="18" />
    </svg>
  ),
  /* the places: a line, and filled where he is */
  home: (
    <>
      {svg(<path d={HOME} />, 26)}
      {svg(<path d={HOME} fill="currentColor" />, 26)}
    </>
  ),
  history: (
    <>
      {svg(<path d="M12 20.4a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.8zM12 7.4V12l3.1 2.1" />, 26)}
      {svg(
        <>
          <circle cx="12" cy="12" r="8.4" fill="currentColor" />
          <path d="M12 7.4V12l3.1 2.1" stroke="var(--tab)" />
        </>,
        26,
      )}
    </>
  ),
  month: (
    <>
      {svg(<path d="M5.2 11.5h1.6A1.2 1.2 0 0 1 8 12.700v6.600a1.2 1.2 0 0 1-1.2 1.200H5.200A1.2 1.2 0 0 1 4 19.300v-6.600a1.2 1.2 0 0 1 1.2-1.200zM11.2 3.800h1.600A1.2 1.2 0 0 1 14 5v14.300a1.2 1.2 0 0 1-1.2 1.200h-1.600a1.2 1.2 0 0 1-1.2-1.200V5a1.2 1.2 0 0 1 1.2-1.200zM17.2 8h1.600A1.2 1.2 0 0 1 20 9.200v10.100a1.2 1.2 0 0 1-1.2 1.200h-1.600a1.2 1.2 0 0 1-1.2-1.200V9.200A1.2 1.2 0 0 1 17.2 8z" />, 26)}
      {svg(
        <g fill="currentColor" stroke="none">
          <rect x="3.2" y="11" width="5" height="10" rx="1.7" />
          <rect x="9.5" y="3" width="5" height="18" rx="1.7" />
          <rect x="15.8" y="7.2" width="5" height="13.8" rx="1.7" />
        </g>,
        26,
      )}
    </>
  ),
  invoices: (
    <>
      {svg(<path d={`${DOC}M9 12.2h6M9 16h4`} />, 26)}
      {svg(
        <>
          <path d={DOC} fill="currentColor" />
          <path d="M9 12.2h6M9 16h4" stroke="var(--tab)" />
        </>,
        26,
      )}
    </>
  ),
};

/** What money was for, how it went: a sign of 24, sized by where it stands (`font-size`). */
const PIC: Record<SignName | 'cash' | 'card' | 'transfer' | 'cheque' | 'out' | 'debt' | 'number' | 'receipt', ReactNode> = {
  // (a brake disc: a gear on an iPhone is «Settings»)
  part: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 6.1h.01M17.1 9.1h.01M17.1 14.9h.01M12 17.9h.01M6.9 14.9h.01M6.9 9.1h.01" strokeWidth="2.1" />
    </>
  ),
  oil: <path d="M12 3.6c3.4 4 5.6 7 5.6 10.200a5.6 5.6 0 0 1-11.2 0C6.4 10.6 8.6 7.6 12 3.600zM9.4 14a2.7 2.7 0 0 0 2.4 2.7" />,
  building: <path d="M4 20.300V9.400l8-5 8 5v10.900M7.6 20.300v-7.600h8.800v7.600M7.6 16.500h8.8" />,
  person: (
    <>
      <circle cx="12" cy="8.2" r="3.9" />
      <path d="M4.8 20c.5-3.9 3.5-5.8 7.2-5.800s6.7 1.9 7.2 5.8" />
    </>
  ),
  bolt: <path d="M13.2 3.4 5.8 13.600h5.400l-.8 7 7.8-10.400h-5.600z" />,
  pump: <path d="M5.2 20.300V5.600a1.5 1.5 0 0 1 1.5-1.500h5.600a1.5 1.5 0 0 1 1.5 1.500v14.700M3.8 20.300h11.400M7.8 7.400h3.400v3.200H7.800zM13.8 11.400h1.300a1.4 1.4 0 0 1 1.4 1.400v3.500a1.7 1.7 0 0 0 3.4 0V9.400l-2.7-2.7" />,
  wrench: <path d="M14.7 6.300a1 1 0 0 0 0 1.400l1.6 1.600a1 1 0 0 0 1.4 0l3.4-3.400a6 6 0 0 1-7.9 7.600l-6.6 6.600a2.1 2.1 0 0 1-3-3l6.6-6.600a6 6 0 0 1 7.9-7.600z" />,
  handshake: <path d="M3.6 7.6 8 6.200l4 2 4-2 4.4 1.400v7l-2 .8M12 8.2 8.6 11.400a1.5 1.5 0 0 0 2.1 2.100l1.7-1.4 5 4.200a1.4 1.4 0 0 1-1.9 2l-.5-.4a1.4 1.4 0 0 1-2 1.4 1.4 1.4 0 0 1-2.3.3l-5-4.5-2.1-.500" />,
  truck: <path d="M3.2 6.200h10.600v10.200H3.200zM13.8 10h3.800l3.2 3.200v3.200h-7M7.2 18.800a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.800zM17 18.800a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.800z" />,
  cup: <path d="M5 9h11.400v6a4.6 4.6 0 0 1-4.6 4.600H9.600A4.6 4.6 0 0 1 5 15zM16.4 10.400h1.200a2.5 2.5 0 0 1 0 5h-1.300M8.4 3.800v2.400M12.6 3.800v2.4" />,
  shield: <path d="m12 3.4 7.2 2.700v5.300c0 4.3-2.9 7.5-7.2 9.2-4.3-1.7-7.2-4.9-7.2-9.200V6.100zM8.9 11.900l2.2 2.2 4-4" />,
  bank: <path d="M4 9.6 12 4.400l8 5.200zM6.2 10v7M10 10v7M14 10v7M17.8 10v7M4 19.800h16" />,
  paper: <path d={`${DOC}M9 12.200h6M9 16h4`} />,
  megaphone: <path d="M4 10v4a1 1 0 0 0 1 1h2.600l8.8 4V5L7.6 9H5a1 1 0 0 0-1 1zM8.4 15l1 4.600h2.400L11 16.400M19 9.600a3.6 3.6 0 0 1 0 4.8" />,
  phone: <path d="M8 3.500h8a1.5 1.5 0 0 1 1.5 1.500v14a1.5 1.5 0 0 1-1.5 1.500H8A1.5 1.5 0 0 1 6.5 19V5A1.5 1.5 0 0 1 8 3.500zM10.8 17.600h2.4" />,
  drop: <path d="M4.4 16.600v-3l1.7-4.400a1.6 1.6 0 0 1 1.5-1h8.800a1.6 1.6 0 0 1 1.5 1l1.7 4.400v3zM6 16.600v2M18 16.600v2M8 5.600l.6-1.600M12 5.600V3.800M16 5.6 15.4 4" />,
  alert: <path d="M12 4.2 20.8 19.400H3.200zM12 10v4M12 16.800h.01" />,
  tag: <path d="M4 4.600h7l9 9-6.6 6.6-9.4-9zM8 8.400h.01" />,
  back: <path d="M8.8 5.8 4.4 10.200l4.4 4.400M5 10.200h9.200a4.9 4.9 0 0 1 0 9.800H11" />,
  refund: <path d="M8.8 5.8 4.4 10.200l4.4 4.400M5 10.200h9.200a4.9 4.9 0 0 1 0 9.800H11" />,
  in: <path d="M17 7 7.2 16.800M7.2 8.800v8h8" />,
  out: <path d="m7 17 9.8-9.800M8.8 7.200h8v8" />,
  you: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <circle cx="12" cy="9.8" r="2.8" />
      <path d="M6.4 18.400c.8-2.6 2.9-3.9 5.6-3.900s4.8 1.3 5.6 3.9" />
    </>
  ),
  swap: <path d="M4 8.600h15.200M15.6 5l3.6 3.6-3.6 3.600M20 15.600H4.800M8.4 12l-3.6 3.6 3.6 3.6" />,
  transfer: <path d="M4 8.600h15.200M15.6 5l3.6 3.6-3.6 3.600M20 15.600H4.800M8.4 12l-3.6 3.6 3.6 3.6" />,
  pencil: <path d="M4.6 19.400l.8-3.600L15.8 5.400a1.7 1.7 0 0 1 2.4 0l.4.4a1.7 1.7 0 0 1 0 2.400L8.2 18.600zM14 7.200l2.8 2.8" />,
  count: (
    <>
      <rect x="2.8" y="6.4" width="18.4" height="11.2" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6.2 12h.01M17.8 12h.01" />
    </>
  ),
  cash: (
    <>
      <rect x="2.8" y="6.4" width="18.4" height="11.2" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6.2 12h.01M17.8 12h.01" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="5.4" width="18" height="13.2" rx="2.3" />
      <path d="M3.2 10h17.600M6.6 14.700H10" />
    </>
  ),
  cheque: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M6.4 10h6M6.4 14h3.400M14 14.600c.8-1.6 1.4-1.6 1.6-.4s.8 1 1.8-.2" />
    </>
  ),
  // (nothing paid yet: three dots — not a clock, that is the history and what is late)
  credit: <path d="M12 20.400a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.800zM8.300 12h.01M12 12h.01M15.700 12h.01" />,
  debt: <path d="M12 20.400a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.800zM12 7.400V12l3.1 2.1" />,
  number: <path d="M9.6 4.4 7.6 19.600M16.4 4.400l-2 15.200M4.6 9.200h15.200M4.2 14.800h15.2" />,
  receipt: <path d="M6 3.400v17.200l2-1.3 2 1.3 2-1.3 2 1.3 2-1.3 2 1.300V3.400l-2 1.3-2-1.3-2 1.3-2-1.3-2 1.300zM9.3 9.300h5.400M9.3 13.300h5.4" />,
};
export type PicName = keyof typeof PIC;
export const Pic = ({ n }: { n: PicName }) => (
  <svg className="pic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {PIC[n]}
  </svg>
);
