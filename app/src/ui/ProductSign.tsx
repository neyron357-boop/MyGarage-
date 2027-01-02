import { PRODUCT } from '../product';
import './productSign.css';

/**
 * The product's sign — docs/production/brand (sign-light.svg, sign-dark.svg) as it is: never redrawn, stretched or recoloured
 * (product.test.ts compares it). On a light ground its letter is dark, on a dark one white (productSign.css).
 */
export const SIGN = {
  box: '0 0 918 533',
  bolt: 'M405 202.5L592 202.5L610.5 222.5L497 310.5L513 330.5L326 330.5L307.5 310.5L421 222.5Z',
  letter:
    'M0 533L179.52 20.09A30 30 0 0 1 207.83 0L423.3 0A30 30 0 0 1 447.01 11.62L610.5 222.5L421 222.5L252 59.5L329.27 186.5L215.03 512.91A30 30 0 0 1 186.72 533ZM918 0L738.48 512.91A30 30 0 0 1 710.17 533L494.7 533A30 30 0 0 1 470.99 521.38L307.5 310.5L497 310.5L666 473.5L588.73 346.5L702.97 20.09A30 30 0 0 1 731.28 0Z',
};

/** `size` — its width, px. */
export function ProductSign({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`product-sign ${className}`} width={size} height={(size * 533) / 918} viewBox={SIGN.box} role="img" aria-label={PRODUCT.name}>
      <path className="sign-bolt" d={SIGN.bolt} />
      <path className="sign-letter" d={SIGN.letter} />
    </svg>
  );
}
