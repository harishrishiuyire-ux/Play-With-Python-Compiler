// Runs before the page draws, so the chosen theme never flashes.
try {
  const saved = localStorage.getItem("theme");
  document.documentElement.dataset.theme =
    saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
} catch {
  document.documentElement.dataset.theme = "light";
}
