/* /start/: show the steps for one kind of computer, and copy the line.
   With scripting off both sets are shown, each one labelled. */
(function () {
  var buttons = document.querySelectorAll("[data-os]");
  function pick(os) {
    document.querySelectorAll("[data-for]").forEach(function (part) {
      part.hidden = part.getAttribute("data-for") !== os;
    });
    buttons.forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-os") === os));
    });
  }
  buttons.forEach(function (button) {
    button.addEventListener("click", function () { pick(button.getAttribute("data-os")); });
  });
  pick(/Windows/i.test(navigator.userAgent) ? "windows" : "mac");

  document.querySelectorAll("[data-copy]").forEach(function (button) {
    button.addEventListener("click", function () {
      navigator.clipboard.writeText(button.getAttribute("data-copy")).then(function () {
        button.textContent = "Copied";
        setTimeout(function () { button.textContent = "Copy"; }, 2000);
      }, function () {
        // Not allowed to copy here: select it, so the usual keys work.
        getSelection().selectAllChildren(button.previousElementSibling);
      });
    });
  });
})();
