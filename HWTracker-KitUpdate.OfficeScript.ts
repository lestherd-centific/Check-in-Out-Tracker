// Reference copy of the "HWTracker KitUpdate" Office Script. It is NOT created
// yet: it is part of the proposal in KIT_SWAP_SETUP.md. When it is, it lives in
// Excel against the Hardware Tracker's own workbook (Hardware Tracker Data.xlsx)
// and is run by a NEW flow, "HWTracker KitUpdate". Nothing executes this file.
//
// WHAT IT IS FOR. The Kits tab needs the tracker's Devices.kit to follow what an
// admin decides ("Sesame Kit 3" for a device in kit 3, blank when it leaves).
// It must do that WITHOUT going through the tracker's full-table Save flow,
// which rewrites whole tables from a browser's copy. This script touches
// exactly the cells it is asked to touch, nothing else:
//   - the `kit` cell, and
//   - optionally the `status` cell,
// of the rows whose `id` is in the batch. No other column is read for writing,
// no row is added, no row is deleted.
//
// INPUT. One parameter, `itemsJson`, a JSON array (a string, because a Power
// Automate script parameter is safest as plain text):
//
//   [ { "id": "261", "expectedKit": "Sesame Kit 2", "newKit": "",
//       "newStatus": "broken" },
//     { "id": "9001", "expectedKit": "", "newKit": "Sesame Kit 1",
//       "newStatus": "" } ]
//
//   id           the Hardware Tracker device id. The ONLY way a row is found;
//                tags are not unique (DC0API exists twice) so a tag is never
//                used.
//   expectedKit  what the caller believes Devices.kit is right now.
//   newKit       what to write. "" clears the cell. null = do not touch the kit
//                cell and do not check it (used for paired MacBooks, whose
//                pairing lives in the Kit History Log roster, never in the
//                tracker's kit column).
//   newStatus    "" or absent = leave status alone; otherwise one of
//                instock | inuse | broken.
//
// RULES, in order:
//   1. Every row is looked up first. An id that is missing, or that appears on
//      more than one row, refuses the whole batch.
//   2. For each item, the row is already done if its kit equals newKit (or
//      newKit is null) and its status equals newStatus (or newStatus is empty).
//      That makes a retry of a batch that really did land a harmless no-op.
//   3. Otherwise its current kit must equal expectedKit (skipped when
//      expectedKit is null). If ANY item fails that, NOTHING is written and the
//      result starts with "conflict:". All-or-nothing.
//   4. Only when every item passed are the cells written.
//
// COMPARISON is trimmed and case-insensitive; what is written is exactly newKit.
// COLUMNS ARE MATCHED BY HEADER NAME ("id", "kit", "status"), never by
// position, so the workbook's columns can be reordered or added to. A missing
// header throws, naming it, so the run fails loudly.
//
// RETURNS "applied", "already-applied", or "conflict: ...". The flow maps
// conflict to HTTP 409.

const DEVICES_TABLE = "Devices";
const VALID_STATUSES = ["instock", "inuse", "broken"];

interface KitUpdateItem {
  id: string;
  expectedKit: string | null;
  newKit: string | null;
  newStatus?: string | null;
}

function main(
  workbook: ExcelScript.Workbook,
  itemsJson: string
): string {
  const table = workbook.getTable(DEVICES_TABLE);
  if (!table) throw new Error("Table " + DEVICES_TABLE + " not found.");

  const headers = table.getHeaderRowRange().getValues()[0].map(h => String(h).trim());
  const need = ["id", "kit", "status"];
  const missing = need.filter(h => headers.indexOf(h) === -1);
  if (missing.length > 0) {
    throw new Error(DEVICES_TABLE + " is missing these columns: " + missing.join(", ") + " - check the header row spelling.");
  }
  const idCol = headers.indexOf("id");
  const kitCol = headers.indexOf("kit");
  const statusCol = headers.indexOf("status");

  let items: KitUpdateItem[];
  try {
    items = JSON.parse(itemsJson);
  } catch (e) {
    return "conflict: itemsJson is not valid JSON";
  }
  if (!Array.isArray(items) || items.length === 0) return "conflict: itemsJson must be a non-empty array";

  const norm = (v: unknown) => String(v === null || v === undefined ? "" : v).trim().toLowerCase();

  const body = table.getRangeBetweenHeaderAndTotal();
  const vals = body.getValues();

  // 1 + 2 + 3: decide everything before writing anything.
  const writes: { row: number; item: KitUpdateItem }[] = [];
  for (const item of items) {
    const id = norm(item.id);
    if (id === "") return "conflict: an item has no id";
    const matches: number[] = [];
    for (let i = 0; i < vals.length; i++) {
      if (norm(vals[i][idCol]) === id) matches.push(i);
    }
    if (matches.length === 0) return "conflict: device id " + item.id + " not found";
    if (matches.length > 1) return "conflict: device id " + item.id + " appears on " + matches.length + " rows";
    const row = matches[0];

    const status = item.newStatus === undefined || item.newStatus === null ? "" : String(item.newStatus).trim();
    if (status !== "" && VALID_STATUSES.indexOf(status.toLowerCase()) === -1) {
      return "conflict: device id " + item.id + " has an invalid status '" + status + "'";
    }

    const kitNow = norm(vals[row][kitCol]);
    const statusNow = norm(vals[row][statusCol]);
    const kitDone = item.newKit === null || item.newKit === undefined || kitNow === norm(item.newKit);
    const statusDone = status === "" || statusNow === status.toLowerCase();
    if (kitDone && statusDone) continue; // already applied

    if (item.expectedKit !== null && item.expectedKit !== undefined && kitNow !== norm(item.expectedKit)) {
      return "conflict: device id " + item.id + " kit is '" + String(vals[row][kitCol]).trim() +
        "', expected '" + String(item.expectedKit).trim() + "'";
    }
    writes.push({ row: row, item: item });
  }

  if (writes.length === 0) return "already-applied";

  // 4: write only the kit (and status) cells.
  for (const w of writes) {
    const status = w.item.newStatus === undefined || w.item.newStatus === null ? "" : String(w.item.newStatus).trim();
    if (w.item.newKit !== null && w.item.newKit !== undefined) {
      body.getCell(w.row, kitCol).setValue(String(w.item.newKit));
    }
    if (status !== "") {
      body.getCell(w.row, statusCol).setValue(status.toLowerCase());
    }
  }
  return "applied";
}
