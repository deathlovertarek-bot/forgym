(function () {
  var modern = false;
  try { modern = !!new Function('var x = {}; x.a ||= 1; return x?.a ?? 0;')(); } catch (e) {}
  function load(src, module, done) {
    var s = document.createElement('script');
    s.src = src;
    if (module) s.type = 'module';
    if (done) s.onload = done;
    document.head.appendChild(s);
  }
  window.addEventListener('DOMContentLoaded', function () {
    if (modern) { load('./index-aoPImhN6.js', true); return; }
    load('./legacy-seed.js', false, function () { load('./legacy.js', false); });
    var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = './coach.css'; document.head.appendChild(css);
  });
}());
