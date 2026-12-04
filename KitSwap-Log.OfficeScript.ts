// Reference copy of the "KitSwap Log" Office Script, which lives in Excel against
// Daily_Technical_Issue_Tracker.xlsx (sheet 'Kit History Log') and is run by the
// "KitSwap - Log" Power Automate flow. See KIT_SWAP_SETUP.md.
//
// Nothing executes this file. If you change the script, change it in Excel
// first (Automate -> the script -> Save) and then update this copy.
//
// ONE RUN = ONE ADMIN ACTION. It does three things, in this order, and only
// writes anything once every check has passed:
//
//   1. Drops duplicates. `id` is minted by the browser when the action is
//      staged, so a resend of the same action (a retried request, a double
//      click) finds its id already in KitSwapLog and returns "duplicate"
//      without touching anything.
//   2. Checks the roster still looks the way the admin saw it. Every slot the
//      action will change is compared with what the browser expected to be
//      there, BY DEVICE REF (the Hardware Tracker `id`), never by asset tag:
//      tags are not unique in the tracker. If somebody else changed the slot in
//      the meantime the result is "conflict: ..." and nothing is written.
//   3. Updates the affected KitRoster rows, then appends one row to KitSwapLog.
//
// The return value is a plain string the flow turns into an HTTP status:
//   "applied" | "duplicate"          -> 200
//   "conflict: ..." | "invalid: ..." -> 409
// A missing or renamed column throws instead, which fails the run loudly.
//
// KitSwapLog is APPEND-ONLY: this script only ever adds rows to it.
//
// BOTH TABLES ARE ADDRESSED BY HEADER NAME, NEVER BY POSITION, same as the
// check-out script. Columns can be added, removed or reordered freely. The
// asymmetry is deliberate:
//   - A column this script doesn't know about is written blank. That includes
//     the three owner-verification checkbox columns on KitSwapLog, which this
//     script never reads or writes by name: a blank checkbox cell is unchecked.
//   - A column this script NEEDS but can't find throws, naming it, so a renamed
//     header fails on the first write instead of quietly emptying a field.
//
// Format the Asset #, Serial Number and Device Ref columns as Text so a value
// such as 00123 is not turned into the number 123. Device Ref is compared as
// trimmed text, so 261 and "261 " are the same device.
//
// Every parameter is a plain string, "" when it doesn't apply, never omitted.
//
// KitRoster has six rows per kit: the four required items (SSD, Ambi-Mic,
// Camera, Radio Wave Transmitter) and two "Paired MacBook" slots. The
// Hardware Tracker's `kit` field is NOT written from here at all: that is the
// separate 'HWTracker KitUpdate' flow, called by the page before this one.
//
// What each action writes to KitRoster (kit/slot = the TARGET slot):
//   replace  spare -> occupied slot   slot <- new item
//   fill     spare -> empty slot      slot <- new item
//   move     item from fromKit/fromSlot -> kit/slot
//              slot <- new item (the moved item)
//              displacedTo "swap":    fromKit/fromSlot <- old item (the displaced one)
//              displacedTo "spares"|"": fromKit/fromSlot is emptied
//   remove   kit item -> spares        slot is emptied (the device is NOT broken)
//   broken   kit item -> Repair        slot is emptied   (kit "" = a spare: no roster change)
//   restore  Repair -> spares          no roster change
// "Old" is what was in the target slot (or the broken item); "New" is what goes in.

const ROSTER_TABLE = "KitRoster";
const LOG_TABLE = "KitSwapLog";

const ROSTER_NEEDS = ["Kit", "Slot", "Device", "Serial Number", "Asset #", "Device Ref", "Status",
  "Updated", "Updated By", "Last Swap Id"];
const LOG_NEEDS = ["Swap ID", "Date/Time", "Admin", "Action", "Kit", "Slot",
  "Old Device", "Old Serial Number", "Old Asset #", "Old Device Ref",
  "New Device", "New Serial Number", "New Asset #", "New Device Ref",
  "From Kit", "From Slot", "Displaced To", "Reason"];

const ACTIONS = ["replace", "fill", "move", "remove", "broken", "restore"];

function main(
  workbook: ExcelScript.Workbook,
  id: string,
  ts: string,            // Pacific, e.g. "9/23/2026, 2:41:07 PM PDT"
  admin: string,
  action: string,        // "replace" | "fill" | "move" | "remove" | "broken" | "restore"
  kit: string,           // target kit, "" for a spare marked broken / a restore
  slot: string,
  oldDevice: string,
  oldSerial: string,
  oldTag: string,
  oldRef: string,
  newDevice: string,
  newSerial: string,
  newTag: string,
  newRef: string,
  fromKit: string,       // move only
  fromSlot: string,      // move only
  displacedTo: string,   // "swap" | "spares" | ""
  reason: string
): string {
  const roster = workbook.getTable(ROSTER_TABLE);
  const log = workbook.getTable(LOG_TABLE);
  if (!roster) throw new Error("Table " + ROSTER_TABLE + " not found.");
  if (!log) throw new Error("Table " + LOG_TABLE + " not found.");

  const rosterHeaders = roster.getHeaderRowRange().getValues()[0].map(h => String(h).trim());
  const logHeaders = log.getHeaderRowRange().getValues()[0].map(h => String(h).trim());
  const rosterMissing = ROSTER_NEEDS.filter(h => rosterHeaders.indexOf(h) === -1);
  if (rosterMissing.length > 0) {
    throw new Error(ROSTER_TABLE + " is missing these columns: " + rosterMissing.join(", ") + " - check the header row spelling.");
  }
  const logMissing = LOG_NEEDS.filter(h => logHeaders.indexOf(h) === -1);
  if (logMissing.length > 0) {
    throw new Error(LOG_TABLE + " is missing these columns: " + logMissing.join(", ") + " - check the header row spelling.");
  }

  // 1. Duplicate?
  const seen = log.getColumnByName("Swap ID").getRangeBetweenHeaderAndTotal().getValues();
  if (seen.some(r => String(r[0]).trim() === id)) return "duplicate";

  if (!id.trim()) return "invalid: id is required";
  if (ACTIONS.indexOf(action) === -1) return "invalid: unknown action '" + action + "'";
  if (reason.trim().length === 0) return "invalid: reason is required";

  // 2. Does the roster still match what the admin saw?
  const rosterBody = roster.getRangeBetweenHeaderAndTotal();
  const rosterVals = rosterBody.getValues();
  const col = (h: string) => rosterHeaders.indexOf(h);
  const norm = (v: string) => String(v).trim().toLowerCase();

  const rowOf = (k: string, s: string): number => {
    for (let i = 0; i < rosterVals.length; i++) {
      if (String(rosterVals[i][col("Kit")]).trim() === k.trim() && norm(String(rosterVals[i][col("Slot")])) === norm(s)) return i;
    }
    return -1;
  };
  const currentRef = (i: number): string =>
    norm(String(rosterVals[i][col("Status")])) === "empty" ? "" : norm(String(rosterVals[i][col("Device Ref")]));
  const expect = (k: string, s: string, ref: string): string => {
    const i = rowOf(k, s);
    if (i < 0) return "conflict: no roster row for " + k + " / " + s;
    const want = norm(ref);
    const have = currentRef(i);
    return want === have ? "" : "conflict: " + k + " / " + s + " changed (expected device '" + want + "', found '" + have + "')";
  };

  let problem = "";
  if (action === "replace" || action === "fill" || action === "move") problem = expect(kit, slot, oldRef);
  if (problem === "" && action === "move") problem = expect(fromKit, fromSlot, newRef);
  if ((action === "broken" || action === "remove") && kit !== "" && problem === "") problem = expect(kit, slot, oldRef);
  if (problem !== "") return problem;

  // 3a. Roster.
  const setSlot = (k: string, s: string, device: string, serial: string, tag: string, ref: string) => {
    const i = rowOf(k, s);
    const empty = device.trim() === "" && serial.trim() === "" && tag.trim() === "" && ref.trim() === "";
    const put = (h: string, v: string) => rosterBody.getCell(i, col(h)).setValue(v);
    put("Device", device);
    put("Serial Number", serial);
    put("Asset #", tag);
    put("Device Ref", ref);
    put("Status", empty ? "Empty" : "Active");
    put("Updated", ts);
    put("Updated By", admin);
    put("Last Swap Id", id);
  };

  if (action === "replace" || action === "fill") {
    setSlot(kit, slot, newDevice, newSerial, newTag, newRef);
  } else if (action === "move") {
    setSlot(kit, slot, newDevice, newSerial, newTag, newRef);
    if (displacedTo === "swap") setSlot(fromKit, fromSlot, oldDevice, oldSerial, oldTag, oldRef);
    else setSlot(fromKit, fromSlot, "", "", "", "");
  } else if ((action === "broken" || action === "remove") && kit !== "") {
    setSlot(kit, slot, "", "", "", "");
  }

  // 3b. Log row, by header. Any other column (the checkboxes, "Tracker Sync")
  // is left blank.
  const byHeader: { [key: string]: string } = {
    "Swap ID": id, "Date/Time": ts, "Admin": admin, "Action": action, "Kit": kit, "Slot": slot,
    "Old Device": oldDevice, "Old Serial Number": oldSerial, "Old Asset #": oldTag, "Old Device Ref": oldRef,
    "New Device": newDevice, "New Serial Number": newSerial, "New Asset #": newTag, "New Device Ref": newRef,
    "From Kit": fromKit, "From Slot": fromSlot, "Displaced To": displacedTo, "Reason": reason.trim()
  };
  log.addRow(-1, logHeaders.map(h => (h in byHeader) ? byHeader[h] : ""));

  return "applied";
}
