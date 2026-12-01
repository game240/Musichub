import { useRef, useLayoutEffect } from 'react';

export interface UseFlipListOptions {
  duration?: number;
  easing?: string;
}

export function useFlipList<T extends HTMLElement = HTMLDivElement>(
  itemKeys: (string | number)[],
  options: UseFlipListOptions = {},
) {
  const { duration = 350, easing = 'cubic-bezier(0.2, 0.8, 0.2, 1)' } = options;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string | number, T>>(new Map());
  const prevTopsRef = useRef<Map<string | number, number>>(new Map());

  const keysSignature = itemKeys.join(',');

  const registerItemRef = (key: string | number) => (el: T | null) => {
    if (el) {
      itemRefs.current.set(key, el);
    } else {
      itemRefs.current.delete(key);
    }
  };

  useLayoutEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const nextTops = new Map<string | number, number>();
      itemRefs.current.forEach((el, key) => {
        nextTops.set(key, el.offsetTop);
      });
      prevTopsRef.current = nextTops;
      return;
    }

    const prevTops = prevTopsRef.current;
    const currentTops = new Map<string | number, number>();

    itemRefs.current.forEach((el, key) => {
      currentTops.set(key, el.offsetTop);
    });

    itemRefs.current.forEach((el, key) => {
      const prevTop = prevTops.get(key);
      const currentTop = currentTops.get(key);

      if (prevTop !== undefined && currentTop !== undefined) {
        const deltaY = prevTop - currentTop;
        if (Math.abs(deltaY) > 1) {
          el.style.transform = `translateY(${deltaY}px)`;
          el.style.transition = 'none';

          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              el.style.transition = `transform ${duration}ms ${easing}`;
              el.style.transform = 'translateY(0)';
            });
          });

          const handleTransitionEnd = (e: TransitionEvent) => {
            if (e.target === el && e.propertyName === 'transform') {
              el.style.transition = '';
              el.style.transform = '';
              el.removeEventListener('transitionend', handleTransitionEnd);
            }
          };
          el.addEventListener('transitionend', handleTransitionEnd);
        }
      }
    });

    prevTopsRef.current = currentTops;
  }, [keysSignature, duration, easing]);

  return {
    containerRef,
    registerItemRef,
  };
}
