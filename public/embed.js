/*!
 * Les Quis booking widget embed.
 * Usage (e.g. in an Elementor "HTML" widget on lesquis.com):
 *   <div id="lesquis-booking"></div>
 *   <script src="https://bookings.lesquis.com/embed.js" async></script>
 *
 * Also passes ad attribution (Facebook click id, UTM tags, Meta browser cookies) to the
 * widget, and when an enquiry is sent fires the Meta Pixel "Lead" event (if the page has
 * the Pixel) with the same event ID the server sends, so Meta counts it once.
 * Google Analytics ids (_ga cookies) are passed on too, so server-sent GA4 events join the
 * visitor's session.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var origin = new URL(script.src).origin;
  var target = document.getElementById("lesquis-booking");
  if (!target) {
    target = document.createElement("div");
    target.id = "lesquis-booking";
    script.parentNode.insertBefore(target, script);
  }
  if (target.getAttribute("data-lq-ready")) return;
  target.setAttribute("data-lq-ready", "1");

  // ---- Attribution -------------------------------------------------------
  var STORE = "lq_attribution";
  var KEYS = ["fbclid", "gclid", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  function cookie(name) {
    var m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : undefined;
  }
  function attribution() {
    var a = {};
    var saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORE) || "null");
      if (saved && Date.now() - saved.at > 28 * 864e5) saved = null; // Meta's 28-day window
    } catch (e) {}
    var params = new URLSearchParams(location.search);
    var fresh = {};
    var hasFresh = false;
    KEYS.forEach(function (k) {
      var v = params.get(k);
      if (v) {
        fresh[k] = v;
        hasFresh = true;
      }
    });
    if (hasFresh) {
      try {
        localStorage.setItem(STORE, JSON.stringify({ at: Date.now(), v: fresh }));
      } catch (e) {}
    }
    var src = hasFresh ? fresh : (saved && saved.v) || {};
    KEYS.forEach(function (k) {
      if (src[k]) a[k] = src[k];
    });
    // Google Analytics: client id from _ga ("GA1.1.<id>"), session id from _ga_<container>.
    var ga = cookie("_ga");
    var gaMatch = ga && ga.match(/^GA\d\.\d+\.(\d+\.\d+)$/);
    if (gaMatch) a.ga_client_id = gaMatch[1];
    var gsMatch = document.cookie.match(/(?:^|; )_ga_[A-Z0-9]+=(GS[12]\.\d+\.s?(\d+))/);
    if (gsMatch) a.ga_session_id = gsMatch[2];
    var fbp = cookie("_fbp");
    var fbc = cookie("_fbc");
    if (fbp) a.fbp = fbp;
    if (fbc) a.fbc = fbc;
    a.page = location.href.slice(0, 500);
    if (document.referrer) a.referrer = document.referrer.slice(0, 500);
    return a;
  }

  var iframe = document.createElement("iframe");
  // Hash, not query: it never reaches server logs.
  iframe.src = origin + "/widget#a=" + encodeURIComponent(JSON.stringify(attribution()));
  iframe.title = "Les Quis booking enquiry";
  iframe.loading = "lazy";
  iframe.setAttribute("scrolling", "no");
  iframe.style.cssText = "display:block;width:100%;min-height:560px;border:0;overflow:hidden;background:transparent";
  target.appendChild(iframe);

  window.addEventListener("message", function (e) {
    if (e.origin !== origin || e.source !== iframe.contentWindow || !e.data) return;
    if (e.data.type === "lq-widget-height" && typeof e.data.height === "number") {
      iframe.style.height = Math.max(320, Math.min(6000, e.data.height)) + "px";
    }
    if (e.data.type === "lq-widget-scroll") {
      var top = iframe.getBoundingClientRect().top + window.pageYOffset - 100;
      if (iframe.getBoundingClientRect().top < 0 || iframe.getBoundingClientRect().top > window.innerHeight * 0.6) {
        window.scrollTo({ top: top, behavior: "smooth" });
      }
    }
    if (e.data.type === "lq-lead" && typeof e.data.eventId === "string") {
      var data = { currency: "GBP", content_name: "Booking enquiry" };
      if (typeof e.data.value === "number") data.value = e.data.value;
      if (typeof window.fbq === "function") {
        try {
          window.fbq("track", "Lead", data, { eventID: e.data.eventId });
        } catch (err) {}
      }
      // GA4: if our server already sends generate_lead, don't count it twice from the browser.
      if (!e.data.ga4Server && typeof window.gtag === "function") {
        try {
          window.gtag("event", "generate_lead", data);
        } catch (err) {}
      }
      if (Array.isArray(window.dataLayer)) {
        window.dataLayer.push({ event: "lq_enquiry", lq_waitlist: !!e.data.waitlist, value: data.value, currency: "GBP" });
      }
    }
  });
})();
