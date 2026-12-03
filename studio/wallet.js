// Koru Studio: the wallet and the Koin Store are the Reader's own (reader/js/koins.js, reader/koins.css).
// Koins belong to the Koru account, so Studio shows the same balance and records as the Reader.
// Here the Reader's pages just get Studio's way of asking the server.
'use strict';
(function () {
  const { el, icon } = K;
  K.koinImg = 'reader/img/koin.svg';
  K.together = {
    signedIn: () => !!ST.token(),
    api: (p, o) => ST.api(p.replace(/^\/v1/, ''), o),
    me: () => ST.me?.user || {},
    refresh: async () => {}
  };
  K.errorBox ||= e => el('div.empty', K.fox(), el('h3', { text: 'That didn\'t load' }), el('p', { text: e?.message || 'Check your connection and try again.' }), el('button.btn', { type: 'button', onclick: () => ST.render() }, icon('refresh'), 'Try again'));
  ST.pages.koins = async which => {
    const box = el('div.k-studio'), hash = location.hash;
    await K.views[which](box, null, () => box.isConnected || location.hash === hash);
    return box;
  };
})();
