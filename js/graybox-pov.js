/* Enable the immersive graybox only while the live game shell is visible. */
(function () {
  'use strict';
  const shell = document.getElementById('appShell');
  if (!shell) return;
  const sync = () => shell.classList.toggle('fp-graybox', !shell.hidden);
  sync();
  new MutationObserver(sync).observe(shell, { attributes: true, attributeFilter: ['hidden'] });
})();
