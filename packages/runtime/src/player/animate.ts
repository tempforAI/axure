import type { Animation } from '@prototyle/core';

/** CSS easing for an animation type. */
export function easingOf(type: Animation['type']): string {
  switch (type) {
    case 'linear':
      return 'linear';
    case 'easeIn':
      return 'ease-in';
    case 'easeOut':
      return 'ease-out';
    case 'easeInOut':
    case 'swing':
      return 'ease-in-out';
    case 'bounce':
      return 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    case 'elastic':
      return 'cubic-bezier(0.68, -0.6, 0.32, 1.6)';
    default:
      return 'ease-out';
  }
}

export function isAnimated(a: Animation | undefined): a is Animation {
  return !!a && a.type !== 'none' && a.duration > 0;
}

/** Play keyframes on an element and wait for the end. Resolves immediately when animations are unsupported. */
export async function play(el: Element, frames: Keyframe[], duration: number, easing = 'ease-out'): Promise<void> {
  if (!(duration > 0) || typeof (el as HTMLElement).animate !== 'function') return;
  try {
    const anim = (el as HTMLElement).animate(frames, { duration, easing, fill: 'none' });
    await anim.finished;
  } catch {
    /* cancelled */
  }
}

const SHOW_HIDE = new Set(['fade', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'flipLeft', 'flipRight', 'flipUp', 'flipDown', 'grow', 'shrink', 'swing']);

/**
 * Keyframes that bring an element into view (`dir = 'in'`) or take it out (`dir = 'out'`).
 * `base` is the element's own transform (rotation) kept during the animation.
 */
export function visibilityFrames(type: Animation['type'], dir: 'in' | 'out', w: number, h: number, base = ''): Keyframe[] | null {
  if (!SHOW_HIDE.has(type)) return type === 'none' ? null : [{ opacity: dir === 'in' ? 0 : 1 }, { opacity: dir === 'in' ? 1 : 0 }];
  const t = (s: string) => `${base} ${s}`.trim() || 'none';
  let from: Keyframe;
  let to: Keyframe;
  switch (type) {
    case 'fade':
      from = { opacity: 0 };
      to = { opacity: 1 };
      break;
    case 'slideRight':
      // moves to the right: enters from the left, leaves to the right
      from = { transform: t(`translateX(${dir === 'in' ? -w : 0}px)`) };
      to = { transform: t(`translateX(${dir === 'in' ? 0 : w}px)`) };
      return dir === 'in' ? [from, to] : [from, to];
    case 'slideLeft':
      from = { transform: t(`translateX(${dir === 'in' ? w : 0}px)`) };
      to = { transform: t(`translateX(${dir === 'in' ? 0 : -w}px)`) };
      return [from, to];
    case 'slideDown':
      from = { transform: t(`translateY(${dir === 'in' ? -h : 0}px)`) };
      to = { transform: t(`translateY(${dir === 'in' ? 0 : h}px)`) };
      return [from, to];
    case 'slideUp':
      from = { transform: t(`translateY(${dir === 'in' ? h : 0}px)`) };
      to = { transform: t(`translateY(${dir === 'in' ? 0 : -h}px)`) };
      return [from, to];
    case 'flipLeft':
    case 'flipRight': {
      const sign = type === 'flipLeft' ? 1 : -1;
      from = { transform: t(`perspective(800px) rotateY(${sign * 90}deg)`) };
      to = { transform: t('perspective(800px) rotateY(0deg)') };
      break;
    }
    case 'flipUp':
    case 'flipDown': {
      const sign = type === 'flipUp' ? 1 : -1;
      from = { transform: t(`perspective(800px) rotateX(${sign * 90}deg)`) };
      to = { transform: t('perspective(800px) rotateX(0deg)') };
      break;
    }
    case 'grow':
      from = { transform: t('scale(0.01)'), opacity: 0 };
      to = { transform: t('scale(1)'), opacity: 1 };
      if (dir === 'out') return [{ transform: t('scale(1)'), opacity: 1 }, { transform: t('scale(1.4)'), opacity: 0 }];
      break;
    case 'shrink':
      from = { transform: t('scale(1.4)'), opacity: 0 };
      to = { transform: t('scale(1)'), opacity: 1 };
      if (dir === 'out') return [{ transform: t('scale(1)'), opacity: 1 }, { transform: t('scale(0.01)'), opacity: 0 }];
      break;
    default:
      from = { opacity: 0 };
      to = { opacity: 1 };
  }
  return dir === 'in' ? [from, to] : [to, from];
}

/** Base transform of a widget element (rotation). */
export function rotationTransform(deg: number): string {
  return deg ? `rotate(${deg}deg)` : '';
}
