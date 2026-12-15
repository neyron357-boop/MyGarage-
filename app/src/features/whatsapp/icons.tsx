/*
 * WhatsApp's own signs the icon set has only as outlines (v1.83): the plane that sends — filled and flying straight, as on the phone.
 */
export function SendPlane({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M3.6 20.3a.9.9 0 0 1-1.2-1.1l1.9-5.9 8.2-1.1c.3 0 .3-.4 0-.4L4.3 10.700 2.4 4.800a.9.9 0 0 1 1.200-1.100l17.300 7.500c.7.300.7 1.300 0 1.600z" />
    </svg>
  );
}
