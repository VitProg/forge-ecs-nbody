import './standalone.css';
import { mountDemo } from './mount';
const host = document.querySelector<HTMLElement>('#app');
if (!host) throw new Error('Missing app root');
const demo = mountDemo(host, {
  embedded: new URLSearchParams(location.search).get('embed') === '1',
});
const dispose = (): void => {
  window.removeEventListener('pagehide', dispose);
  demo.dispose();
};
window.addEventListener('pagehide', dispose, { once: true });
import.meta.hot?.dispose(dispose);
void demo.ready.catch((error: unknown) => {
  const message = document.createElement('p');
  message.textContent = error instanceof Error ? error.message : 'Renderer unavailable';
  host.replaceChildren(message);
});
