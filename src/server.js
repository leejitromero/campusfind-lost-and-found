import app from "./app.js";
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () =>
  console.log(`CampusFind is running at http://localhost:${port}`),
);
server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? "Port already in use. Stop the existing server or choose another PORT."
      : error.message,
  );
  process.exitCode = 1;
});
