// CI guard: the demo in docs/ must run exactly the code that `npm run build` produces, and its data must exist.
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
let bad = 0;
for (const f of readdirSync("dist").filter((f) => f.endsWith(".js"))) {
  if (!existsSync(`docs/lib/${f}`) || readFileSync(`dist/${f}`, "utf8") !== readFileSync(`docs/lib/${f}`, "utf8")) {
    console.error(`docs/lib/${f} is out of date, run npm run demo`);
    bad++;
  }
}
const data = "docs/data/btcusdt-2026-12-06.csv.gz";
if (!existsSync(data)) { console.error(`missing ${data}`); bad++; }
else if (statSync(data).size > 2 * 1024 * 1024) { console.error(`${data} is over 2 MB`); bad++; }
if (!readFileSync("docs/index.html", "utf8").includes(data.replace("docs/", ""))) { console.error("docs/index.html does not load the sample"); bad++; }
if (bad) process.exit(1);
console.log("docs ok");
