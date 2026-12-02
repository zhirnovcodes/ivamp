import { describe, expect, it, vi } from 'vitest';
import { isMobileUrl } from '../src/ui/layout.ts';
import { DOUBLE_CLICK_MS, DOUBLE_CLICK_PX, onDoubleClick } from '../src/visuals/host.ts';

describe('isMobileUrl', () => {
  it('is on only for mobile=true', () => {
    expect(isMobileUrl('?mobile=true')).toBe(true);
    expect(isMobileUrl('?a=1&mobile=true')).toBe(true);
    expect(isMobileUrl('?mobile=false')).toBe(false);
    expect(isMobileUrl('')).toBe(false);
  });
});

describe('onDoubleClick', () => {
  const click = (timeStamp: number, clientX = 0) => ({ timeStamp, clientX, clientY: 0 }) as MouseEvent;

  it('fires once per pair of quick, close clicks', () => {
    const action = vi.fn();
    const handler = onDoubleClick(action);
    handler(click(0));
    expect(action).toHaveBeenCalledTimes(0);
    handler(click(200, 10));
    expect(action).toHaveBeenCalledTimes(1);
    handler(click(400)); // third click starts a new pair
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks that are too far apart in time or space', () => {
    const action = vi.fn();
    const handler = onDoubleClick(action);
    handler(click(0));
    handler(click(DOUBLE_CLICK_MS + 1));
    handler(click(DOUBLE_CLICK_MS + 2, DOUBLE_CLICK_PX + 1));
    expect(action).not.toHaveBeenCalled();
  });
});
