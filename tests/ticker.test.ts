import { describe, expect, it } from 'vitest';
import { parseTicker } from '../src/engine/loader.ts';

describe('parseTicker', () => {
  it('reads text (dashes included) and link, with CRLF and a BOM', () => {
    expect(parseTicker('﻿text - Club (Chiang Mai - Thailand) \r\n\r\nlink - https://a.b/watch?v=x-y\r\n')).toEqual({
      text: 'Club (Chiang Mai - Thailand)',
      link: 'https://a.b/watch?v=x-y',
    });
  });

  it('drops links that are not http(s) and tolerates missing fields', () => {
    expect(parseTicker('text - Hi\nlink - javascript:alert(1)')).toEqual({ text: 'Hi', link: '' });
    expect(parseTicker('text -\nlink - https://a.b')).toEqual({ text: '', link: 'https://a.b' });
    expect(parseTicker('<!doctype html>')).toEqual({ text: '', link: '' });
  });
});
