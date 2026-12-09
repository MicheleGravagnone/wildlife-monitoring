// Paint the loading screen, tab icon and browser bar in today's light
// before the app loads. Same rules as src/lib/timeTheme.ts (sun height
// over Łódź picks the look, ?look= and ?hour= preview it) with only
// the three colours the loader needs; keep them in step with PALETTES.
(function () {
  var P = {
    day: ['#0b1711', '#bee3c9', '#9fb5a8'],
    dawn: ['#16121a', '#f1c7bc', '#ab9a9f'],
    dusk: ['#1a110e', '#f3c28a', '#b29a84'],
    night: ['#090e19', '#b6cbf0', '#8d98ae'],
  };
  var R = Math.PI / 180;
  function sun(ms) {
    // Low-precision solar position (good to a fraction of a degree).
    var d = (ms - 946728000000) / 864e5;
    var g = (357.529 + 0.98560028 * d) * R;
    var q = 280.459 + 0.98564736 * d;
    var L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R;
    var e = (23.439 - 0.00000036 * d) * R;
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / R;
    var dec = Math.asin(Math.sin(e) * Math.sin(L));
    var gmst = (18.697374558 + 24.06570982441908 * d) * 15;
    var h = ((((gmst + 19.46 - ra) % 360) + 540) % 360) - 180;
    var lat = 51.76 * R;
    var alt = Math.asin(
      Math.sin(lat) * Math.sin(dec) +
        Math.cos(lat) * Math.cos(dec) * Math.cos(h * R),
    );
    return { alt: alt / R, morning: h < 0 };
  }
  function ramp(x, a, b) {
    return Math.min(1, Math.max(0, (x - a) / (b - a)));
  }
  function look(ms) {
    var s = sun(ms);
    var tw = s.morning ? 'dawn' : 'dusk';
    if (s.alt <= -12) return ['night', 'night', 0];
    if (s.alt < -4) return ['night', tw, ramp(s.alt, -12, -4)];
    if (s.alt <= 2) return [tw, tw, 0];
    if (s.alt < 10) return [tw, 'day', ramp(s.alt, 2, 10)];
    return ['day', 'day', 0];
  }
  function hex(c) {
    return [1, 3, 5].map(function (i) {
      return parseInt(c.slice(i, i + 2), 16);
    });
  }
  function mix(a, b, t) {
    var x = hex(a);
    var y = hex(b);
    return (
      'rgb(' +
      x.map(function (v, i) {
        return Math.round(v + (y[i] - v) * t);
      }) +
      ')'
    );
  }
  try {
    var q = new URLSearchParams(location.search);
    var ms = Date.now();
    var l;
    if (P[q.get('look')]) l = [q.get('look'), q.get('look'), 0];
    else {
      if (q.has('hour') && isFinite(+q.get('hour'))) {
        var m = new Date();
        m.setHours(0, 0, 0, 0);
        ms = m.getTime() + +q.get('hour') * 36e5;
      }
      l = look(ms);
    }
    var c = [0, 1, 2].map(function (i) {
      return mix(P[l[0]][i], P[l[1]][i], l[2]);
    });
    var st = document.documentElement.style;
    st.setProperty('--bg', c[0]);
    st.setProperty('--mint', c[1]);
    st.setProperty('--muted', c[2]);
    document
      .querySelector('meta[name=theme-color]')
      .setAttribute('content', c[0]);
    // The tab icon is single-colour line art: paint it a light leaf
    // green in every look (FAVICON_GREEN in timeTheme.ts).
    var img = new Image();
    img.onload = function () {
      var cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      var x = cv.getContext('2d');
      x.drawImage(img, 0, 0, 64, 64);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = '#d4eedb';
      x.fillRect(0, 0, 64, 64);
      document
        .querySelector('link[rel=icon]')
        .setAttribute('href', cv.toDataURL('image/png'));
    };
    img.src = '/assets/favicon.png';
  } catch (err) {
    /* keep the day look */
  }
})();
