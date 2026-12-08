(() => {
  "use strict";

  const menuToggle = document.querySelector("#menu-toggle");
  const navigation = document.querySelector("#site-nav");

  menuToggle.addEventListener("click", () => {
    const expanded = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!expanded));
    navigation.classList.toggle("open", !expanded);
  });

  navigation.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      menuToggle.setAttribute("aria-expanded", "false");
      navigation.classList.remove("open");
    }
  });

  document.querySelectorAll("[data-copy-target]").forEach((button) => {
    button.addEventListener("click", async () => {
      const citation = document.getElementById(button.dataset.copyTarget);
      const status = document.querySelector("#citation-copy-status");
      if (!citation || !status) {
        throw new Error("The citation copy control is missing its citation text or status element.");
      }

      try {
        await navigator.clipboard.writeText(citation.textContent);
        status.textContent = `${button.dataset.format} citation copied.`;
      } catch {
        status.textContent = "Copy failed. Select and copy the citation text manually.";
      }
    });
  });
})();
