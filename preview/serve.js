// Local preview server for index.html with every flow call mocked.
//
//   node preview/serve.js            -> http://localhost:8099/            (admin)
//                                       http://localhost:8099/?user=mod   (a Mod: no Kits tab)
//
// It serves a copy of index.html from memory with
//   1. every flow URL constant replaced by https://mock.invalid/<NAME>, so the
//      real Power Automate URLs never reach the browser, and
//   2. preview/kits-mock.js injected first, which answers those fake URLs.
// index.html on disk is never modified.
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PORT || 8099);
const URL_CONSTANTS = ["MAIN_TRACKER_LOAD_URL", "LOAD_URL", "LOG_EVENT_URL", "ISSUES_LOAD_URL", "ISSUES_LOG_URL", "KIT_LOAD_URL", "KIT_SWAP_LOG_URL", "HW_KIT_UPDATE_URL"];

function page(){
  let html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  URL_CONSTANTS.forEach(name => {
    const re = new RegExp("const " + name + " = \"[^\"]*\";");
    if (!re.test(html)) throw new Error("preview: couldn't find const " + name + " in index.html");
    html = html.replace(re, "const " + name + " = \"https://mock.invalid/" + name + "\";");
  });
  if (/powerplatform\.com|powerautomate\/automations/i.test(html)){
    throw new Error("preview: a real Power Automate URL is still present in the served page");
  }
  return html.replace("<head>", "<head>\n<script src=\"/__kits-mock.js\"></script>");
}

http.createServer((req, res) => {
  const pathname = req.url.split("?")[0];
  try {
    if (pathname === "/" || pathname === "/index.html"){
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(page());
    } else if (pathname === "/__kits-mock.js"){
      res.writeHead(200, { "Content-Type": "application/javascript", "Cache-Control": "no-store" });
      res.end(fs.readFileSync(path.join(__dirname, "kits-mock.js")));
    } else {
      res.writeHead(404); res.end("not found");
    }
  } catch (err){
    res.writeHead(500); res.end(String(err.message));
  }
}).listen(PORT, "127.0.0.1", () => console.log("Preview (all flows mocked) on http://localhost:" + PORT + "/"));
