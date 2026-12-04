/**
 * Accessible DOM mirror of the canvas: real buttons, range inputs and a track
 * list, visually hidden. Focusing one draws a focus ring on the canvas.
 */
import type { Controller } from '../controller.ts';
import type { VisualHost } from '../visuals/host.ts';
import { BUTTONS, LINKS, VIS_BUTTONS } from './layout.ts';
import { formatLength, formatTime, trackLabel, type HitId } from './view-state.ts';
import { scrollIntoView, visAction } from './input.ts';
import { VISUAL_CREDIT } from '../visuals/presets.ts';

export interface A11yMirror {
  element: HTMLElement;
  update(): void;
  destroy(): void;
}

export function createA11yMirror(c: Controller, vis: VisualHost, redraw: () => void): A11yMirror {
  const v = c.view;
  const root = document.createElement('div');
  root.className = 'ivamp-sr';

  const focusOn = (el: HTMLElement, hit: () => HitId) => {
    el.addEventListener('focus', () => {
      v.focus = hit();
      if (v.focus.kind === 'row') scrollIntoView(v, v.focus.index);
      redraw();
    });
    el.addEventListener('blur', () => {
      v.focus = null;
      redraw();
    });
  };

  const transport = document.createElement('div');
  transport.setAttribute('role', 'group');
  transport.setAttribute('aria-label', 'Transport');
  for (const b of BUTTONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = b.label;
    btn.addEventListener('click', () => {
      c.unlock();
      ({ prev: () => c.prev(), play: () => c.play(), pause: () => c.pause(), stop: () => c.stop(), next: () => c.next() })[b.id]();
    });
    focusOn(btn, () => ({ kind: 'button', id: b.id }));
    transport.append(btn);
  }

  const seek = document.createElement('input');
  seek.type = 'range';
  seek.min = '0';
  seek.step = '1';
  seek.setAttribute('aria-label', 'Seek');
  seek.addEventListener('change', () => c.seek(Number(seek.value)));
  focusOn(seek, () => ({ kind: 'seek' }));

  const volume = document.createElement('input');
  volume.type = 'range';
  volume.min = '0';
  volume.max = '100';
  volume.step = '5';
  volume.setAttribute('aria-label', 'Volume');
  volume.addEventListener('input', () => c.setVolume(Number(volume.value) / 100));
  focusOn(volume, () => ({ kind: 'volume' }));

  const status = document.createElement('p');
  status.setAttribute('aria-live', 'polite');

  const list = document.createElement('ol');
  list.setAttribute('aria-label', 'Playlist');

  const random = document.createElement('button');
  random.type = 'button';
  random.textContent = 'Random order';
  random.addEventListener('click', () => c.toggleRandom());
  focusOn(random, () => ({ kind: 'random' }));

  const visPanel = document.createElement('div');
  visPanel.setAttribute('role', 'group');
  visPanel.setAttribute('aria-label', 'Visuals');
  let autoButton: HTMLButtonElement | null = null;
  let toggleButton: HTMLButtonElement | null = null;
  /** Controls that go with the visual screen when it is hidden. */
  const underPanel: HTMLElement[] = [];
  // Active visual: a link to its source, or plain text (an <a> without href isn't focusable).
  const visInfo = document.createElement('a');
  visInfo.target = '_blank';
  visInfo.rel = 'noopener noreferrer';
  focusOn(visInfo, () => ({ kind: 'vis', id: 'info' }));
  underPanel.push(visInfo);
  const visCredit = document.createElement('a');
  visCredit.target = '_blank';
  visCredit.rel = 'noopener noreferrer';
  visCredit.href = VISUAL_CREDIT.link;
  visCredit.textContent = `${VISUAL_CREDIT.name}, ${VISUAL_CREDIT.author} (opens the author's site in a new tab)`;
  focusOn(visCredit, () => ({ kind: 'vis', id: 'credit' }));
  let visKey = '';
  for (const b of VIS_BUTTONS) {
    if (b.id === 'info' || b.id === 'credit') {
      visPanel.append(b.id === 'info' ? visInfo : visCredit);
      continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = b.label;
    if (b.id === 'auto') {
      autoButton = btn;
      btn.setAttribute('aria-pressed', 'false');
    }
    if (b.id === 'toggle') toggleButton = btn;
    else underPanel.push(btn);
    btn.addEventListener('click', () => visAction(vis, b.id));
    focusOn(btn, () => ({ kind: 'vis', id: b.id }));
    visPanel.append(btn);
  }

  const links = document.createElement('div');
  links.setAttribute('role', 'group');
  links.setAttribute('aria-label', 'Links');
  for (const l of LINKS) {
    const a = document.createElement('a');
    a.href = l.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${l.label} (opens in a new tab)`;
    focusOn(a, () => ({ kind: 'link', id: l.id }));
    links.append(a);
  }

  // Running line: hidden until its file is loaded.
  const ticker = document.createElement('a');
  ticker.target = '_blank';
  ticker.rel = 'noopener noreferrer';
  ticker.hidden = true;
  focusOn(ticker, () => ({ kind: 'ticker' }));

  root.append(status, ticker, transport, seek, volume, visPanel, list, random, links);

  let listKey = '';
  let shownTicker = v.ticker;
  let lastStatus = '';
  let lastSecond = -1;

  function update() {
    // Playlist (rebuilt only when tracks change)
    const key = v.tracks.map((t) => t.id).join('|');
    if (key !== listKey) {
      listKey = key;
      list.replaceChildren(
        ...v.tracks.map((_, i) => {
          const li = document.createElement('li');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.addEventListener('click', () => c.playTrack(i));
          focusOn(btn, () => ({ kind: 'row', index: i }));
          li.append(btn);
          return li;
        }),
      );
    }
    random.setAttribute('aria-pressed', String(v.random));
    list.querySelectorAll('button').forEach((b, i) => {
      const t = v.tracks[i];
      const note = v.failed.has(i) ? ', error loading' : v.downloading === i ? ', loading' : '';
      const text = `${trackLabel(t)} (${formatLength(t.duration)})${note}`;
      if (b.textContent !== text) b.textContent = text;
      if (i === v.current) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });

    // Sliders: update at most once per second of playback to keep AT quiet.
    const sec = Math.floor(v.position);
    const max = String(Math.floor(v.duration || v.tracks[v.current]?.duration || 0));
    if ((sec !== lastSecond || max !== seek.max) && document.activeElement !== seek) {
      lastSecond = sec;
      seek.max = max;
      seek.value = String(sec);
      seek.setAttribute('aria-valuetext', formatTime(v.position));
    }
    if (document.activeElement !== volume) volume.value = String(Math.round(v.volume * 100));
    autoButton?.setAttribute('aria-pressed', String(v.visualAuto));
    if (toggleButton) {
      const label = v.visualsHidden ? 'Show visuals' : 'Hide visuals';
      if (toggleButton.textContent !== label) toggleButton.textContent = label;
    }
    for (const el of underPanel) el.hidden = v.visualsHidden;
    const { name, author, link } = v.visual;
    const vk = `${name}|${author}|${link}`;
    if (vk !== visKey) {
      visKey = vk;
      const text = `Visual: ${name}${author ? ` by ${author}` : ''}`;
      if (link) {
        visInfo.href = link;
        visInfo.textContent = `${text} (opens source in a new tab)`;
      } else {
        visInfo.removeAttribute('href');
        visInfo.textContent = text;
      }
    }

    if (v.ticker !== shownTicker) {
      shownTicker = v.ticker;
      const { text, link } = v.ticker;
      ticker.hidden = !text;
      ticker.textContent = link ? `${text} (opens in a new tab)` : text;
      if (link) ticker.href = link;
      else ticker.removeAttribute('href');
    }

    const track = v.tracks[v.current];
    const s = track ? `${v.loading ? 'Loading' : v.state === 'playing' ? 'Playing' : v.state === 'paused' ? 'Paused' : 'Stopped'}: ${trackLabel(track)}` : 'No tracks';
    if (s !== lastStatus) {
      lastStatus = s;
      status.textContent = s;
    }
  }

  update();
  return { element: root, update, destroy: () => root.remove() };
}
