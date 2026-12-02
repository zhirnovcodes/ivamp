/**
 * ivancodes.dev plugin contract: inside the portfolio's window, tell it the player's size.
 * The size comes from the layout, not from the DOM: the window is sized only after this message.
 */
import { HEIGHT, WIDTH } from './ui/layout.ts';

if (window.parent !== window) {
  window.parent.postMessage({ type: 'ivancodes:size', width: WIDTH, height: HEIGHT }, '*');
}
