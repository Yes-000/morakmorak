// 다운로드 페이지: 플랫폼 탭 + 버전 표시. CSP(script-src 'self') 때문에 외부 파일.
(function () {
  var platforms = ['windows', 'android', 'mac'];
  function select(name) {
    platforms.forEach(function (p) {
      document.getElementById('tab-' + p).setAttribute('aria-selected', p === name ? 'true' : 'false');
      document.getElementById('panel-' + p).hidden = p !== name;
    });
  }
  platforms.forEach(function (p) {
    document.getElementById('tab-' + p).addEventListener('click', function () { select(p); });
  });
  var ua = navigator.userAgent || '';
  if (/Windows/i.test(ua)) select('windows');
  else if (/Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua)) select('mac');
  else select('android');
  fetch('/version.json', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (v) {
      if (v && v.versionName) {
        document.querySelectorAll('.ver').forEach(function (el) { el.textContent = v.versionName; });
      }
    })
    .catch(function () {});
  fetch('/desktop-version.json', { cache: 'no-store' })
    .then(function (r) { return r.json(); })
    .then(function (v) {
      if (v && v.version) {
        document.querySelectorAll('.dver').forEach(function (el) { el.textContent = v.version; });
      }
    })
    .catch(function () {});
})();
