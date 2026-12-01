// Sections that are locked (Koru Originals, Market, Events, Earnings): the name, and that it's locked. Nothing here opens one.
'use strict';
(function () {
  const { el } = K, NAMES = { originals: 'Koru Originals', market: 'Koru Market', events: 'Koru Events', earnings: 'Earnings' };
  ST.LOCKED = Object.keys(NAMES);
  ST.pages.locked = k => [ST.ui.head(NAMES[k]), el('p.lk', { text: 'Locked' })];
})();
