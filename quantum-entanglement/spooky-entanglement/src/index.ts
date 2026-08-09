import index from "./index.html";
import game from "./game.html";

const server = Bun.serve({
  port: 3000,
  routes: { "/": index, "/game": game },
  development: { hmr: true, console: true },
});

console.log(`BELL RUN → http://localhost:${server.port}`);
console.log(`SPOOKY SANDBOX → http://localhost:${server.port}/game`);
