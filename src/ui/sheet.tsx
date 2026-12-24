import { useEffect, useRef, type ReactNode } from 'react';

/** On a phone: the rest of the words, on a sheet that is pulled up with the finger. It is an ordinary scrolling box that lets the finger through where it is empty, so it moves as smoothly as the phone can. */
export function Sheet({ id, children }: { /** Another one starts closed. */ id: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current!.scrollTop = 0; }, [id]);
  const toggle = (): void => { const b = box.current!; b.scrollTo({ top: b.scrollTop > 20 ? 0 : card.current!.offsetTop - 60, behavior: 'smooth' }); };
  return <div className="sheet" ref={box}><div className="card" ref={card}><button className="grip" onClick={toggle} aria-label="More about this record" />{children}</div></div>;
}
