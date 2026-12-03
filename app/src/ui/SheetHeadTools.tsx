import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * A sheet's own rare actions in its header, beside its × (v1.44, the part's card on one screen: «Удалить» and «Вернуть на склад»
 * stood under «Сохранить», a scroll away — as the iPhone puts a trash can in a toolbar). Put into the header itself, not into its
 * title: the title names the sheet for a screen reader («Запчасть», not «Запчасть Удалить»). Rendered from inside the sheet's body.
 */
export function SheetHeadTools({ children }: { children: ReactNode }) {
  const probe = useRef<HTMLSpanElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const head = probe.current?.closest('.mantine-Modal-content')?.querySelector<HTMLElement>(':scope > .mantine-Modal-header');
    if (!head) return;
    const el = document.createElement('div');
    el.className = 'sheet-head-tools';
    head.insertBefore(el, head.querySelector(':scope > .mantine-Modal-close'));
    setSlot(el);
    return () => {
      el.remove();
      setSlot(null);
    };
  }, []);
  return (
    <>
      <span ref={probe} hidden />
      {slot && createPortal(children, slot)}
    </>
  );
}
