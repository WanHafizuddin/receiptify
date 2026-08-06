import { formatDuration, computeTotalMs } from './receipt.js';

const app = document.getElementById('app');

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'className') node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function renderLoggedOut() {
  app.replaceChildren(
    el('div', { className: 'landing' }, [
      el('h1', {}, ['Receiptify']),
      el('p', {}, ['Turn your Spotify top tracks into a receipt.']),
      el('a', { className: 'login-button', href: '/login' }, ['Log in with Spotify']),
    ]),
  );
}

function renderError() {
  const retryButton = el('button', { className: 'retry-button', type: 'button' }, ['Retry']);
  retryButton.addEventListener('click', () => {
    init();
  });
  app.replaceChildren(
    el('div', { className: 'error-state' }, [
      el('p', {}, ['Something went wrong — try again.']),
      retryButton,
    ]),
  );
}

function buildLineItem(track, index) {
  const num = String(index + 1).padStart(2, '0');
  return el('li', { className: 'line-item' }, [
    el('div', { className: 'line-item-row' }, [
      el('span', { className: 'item-number' }, [num]),
      el('span', { className: 'item-name' }, [track.name.toUpperCase()]),
      el('span', { className: 'item-price' }, [formatDuration(track.durationMs)]),
    ]),
    el('div', { className: 'item-artist' }, [track.artists.join(', ')]),
  ]);
}

function renderReceipt({ displayName, tracks }) {
  const items = tracks.length > 0
    ? tracks.map(buildLineItem)
    : [el('li', { className: 'line-item empty' }, ['NO TRACKS YET — GO LISTEN TO SOME MUSIC'])];

  const totalMs = computeTotalMs(tracks);

  app.replaceChildren(
    el('div', { className: 'receipt' }, [
      el('div', { className: 'receipt-header' }, [
        el('h1', {}, ['RECEIPTIFY']),
        el('p', {}, [displayName ? `FOR: ${displayName.toUpperCase()}` : '']),
      ]),
      el('ul', { className: 'line-items' }, items),
      el('div', { className: 'receipt-total' }, [
        el('div', { className: 'total-row' }, [el('span', {}, ['ITEMS']), el('span', {}, [String(tracks.length)])]),
        el('div', { className: 'total-row' }, [el('span', {}, ['TOTAL']), el('span', {}, [formatDuration(totalMs)])]),
      ]),
      el('p', { className: 'thank-you' }, ['THANK YOU FOR LISTENING']),
      el('div', { className: 'barcode', 'aria-hidden': 'true' }, []),
    ]),
  );
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const error = new Error(`Request to ${url} failed with ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

async function init() {
  app.replaceChildren(el('p', { className: 'status' }, ['Loading…']));
  try {
    const session = await fetchJson('/api/session');
    if (!session.authenticated) {
      renderLoggedOut();
      return;
    }
    const [me, tracks] = await Promise.all([fetchJson('/api/me'), fetchJson('/api/me/top-tracks')]);
    renderReceipt({ displayName: me.displayName, tracks });
  } catch (err) {
    if (err.status === 401) {
      renderLoggedOut();
      return;
    }
    renderError();
  }
}

init();
