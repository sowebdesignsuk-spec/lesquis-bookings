/*!
 * Les Quis booking widget embed.
 * Usage (e.g. in an Elementor "HTML" widget on lesquis.com):
 *   <div id="lesquis-booking"></div>
 *   <script src="https://bookings.lesquis.com/embed.js" async></script>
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

  var iframe = document.createElement("iframe");
  iframe.src = origin + "/widget";
  iframe.title = "Les Quis booking enquiry";
  iframe.loading = "lazy";
  iframe.setAttribute("scrolling", "no");
  iframe.style.cssText = "display:block;width:100%;min-height:520px;border:0;overflow:hidden;background:transparent";
  target.appendChild(iframe);

  window.addEventListener("message", function (e) {
    if (e.origin !== origin || e.source !== iframe.contentWindow || !e.data) return;
    if (e.data.type === "lq-widget-height" && typeof e.data.height === "number") {
      iframe.style.height = Math.max(320, Math.min(6000, e.data.height)) + "px";
    }
    if (e.data.type === "lq-widget-scroll") {
      var top = iframe.getBoundingClientRect().top + window.pageYOffset - 100;
      window.scrollTo({ top: top, behavior: "smooth" });
    }
  });
})();
