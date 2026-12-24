import { useColorScheme } from 'react-native';
import type { Phase } from '../../../app/src/domain/flow';

/** The tokens of docs/design/DESIGN.md §2: the names are its names. */
export interface Colors {
  dark: boolean;
  ink: string;
  inkPress: string;
  onInk: string;
  canvas: string;
  canvas2: string;
  /** A group of rows on `canvas2`. */
  group: string;
  label: string;
  label2: string;
  label3: string;
  separator: string;
  fill: string;
  press: string;
  danger: string;
  phase: Record<Phase, { bg: string; word: string }>;
}

const quiet = { bg: '#EDEDF0', word: '#636366' };
const light: Colors = {
  dark: false,
  ink: '#1C1C1E',
  inkPress: '#3A3A3C',
  onInk: '#FFFFFF',
  canvas: '#FFFFFF',
  canvas2: '#F2F2F7',
  group: '#FFFFFF',
  label: '#000000',
  label2: '#8E8E93',
  label3: '#C7C7CC',
  separator: '#E5E5EA',
  fill: 'rgba(118,118,128,0.12)',
  press: 'rgba(118,118,128,0.12)',
  danger: '#D70015',
  phase: {
    look: { bg: '#E8E8FB', word: '#4B48C7' },
    price: { bg: '#F2E6FA', word: '#8B3DBA' },
    wait: { bg: '#FFEFD9', word: '#B25E00' },
    work: { bg: '#E3EFFF', word: '#0058C7' },
    pay: { bg: '#E2F6E8', word: '#1E7B3A' },
    out: { bg: '#DFF5F1', word: '#0E7C6B' },
    debt: { bg: '#FDE7E6', word: '#C4271C' },
    booked: quiet,
    closed: quiet,
    cancelled: quiet,
  },
};

const quietDark = { bg: 'rgba(142,142,147,0.24)', word: '#AEAEB2' };
const dark: Colors = {
  dark: true,
  ink: '#F2F2F7',
  inkPress: '#D1D1D6',
  onInk: '#000000',
  canvas: '#000000',
  canvas2: '#000000',
  group: '#1C1C1E',
  label: '#FFFFFF',
  label2: '#8E8E93',
  label3: '#48484A',
  separator: '#38383A',
  fill: 'rgba(118,118,128,0.24)',
  press: 'rgba(118,118,128,0.24)',
  danger: '#FF6961',
  phase: {
    look: { bg: 'rgba(94,92,230,0.26)', word: '#A5A3FF' },
    price: { bg: 'rgba(191,90,242,0.24)', word: '#DA8FFF' },
    wait: { bg: 'rgba(255,159,10,0.22)', word: '#FFB340' },
    work: { bg: 'rgba(10,132,255,0.24)', word: '#64B0FF' },
    pay: { bg: 'rgba(48,209,88,0.22)', word: '#5BE07F' },
    out: { bg: 'rgba(100,210,200,0.22)', word: '#6FDCCF' },
    debt: { bg: 'rgba(255,69,58,0.24)', word: '#FF8A80' },
    booked: quietDark,
    closed: quietDark,
    cancelled: quietDark,
  },
};

export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light);

/** Edges of the screen; the 4 pt grid. */
export const PAD = 16;

/** The scale of type (DESIGN.md «Шрифт»). `sum` and `total` — figures of one width. */
export const type = {
  title: { fontSize: 20, fontWeight: '700' },
  name: { fontSize: 16, fontWeight: '600' },
  body: { fontSize: 17, fontWeight: '400' },
  second: { fontSize: 13, fontWeight: '400' },
  sum: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  total: { fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pill: { fontSize: 12, fontWeight: '600' },
} as const;
