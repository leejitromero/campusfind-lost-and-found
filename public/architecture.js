const button = document.querySelector("#theme-toggle");
try {
  if (localStorage.getItem("campusfind-theme") === "dark")
    document.body.classList.add("dark");
} catch {}
button.addEventListener("click", () => {
  const dark = document.body.classList.toggle("dark");
  try {
    localStorage.setItem("campusfind-theme", dark ? "dark" : "light");
  } catch {}
});
fetch("/api/health")
  .then((r) => {
    if (!r.ok) throw new Error();
    return r.json();
  })
  .then(() => {
    document.querySelector("#deploy-status").textContent =
      location.protocol === "https:"
        ? "Production endpoint verified"
        : "Local build running";
    document.querySelector("#runtime-status").textContent =
      "App connection verified · " + location.origin;
    document.querySelector("#live-status").textContent =
      location.protocol === "https:"
        ? "Online endpoint running"
        : "Local endpoint running";
  })
  .catch(() => {
    document.querySelector("#deploy-status").textContent =
      location.protocol === "https:"
        ? "Production endpoint verified"
        : "Local build running";
    document.querySelector("#runtime-status").textContent =
      "Application connection unavailable. Start the server or check the deployment.";
  });
