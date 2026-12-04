// Local-preview mock for the Kits tab. NOT part of the deployed site: only
// preview/serve.js loads it, and it injects it into a copy of index.html in
// memory. Every flow URL in the page is rewritten to https://mock.invalid/<NAME>
// before the page runs, and fetch below refuses anything else, so a preview can
// never reach a real Power Automate flow.
//
// All data here is fake: fake users, fake serials, made-up device ids. The kit
// grid uses the owner's asset numbers. The exception to "made up" is the case
// the owner called out, kept so the duplicate-tag case is exercised: DC0API is
// both id 261 (in Kit 2) and id 189 (a spare) in the tracker.
//
// Query string:  ?user=admin (default) | mod      who is signed in
//                ?kitlog=504 | 500 | 409          make the swap-log call fail
//                ?hwupdate=504 | 500 | 409        make the tracker KitUpdate call fail
//                ?issuelog=500                    make the Device Issue call fail
//                ?prereconcile=1                  tracker as it is BEFORE the go-live reconciliation
//                ?kitload=500                     make the roster load fail (Check Out hint must vanish silently)
//                ?nomacout=1                      empty checkout log (so Check Out still wants a MacBook)
(function(){
  const params = new URLSearchParams(location.search);
  const who = params.get("user") === "mod" ? "mod" : "admin";
  const failMode = { kitlog: params.get("kitlog") || "", hwupdate: params.get("hwupdate") || "", issuelog: params.get("issuelog") || "", kitload: params.get("kitload") || "" };

  const CREDENTIALS = [
    { name: "Demo Admin", login: "demo-admin", role: "Admin " },   // trailing space on purpose
    { name: "Demo Mod",   login: "demo-mod",   role: "mod" }       // lower case on purpose
  ];
  const me = CREDENTIALS.find(c => c.login === "demo-" + who);
  localStorage.setItem("checkinout-auth-v1", JSON.stringify({ name: me.name, login: me.login, role: me.role }));
  sessionStorage.setItem("checkinout-role-v1", "Moderating");
  sessionStorage.setItem("checkinout-partner-v1", who === "admin" ? "Demo Mod" : "Demo Admin");
  sessionStorage.setItem("checkinout-onboarding-v1", "1");

  const MODEL = { mac: "MacBook", ssd: "8 TB SSD", mic: "Ambi-Mic", cam: "Insta 360 X5", rw: "Radio Wave Transmitter" };
  const SLOT_NAMES = ["SSD", "Ambi-Mic", "Camera", "Radio Wave Transmitter", "Paired MacBook 1", "Paired MacBook 2"];
  const SLOT_MODEL = [MODEL.ssd, MODEL.mic, MODEL.cam, MODEL.rw, MODEL.mac, MODEL.mac];
  // Roster seed. Required items: SSD from the tracker's kit column, the rest from
  // the N:Q grid (K1/K2 transmitters already resolved: grid text DC0BTW / DC0BTV
  // -> DC0BTU, and DC0API = tracker id 261). Then the two paired MacBooks.
  const GRID = {
    "Kit 1": ["DC0AQF", "DC0APE", "DC0ANQ", "DC0BTU", "DC0ALU", "DC0ALQ"],
    "Kit 2": ["DC0AQG", "DC0APL", "DC0AKV", "DC0API", "DC0AK9", "DC0AN1"],
    "Kit 3": ["DC0ALJ", "DC0AL8", "DC0AMA", "DC0AOM", "DC0AND", "DC0AAA"],
    "Kit 4": ["DC0ANL", "DC0AM8", "DC0AOE", "DC0APG", "DC0ALV", "DC0AK8"],
    "Kit 5": ["DC0AM0", "DC0AK0", "DC0AON", "DC0APN", "DC0AMP", "DC0AN3"]
  };
  const SPECIAL = { "DC0API": { id: "261", serial: "0724A177B0064" }, "DC0BTU": { id: "9001", serial: "FAKE-SN-DC0BTU" } };
  // ?prereconcile=1 starts the tracker the way it is before go-live: the four
  // devices below still carry the kit, and their replacements do not.
  const PRE = params.get("prereconcile") === "1";

  const devices = [], rosterRows = [];
  let nextId = 200;
  Object.keys(GRID).forEach(kit => GRID[kit].forEach((tag, i) => {
    const sp = SPECIAL[tag] || {};
    const id = sp.id || String(nextId++);
    const serial = sp.serial || "FAKE-SN-" + tag;
    const paired = i >= 4;
    devices.push({ id: id, tag: tag, model: SLOT_MODEL[i], serial: serial, status: "inuse", bucket: "Sesame",
      location: "NV.LasVegas", kit: paired ? "" : "Sesame " + kit });
    rosterRows.push({ "Kit": kit, "Slot": SLOT_NAMES[i], "Device": SLOT_MODEL[i], "Serial Number": serial, "Asset #": tag + " ",
      "Device Ref": id, "Status": "Active", "Updated": "", "Updated By": "", "Last Swap Id": "" });
  }));
  // The devices the roster replaced (owner's go-live list), now ordinary lab spares.
  const replaced = [["DC0APJ", MODEL.mic, "Sesame Kit 1", "DC0APE"], ["DC0AAH", MODEL.mic, "Sesame Kit 3", "DC0AL8"],
                    ["DC0APC", MODEL.rw, "Sesame Kit 4", "DC0APG"], ["DC0ANF", MODEL.cam, "Sesame Kit 5", "DC0AON"]];
  replaced.forEach(([tag, model, oldKit, replacement], i) => {
    devices.push({ id: String(150 + i), tag: tag, model: model, serial: "FAKE-SN-" + tag, status: "instock", bucket: "Sesame",
      location: "NV.LasVegas", kit: PRE ? oldKit : "" });
    if (PRE) devices.find(d => d.tag === replacement).kit = "";
  });
  if (PRE){ devices.find(d => d.id === "9001").kit = ""; devices.find(d => d.id === "261").kit = ""; }

  const spare = (id, tag, model, extra) => devices.push(Object.assign({ id: id, tag: tag, model: model, serial: "FAKE-SN-" + tag,
    status: "instock", bucket: "Sesame", location: "NV.LasVegas", kit: "" }, extra || {}));
  spare("501", "SPARE-MB-01", MODEL.mac);
  spare("502", "SPARE-MB-02", MODEL.mac);
  spare("503", "SPARE-MB-03", MODEL.mac, { status: "inuse" });             // inuse is still a spare
  spare("505", "SPARE-SSD-01", MODEL.ssd);
  spare("506", "SPARE-SSD-02", MODEL.ssd);
  spare("511", "SPARE-MIC-01", MODEL.mic);
  spare("512", "SPARE-MIC-02", MODEL.mic);
  spare("507", "", MODEL.mic, { serial: "FAKE-SN-NOTAG-507" });                  // no asset tag recorded: card shows the serial only
  spare("521", "SPARE-CAM-01", MODEL.cam);
  spare("522", "SPARE-CAM-02", MODEL.cam);
  spare("531", "SPARE-RW-01", MODEL.rw);
  spare("189", "DC0API", MODEL.rw, { serial: "FAKE-SN-DC0API-189" });      // same TAG as kit 2's id 261: must still be a spare
  // Decoys that must NOT show up as spares:
  spare("590", "SPARE-MB-OUT", MODEL.mac);                                  // checked out below
  spare("591", "SPARE-MIC-ISSUE", MODEL.mic);                               // open device issue below
  spare("592", "SPARE-CAM-RENO", MODEL.cam, { location: "Reno Hub" });      // wrong location
  spare("593", "OTHER-MB-01", MODEL.mac, { bucket: "Other Project" });      // wrong project
  spare("594", "SPARE-SSD-4TB", "SSD 4TB");                                 // not the 8 TB SSD a kit takes
  spare("595", "SPARE-MB-DEAD", MODEL.mac, { status: "broken", location: "Reno Hub" }); // broken, elsewhere
  spare("596", "SPARE-MIC-OLD", MODEL.mic, { kit: "Some Other Kit" });      // already in a (different) kit
  spare("597", "SPARE-MB-LOOK", "MacBook Pro 14");                          // model is not exactly "MacBook"

  const logRows = [
    { "Swap ID": "ksw-demo-seed-1", "Date/Time": "12/1/2026, 9:12:03 AM PST", "Admin": "Demo Admin", "Action": "replace",
      "Kit": "Kit 4", "Slot": "Camera", "Old Device": MODEL.cam, "Old Asset #": "SEED-OLD", "Old Device Ref": "9999",
      "New Device": MODEL.cam, "New Asset #": "DC0AOE", "New Device Ref": devices.find(d => d.tag === "DC0AOE").id,
      "Displaced To": "spares", "Reason": "Lens scratched; swapped for the lab spare (sample row)" }
  ];

  const checkoutLog = [{ id: "evt-mock-1", checkoutId: "co-mock-1", eventType: "checkout", ts: "12/4/2026, 8:00:00 AM",
    modName: "Demo Mod", deviceId: "590", tag: "SPARE-MB-OUT", model: MODEL.mac, serial: "FAKE-SN-SPARE-MB-OUT",
    project: "Sesame", location: "NV.LasVegas", destination: "", partner: "", condition: "Good", notes: "", sessionRole: "Moderating" }];
  const issues = [{ "Report ID": "iss-mock-1", "Date/Time Reported": "12/3/2026, 4:10:00 PM PST", "Reported By": "Demo Mod",
    "Project": "Sesame", "Location": "NV.LasVegas", "Device SN": "FAKE-SN-SPARE-MIC-ISSUE", "Asset Tag": "SPARE-MIC-ISSUE",
    "Device Type": MODEL.mic, "Description of Issue": "Crackles on one channel (sample)", "Session/Context": "Other",
    "Status": "Open", "Resolution Notes": "", "Device Ref": "591", "Partner": "" }];

  window.__kitPosts = [];     // every call to the swap-log URL
  window.__hwPosts = [];      // every call to the tracker KitUpdate URL
  window.__issuePosts = [];   // every call to the Device Issue URL
  window.__otherPosts = [];   // any other POST the page made (should stay empty during Kits tests)

  const norm = v => String(v || "").trim().toLowerCase();
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { "Content-Type": "application/json" } });

  // Same rules as HWTracker-KitUpdate.OfficeScript.ts.
  function applyHwUpdate(body){
    const items = body.items || [];
    const plan = [];
    for (const it of items){
      const rows = devices.filter(d => String(d.id) === String(it.id));
      if (rows.length !== 1) return { status: "conflict", detail: "id " + it.id + (rows.length ? " appears more than once" : " not found") };
      const d = rows[0];
      const kitDone = it.newKit === null || norm(d.kit) === norm(it.newKit);
      const statusDone = !it.newStatus || norm(d.status) === norm(it.newStatus);
      if (kitDone && statusDone) continue;
      if (it.expectedKit !== null && norm(d.kit) !== norm(it.expectedKit)) return { status: "conflict", detail: "id " + it.id + " kit is '" + d.kit + "', expected '" + it.expectedKit + "'" };
      plan.push([d, it]);
    }
    if (!plan.length) return { status: "already-applied" };
    plan.forEach(([d, it]) => { if (it.newKit !== null) d.kit = it.newKit; if (it.newStatus) d.status = it.newStatus; });
    return { status: "applied" };
  }

  // Same rules as KitSwap-Log.OfficeScript.ts (identity = Device Ref).
  function applyKitLog(p){
    if (logRows.some(r => r["Swap ID"] === p.id)) return { status: "duplicate" };
    const row = (kit, slot) => rosterRows.find(r => r["Kit"] === kit && norm(r["Slot"]) === norm(slot));
    const expect = (kit, slot, ref) => {
      const r = row(kit, slot);
      if (!r) return "unknown slot " + kit + " / " + slot;
      const cur = r["Status"] === "Empty" ? "" : String(r["Device Ref"]).trim();
      return cur === String(ref).trim() ? "" : kit + " / " + slot + " changed (expected '" + ref + "', found '" + cur + "')";
    };
    const set = (kit, slot, name, serial, tag, ref) => {
      const r = row(kit, slot), empty = !(name || tag || serial || ref);
      Object.assign(r, { "Device": name, "Serial Number": serial, "Asset #": tag, "Device Ref": ref,
        "Status": empty ? "Empty" : "Active", "Updated": p.ts, "Updated By": p.admin, "Last Swap Id": p.id });
    };
    let bad = "";
    if (["replace", "fill", "move"].includes(p.action)) bad = expect(p.kit, p.slot, p.oldRef);
    if (!bad && p.action === "move") bad = expect(p.fromKit, p.fromSlot, p.newRef);
    if (!bad && (p.action === "broken" || p.action === "remove") && p.kit) bad = expect(p.kit, p.slot, p.oldRef);
    if (bad) return { status: "conflict", detail: bad };
    if (!String(p.reason || "").trim()) return { status: "conflict", detail: "reason is required" };
    if (p.action === "replace" || p.action === "fill") set(p.kit, p.slot, p.newDevice, p.newSerial, p.newTag, p.newRef);
    if (p.action === "move"){
      set(p.kit, p.slot, p.newDevice, p.newSerial, p.newTag, p.newRef);
      if (p.displacedTo === "swap") set(p.fromKit, p.fromSlot, p.oldDevice, p.oldSerial, p.oldTag, p.oldRef);
      else set(p.fromKit, p.fromSlot, "", "", "", "");
    }
    if ((p.action === "broken" || p.action === "remove") && p.kit) set(p.kit, p.slot, "", "", "", "");
    logRows.push({ "Swap ID": p.id, "Date/Time": p.ts, "Admin": p.admin, "Action": p.action, "Kit": p.kit, "Slot": p.slot,
      "Old Device": p.oldDevice, "Old Serial Number": p.oldSerial, "Old Asset #": p.oldTag, "Old Device Ref": p.oldRef,
      "New Device": p.newDevice, "New Serial Number": p.newSerial, "New Asset #": p.newTag, "New Device Ref": p.newRef,
      "From Kit": p.fromKit, "From Slot": p.fromSlot, "Displaced To": p.displacedTo, "Reason": p.reason });
    return { status: "applied" };
  }

  // What the real flows return: { status: "<script result>" } with 200, 409
  // (conflict: / invalid:) or 500. Load returns the connector's rows: header
  // names as keys, plus Excel's '@odata.etag' and 'ItemInternalId', and a table
  // with nothing in it comes back as one all-empty row. ?numrefs=1 makes Device
  // Ref arrive as a number, as it would if the column were not formatted as text.
  const NUMREFS = params.get("numrefs") === "1";
  const LOG_KEYS = ["Swap ID", "Date/Time", "Admin", "Action", "Kit", "Slot", "Old Device", "Old Serial Number", "Old Asset #",
    "Old Device Ref", "New Device", "New Serial Number", "New Asset #", "New Device Ref", "From Kit", "From Slot", "Displaced To", "Reason"];
  const decorate = (rows, refKeys) => rows.map((r, i) => {
    const o = Object.assign({}, r);
    refKeys.forEach(k => { if (NUMREFS && /^\d+$/.test(String(o[k]))) o[k] = Number(o[k]); });
    o["@odata.etag"] = "\"mock-etag-" + i + "\"";
    o["ItemInternalId"] = "mock-internal-" + i;
    return o;
  });
  function loadBody(){
    const blank = {}; LOG_KEYS.forEach(k => { blank[k] = ""; });
    blank["HW Check In/Out"] = ""; blank["Current Kits"] = "";
    const log = decorate(logRows, ["Old Device Ref", "New Device Ref"]);
    log.forEach(r => { r["HW Check In/Out"] = false; r["Current Kits"] = false; });
    return { roster: decorate(rosterRows, ["Device Ref"]), log: log.concat([decorate([blank], [])[0]]) };
  }
  function replyStatus(out){
    const refused = out.status === "conflict";
    const text = refused ? "conflict: " + (out.detail || "") : out.status;
    return json({ status: text }, refused ? 409 : 200);
  }

  window.__mock = { devices: devices, rosterRows: rosterRows, logRows: logRows, issues: issues };

  window.fetch = async function(url, opts){
    const m = String(url).match(/^https:\/\/mock\.invalid\/([A-Z_]+)$/);
    if (!m) throw new TypeError("Blocked non-mock network call from preview: " + url);
    const name = m[1];
    await new Promise(r => setTimeout(r, 60));
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    switch (name){
      case "MAIN_TRACKER_LOAD_URL": return json({ devices: JSON.parse(JSON.stringify(devices)), projects: [{ name: "Sesame", archived: "false" }] });
      case "LOAD_URL": return json({ credentials: CREDENTIALS, checkoutLog: params.get("nomacout") === "1" ? [] : checkoutLog, destinations: [{ name: "Demo Studio" }] });
      case "ISSUES_LOAD_URL": return json({ issues: issues });
      case "ISSUES_LOG_URL": {
        window.__issuePosts.push(body);
        if (failMode.issuelog) return new Response("", { status: Number(failMode.issuelog) });
        issues.push({ "Report ID": body.id, "Date/Time Reported": body.ts, "Reported By": body.reportedBy, "Project": body.project,
          "Location": body.location, "Device SN": body.serial, "Asset Tag": body.tag, "Device Type": body.deviceType,
          "Description of Issue": body.description, "Session/Context": body.context, "Status": body.status, "Resolution Notes": "",
          "Device Ref": body.deviceRef, "Partner": body.partner });
        return new Response("", { status: 200 });
      }
      case "KIT_LOAD_URL": if (failMode.kitload) return new Response("", { status: Number(failMode.kitload) }); window.__kitLoads = (window.__kitLoads || 0) + 1; return json(loadBody());
      case "HW_KIT_UPDATE_URL": {
        window.__hwPosts.push(body);
        if (failMode.hwupdate) return new Response("", { status: Number(failMode.hwupdate) });
        const out = applyHwUpdate(body);
        return replyStatus(out);
      }
      case "KIT_SWAP_LOG_URL": {
        window.__kitPosts.push(body);
        if (failMode.kitlog) return new Response("", { status: Number(failMode.kitlog) });
        const out = applyKitLog(body);
        return replyStatus(out);
      }
      default:
        window.__otherPosts.push({ name: name, body: body });
        return new Response("", { status: 200 });
    }
  };
})();
