// Local-preview mock for the Kits tab. NOT part of the deployed site: only
// preview/serve.js loads it, and it injects it into a copy of index.html in
// memory. Every flow URL in the page is rewritten to https://mock.invalid/<NAME>
// before the page runs, and fetch below refuses anything else, so a preview can
// never reach a real Power Automate flow.
//
// All data here is fake. The kit grid is the owner-confirmed roster layout with
// asset numbers; there are no real names or e-mail addresses.
//
// Query string:  ?user=admin (default) | mod      who is signed in
//                ?kitlog=504 | 500 | 409          make the swap-log call fail
(function(){
  const params = new URLSearchParams(location.search);
  const who = params.get("user") === "mod" ? "mod" : "admin";
  const kitLogFail = params.get("kitlog") || "";

  const CREDENTIALS = [
    { name: "Demo Admin", login: "demo-admin", role: "Admin " },   // trailing space on purpose
    { name: "Demo Mod",   login: "demo-mod",   role: "mod" }       // lower case on purpose
  ];
  const me = CREDENTIALS.find(c => c.login === "demo-" + who);
  localStorage.setItem("checkinout-auth-v1", JSON.stringify({ name: me.name, login: me.login, role: me.role }));
  sessionStorage.setItem("checkinout-role-v1", "Moderating");
  sessionStorage.setItem("checkinout-partner-v1", who === "admin" ? "Demo Mod" : "Demo Admin");
  sessionStorage.setItem("checkinout-onboarding-v1", "1");

  // Kit | Slot | Device | Asset #  — grid confirmed by the owner.
  const GRID = {
    "Kit 1": [["MacBook (B)", "DC0ALU "], ["MacBook (I)", "DC0ALQ"], ["Ambi-Mic", "DC0APE"], ["Camera", "DC0ANQ"], ["Radio Wave Transmitter", "DC0BTW"]],
    "Kit 2": [["MacBook (A)", "DC0AK9"], ["MacBook (J)", "DC0AN1"], ["Ambi-Mic", "DC0APL"], ["Camera", "DC0AKV"], ["Radio Wave Transmitter", "DC0BTV"]],
    "Kit 3": [["MacBook (H)", "DC0AND"], ["MacBook (F)", "DC0AAA"], ["Ambi-Mic", "DC0AL8"], ["Camera", "DC0AMA"], ["Radio Wave Transmitter", "DC0AOM"]],
    "Kit 4": [["MacBook (G)", "DC0ALV"], ["MacBook (E)", "DC0AK8"], ["Ambi-Mic", "DC0AM8"], ["Camera", "DC0AOE"], ["Radio Wave Transmitter", "DC0APG"]],
    "Kit 5": [["MacBook (C)", "DC0AMP"], ["MacBook (D)", "DC0AN3"], ["Ambi-Mic", "DC0AK0"], ["Camera", "DC0AON"], ["Radio Wave Transmitter", "DC0APN "]]
  };
  const SLOT_NAMES = ["MacBook 1", "MacBook 2", "Ambi-Mic", "Camera", "Radio Wave Transmitter"];
  const MODEL_FOR_SLOT = { "MacBook 1": "MacBook Pro 14", "MacBook 2": "MacBook Pro 14", "Ambi-Mic": "Ambi-Mic", "Camera": "Insta 360 X5", "Radio Wave Transmitter": "Radio Wave Transmitter" };

  const rosterRows = [];
  Object.keys(GRID).forEach(kit => GRID[kit].forEach(([device, tag], i) => {
    rosterRows.push({ "Kit": kit, "Slot": SLOT_NAMES[i], "Device": device, "Serial Number": "", "Asset #": tag,
      "Device Ref": "dev-" + tag.trim().toLowerCase(), "Status": "Active", "Updated": "", "Updated By": "", "Last Swap Id": "" });
  }));
  const logRows = [
    { "Swap ID": "ksw-demo-seed-1", "Date/Time": "12/1/2026, 9:12:03 AM PST", "Admin": "Demo Admin", "Action": "replace",
      "Kit": "Kit 4", "Slot": "Camera", "Old Device": "Insta 360 X5", "Old Asset #": "DC0OLD", "Old Device Ref": "dev-dc0old",
      "New Device": "Insta 360 X5", "New Asset #": "DC0AOE", "New Device Ref": "dev-dc0aoe", "Displaced To": "spares",
      "Reason": "Lens scratched; swapped for the lab spare (sample row)" }
  ];

  const devices = [];
  Object.keys(GRID).forEach(kit => GRID[kit].forEach(([device, tag], i) => {
    const t = tag.trim();
    devices.push({ id: "dev-" + t.toLowerCase(), tag: t, model: MODEL_FOR_SLOT[SLOT_NAMES[i]], serial: "FAKE-SN-" + t,
      status: "inuse", bucket: "Sesame", location: "LV Lab", kit: kit });
  }));
  const spare = (id, tag, model, extra) => devices.push(Object.assign({ id: "dev-" + id, tag, model, serial: "FAKE-SN-" + tag,
    status: "instock", bucket: "Sesame", location: "LV Lab", kit: "" }, extra || {}));
  spare("spr-mb-1", "SPARE-MB-01", "MacBook Pro 14");
  spare("spr-mb-2", "SPARE-MB-02", "MacBook Pro 14", { location: "Las Vegas Lab" });
  spare("spr-mb-3", "SPARE-MB-03", "MacBook Air M2");
  spare("spr-mic-1", "SPARE-MIC-01", "Ambi-Mic");
  spare("spr-mic-2", "SPARE-MIC-02", "Ambi-Mic");
  spare("spr-cam-1", "SPARE-CAM-01", "Insta 360 X5");
  spare("spr-cam-2", "SPARE-CAM-02", "Insta 360 X5");
  spare("spr-rw-1", "SPARE-RW-01", "Radio Wave Transmitter");
  spare("spr-rw-2", "SPARE-RW-02", "Radio Wave Transmitter");
  // Decoys that must NOT show up as spares:
  spare("spr-mb-out", "SPARE-MB-OUT", "MacBook Pro 14");                       // checked out below
  spare("spr-mic-issue", "SPARE-MIC-ISSUE", "Ambi-Mic");                       // open device issue below
  spare("spr-cam-reno", "SPARE-CAM-RENO", "Insta 360 X5", { location: "Reno Hub" });  // wrong location
  spare("spr-mb-other", "OTHER-MB-01", "MacBook Pro 14", { bucket: "Other Project" }); // wrong project
  spare("spr-ssd-1", "SPARE-SSD-01", "SSD 4TB");                               // not a kit type

  const checkoutLog = [{ id: "evt-mock-1", checkoutId: "co-mock-1", eventType: "checkout", ts: "12/4/2026, 8:00:00 AM",
    modName: "Demo Mod", deviceId: "dev-spr-mb-out", tag: "SPARE-MB-OUT", model: "MacBook Pro 14", serial: "FAKE-SN-SPARE-MB-OUT",
    project: "Sesame", location: "LV Lab", destination: "", partner: "", condition: "Good", notes: "", sessionRole: "Moderating" }];
  const issues = [{ "Report ID": "iss-mock-1", "Date/Time Reported": "12/3/2026, 4:10:00 PM PST", "Reported By": "Demo Mod",
    "Project": "Sesame", "Location": "LV Lab", "Device SN": "FAKE-SN-SPARE-MIC-ISSUE", "Asset Tag": "SPARE-MIC-ISSUE",
    "Device Type": "Ambi-Mic", "Description of Issue": "Crackles on one channel (sample)", "Session/Context": "Other",
    "Status": "Open", "Resolution Notes": "", "Device Ref": "dev-spr-mic-issue", "Partner": "" }];

  window.__kitPosts = [];     // every call to the swap-log URL
  window.__otherPosts = [];   // any other POST the page made (should stay empty during Kits tests)

  const norm = v => String(v || "").trim().toLowerCase();
  const json = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { "Content-Type": "application/json" } });

  // Same rules as KitSwap-Log.OfficeScript.ts, so the preview exercises the contract.
  function applyKitLog(p){
    if (logRows.some(r => r["Swap ID"] === p.id)) return { status: "duplicate" };
    const row = (kit, slot) => rosterRows.find(r => r["Kit"] === kit && norm(r["Slot"]) === norm(slot));
    const ident = (tag, serial) => norm(tag) || norm(serial);
    const expect = (kit, slot, tag, serial) => {
      const r = row(kit, slot);
      if (!r) return "unknown slot " + kit + " / " + slot;
      const cur = r["Status"] === "Empty" ? "" : ident(r["Asset #"], r["Serial Number"]);
      return cur === ident(tag, serial) ? "" : kit + " / " + slot + " changed (expected '" + ident(tag, serial) + "', found '" + cur + "')";
    };
    const set = (kit, slot, name, serial, tag, ref) => {
      const r = row(kit, slot), empty = !(name || tag || serial);
      Object.assign(r, { "Device": name, "Serial Number": serial, "Asset #": tag, "Device Ref": ref,
        "Status": empty ? "Empty" : "Active", "Updated": p.ts, "Updated By": p.admin, "Last Swap Id": p.id });
    };
    let bad = "";
    if (p.action === "replace" || p.action === "fill" || p.action === "move") bad = expect(p.kit, p.slot, p.oldTag, p.oldSerial);
    if (!bad && p.action === "move") bad = expect(p.fromKit, p.fromSlot, p.newTag, p.newSerial);
    if (!bad && p.action === "broken" && p.kit) bad = expect(p.kit, p.slot, p.oldTag, p.oldSerial);
    if (bad) return { status: "conflict", detail: bad };
    if (!String(p.reason || "").trim()) return { status: "conflict", detail: "reason is required" };
    if (p.action === "replace" || p.action === "fill") set(p.kit, p.slot, p.newDevice, p.newSerial, p.newTag, p.newRef);
    if (p.action === "move"){
      set(p.kit, p.slot, p.newDevice, p.newSerial, p.newTag, p.newRef);
      if (p.displacedTo === "swap") set(p.fromKit, p.fromSlot, p.oldDevice, p.oldSerial, p.oldTag, p.oldRef);
      else set(p.fromKit, p.fromSlot, "", "", "", "");
    }
    if (p.action === "broken" && p.kit) set(p.kit, p.slot, "", "", "", "");
    logRows.push({ "Swap ID": p.id, "Date/Time": p.ts, "Admin": p.admin, "Action": p.action, "Kit": p.kit, "Slot": p.slot,
      "Old Device": p.oldDevice, "Old Serial Number": p.oldSerial, "Old Asset #": p.oldTag, "Old Device Ref": p.oldRef,
      "New Device": p.newDevice, "New Serial Number": p.newSerial, "New Asset #": p.newTag, "New Device Ref": p.newRef,
      "From Kit": p.fromKit, "From Slot": p.fromSlot, "Displaced To": p.displacedTo, "Reason": p.reason });
    return { status: "applied" };
  }

  window.fetch = async function(url, opts){
    const m = String(url).match(/^https:\/\/mock\.invalid\/([A-Z_]+)$/);
    if (!m) throw new TypeError("Blocked non-mock network call from preview: " + url);
    const name = m[1];
    await new Promise(r => setTimeout(r, 60));
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    switch (name){
      case "MAIN_TRACKER_LOAD_URL": return json({ devices: devices, projects: [{ name: "Sesame", archived: "false" }] });
      case "LOAD_URL": return json({ credentials: CREDENTIALS, checkoutLog: checkoutLog, destinations: [{ name: "Demo Studio" }] });
      case "ISSUES_LOAD_URL": return json({ issues: issues });
      case "KIT_LOAD_URL": return json({ roster: rosterRows, log: logRows });
      case "KIT_SWAP_LOG_URL": {
        window.__kitPosts.push(body);
        if (kitLogFail) return new Response("", { status: Number(kitLogFail) });
        const out = applyKitLog(body);
        return new Response("", { status: out.status === "conflict" ? 409 : 200 });
      }
      default:
        window.__otherPosts.push({ name: name, body: body });
        return new Response("", { status: 200 });
    }
  };
})();
