(function () {
  var root = document.querySelector("[data-tabs]");
  if (!root) return;

  var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
  var panels = Array.prototype.slice.call(root.querySelectorAll('[role="tabpanel"]'));

  function show(id, updateHash) {
    tabs.forEach(function (tab) {
      var on = tab.getAttribute("aria-controls") === id;
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
    });
    panels.forEach(function (panel) {
      panel.hidden = panel.id !== id;
    });
    if (updateHash) {
      history.replaceState(null, "", "#" + id.replace(/^panel-/, ""));
    }
  }

  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      show(tab.getAttribute("aria-controls"), true);
    });
    tab.addEventListener("keydown", function (event) {
      var index = tabs.indexOf(tab);
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        var next = event.key === "ArrowRight" ? index + 1 : index - 1;
        if (next < 0) next = tabs.length - 1;
        if (next >= tabs.length) next = 0;
        tabs[next].focus();
        show(tabs[next].getAttribute("aria-controls"), true);
      }
    });
  });

  var hash = (location.hash || "").replace(/^#/, "");
  var match = tabs.filter(function (tab) {
    return tab.id === "tab-" + hash || tab.getAttribute("aria-controls") === "panel-" + hash;
  })[0];
  show(match ? match.getAttribute("aria-controls") : tabs[0].getAttribute("aria-controls"), false);
})();
