/* Cloudflare Turnstile on Ghost's sign-up and sign-in (Puppi3's Creator Kit; the Traefik plugin "turnstile").
 *
 * Portal (its pop-up and every data-members-form) sends sign-ups and sign-ins with the page's own fetch, as a POST to
 * /members/api/send-magic-link/. This wraps fetch so that request alone gets a fresh Turnstile token in a header,
 * which Traefik checks with Cloudflare before Ghost sends any mail. The rest of the page's requests are untouched.
 * The site key comes from Traefik (a GET on the same path): with Turnstile off that's Ghost's 404, and requests go
 * as they are. Cloudflare's script loads only when someone signs up or signs in. The widget stays invisible unless
 * Cloudflare wants the visitor to click; then it shows under the submit button of the data-members-form just sent
 * (below the button's row when the button sits beside the email field), else (Portal's pop-up, an iframe) at the
 * bottom of the screen, inside an open modal dialog if there is one.
 * The same file is the kit theme's (default.hbs) and can go in Settings -> Code injection for another theme. */
(function () {
  'use strict';
  var plain = window.fetch;
  if (typeof plain !== 'function' || window.siteTurnstile) {
    return; // no fetch, or already wrapped (the theme's copy and a code-injection one)
  }
  window.siteTurnstile = true;

  var SEND = /\/members\/api\/send-magic-link\/?$/i;
  var INTEGRITY = /\/members\/api\/integrity-token\/?$/i;
  var API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=siteTurnstileReady';
  var config = null; // a promise of {siteKey, header}, or of null when Turnstile is off
  var script = null; // a promise of window.turnstile
  var box = null;
  var widget = null;
  var waiting = null; // the challenge still waiting for the visitor, to drop if another one replaces it
  var shared = null; // the sign-up under way {body, response}: a second click on its button joins it
  var sentForm = null; // the data-members-form last submitted, and when
  var sentAt = 0;

  document.addEventListener(
    'submit',
    function (e) {
      if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-members-form')) {
        sentForm = e.target;
        sentAt = Date.now();
      }
    },
    true
  );

  // A sign-up's body less what changes on every click (Ghost's integrityToken), to tell a second click on the same one
  function sameSignUp(body) {
    try {
      var o = JSON.parse(body);
      if (o && typeof o === 'object') {
        delete o.integrityToken;
        return JSON.stringify(o);
      }
    } catch (e) {}
    return body;
  }

  // Where the box goes: under the submit button of the form just sent (below its row when it sits beside the email
  // field), else fixed at the bottom of the screen, in an open modal dialog if any (the page behind can't be clicked)
  function place() {
    var form = sentForm && Date.now() - sentAt < 15000 && sentForm.isConnected ? sentForm : null;
    if (!form) {
      box.style.cssText =
        'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;max-width:100%';
      (document.querySelector('dialog[open]') || document.body).appendChild(box);
      return false;
    }
    box.style.cssText = 'display:block;max-width:100%';
    var button = form.querySelector('[type="submit"], button:not([type])');
    var after = button || form.lastChild;
    var row = function (el) {
      var cs = window.getComputedStyle(el);
      var flexRow = cs.display.indexOf('flex') >= 0 && cs.flexDirection.indexOf('column') < 0;
      var gridRow = cs.display.indexOf('grid') >= 0 && cs.gridTemplateColumns.trim().split(/\s+/).length > 1;
      return flexRow || gridRow;
    };
    while (after && after.parentNode && after.parentNode !== form.parentNode && row(after.parentNode)) {
      after = after.parentNode; // a row: go below it, not beside the button
    }
    if (!after || !after.parentNode) {
      form.appendChild(box);
    } else {
      after.parentNode.insertBefore(box, after.nextSibling);
    }
    return true;
  }

  function urlOf(input) {
    var u = typeof input === 'string' || input instanceof URL ? String(input) : input && input.url;
    try {
      return new URL(u, location.href);
    } catch (e) {
      return null;
    }
  }

  function methodOf(input, init) {
    var m = (init && init.method) || (input && typeof input === 'object' && input.method) || 'GET';
    return String(m).toUpperCase();
  }

  // What Traefik says: the site key, or nothing (Turnstile off); asked once a page
  function siteConfig(url) {
    if (!config) {
      config = plain
        .call(window, url, { method: 'GET', credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (body) {
          return body && body.turnstile && body.turnstile.siteKey ? body.turnstile : null;
        })
        .catch(function () {
          config = null; // ask again next time
          return null;
        });
    }
    return config;
  }

  function loadTurnstile() {
    if (window.turnstile) {
      return Promise.resolve(window.turnstile);
    }
    if (!script) {
      script = new Promise(function (resolve, reject) {
        window.siteTurnstileReady = function () {
          resolve(window.turnstile);
        };
        var s = document.createElement('script');
        s.src = API;
        s.async = true;
        s.onerror = function () {
          script = null;
          reject(new Error('Turnstile did not load'));
        };
        document.head.appendChild(s);
      });
    }
    return script;
  }

  // One fresh token: a token works once, so each request gets its own widget run
  function token(cfg) {
    return loadTurnstile().then(function (ts) {
      return new Promise(function (resolve, reject) {
        if (!box) {
          box = document.createElement('div');
          box.className = 'site-turnstile';
        }
        var inForm = place(); // in a form: as wide as the form (300px at least), else Cloudflare's usual 300x65
        if (waiting) {
          waiting(new Error('Replaced by a newer sign-up')); // sent without a token at once, not after 2 minutes
        }
        if (widget !== null) {
          try {
            ts.remove(widget);
          } catch (e) {}
          widget = null;
        }
        var done = false;
        var timer = setTimeout(function () {
          finish(new Error('Turnstile took too long'));
        }, 120000);
        function finish(err, value) {
          if (done) {
            return;
          }
          done = true;
          if (waiting === finish) {
            waiting = null;
          }
          clearTimeout(timer);
          if (err) {
            reject(err);
          } else {
            resolve(value);
          }
        }
        widget = ts.render(box, {
          sitekey: cfg.siteKey,
          action: 'members-email',
          appearance: 'interaction-only',
          'response-field': false,
          size: inForm ? 'flexible' : 'normal',
          'before-interactive-callback': function () {
            box.style.margin = box.style.position === 'fixed' ? '' : '12px 0';
          },
          callback: function (value) {
            finish(null, value);
            var shown = box;
            setTimeout(function () {
              shown.style.display = 'none'; // no "Success!" left beside the form's own answer (place() shows it again)
            }, 1500);
          },
          'error-callback': function (code) {
            finish(new Error('Turnstile error ' + code));
            return true;
          },
          'expired-callback': function () {
            finish(new Error('Turnstile token expired'));
          },
          'timeout-callback': function () {
            finish(new Error('Turnstile challenge timed out'));
          }
        });
        waiting = finish;
      });
    });
  }

  window.fetch = function (input, init) {
    var args = arguments;
    var url = urlOf(input);
    if (!url || url.origin !== location.origin) {
      return plain.apply(window, args);
    }
    // Portal asks for an integrity token just before it sends: get Turnstile ready meanwhile
    if (INTEGRITY.test(url.pathname)) {
      siteConfig(url.href.replace(INTEGRITY, '/members/api/send-magic-link/')).then(function (cfg) {
        if (cfg) {
          loadTurnstile().catch(function () {});
        }
      });
      return plain.apply(window, args);
    }
    if (!SEND.test(url.pathname) || methodOf(input, init) !== 'POST') {
      return plain.apply(window, args);
    }
    // Clicked again while the first is still waiting for its check: the same request, so one answer for both
    var body = init && typeof init.body === 'string' ? sameSignUp(init.body) : null;
    if (shared && body !== null && shared.body === body) {
      return shared.response.then(function (res) {
        return res.clone();
      });
    }
    var response = siteConfig(url.href).then(function (cfg) {
      if (!cfg) {
        return plain.apply(window, args);
      }
      return token(cfg).then(
        function (value) {
          var req = new Request(input, init);
          req.headers.set(cfg.header || 'CF-Turnstile-Response', value);
          return plain.call(window, req);
        },
        function () {
          // sent without one: Traefik refuses it with a message Portal shows
          return plain.apply(window, args);
        }
      );
    });
    if (body === null) {
      return response;
    }
    var mine = { body: body, response: response };
    shared = mine;
    var done = function () {
      if (shared === mine) {
        shared = null; // answered: another click is a new sign-up, with a new check
      }
    };
    response.then(done, done);
    return response.then(function (res) {
      return res.clone(); // each caller its own copy: the first may read it before the second's arrives
    });
  };
})();
