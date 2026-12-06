const picker = document.querySelector("#comparison-view");
picker.addEventListener("change", () => {
  const v = picker.value;
  for (const phase of ["before", "after"])
    document.querySelector("#" + phase + "-image").src =
      "/evidence/" +
      (v === "feature" ? "feature-" + phase : phase + "-" + v) +
      ".png";
});
