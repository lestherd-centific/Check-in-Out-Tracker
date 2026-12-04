# Kits tab (admin only) — data model, contracts and flow setup

> **Status: built, not run.** The three flows exist in Power Automate and the two tables exist in the workbook, and their URLs are pasted into `index.html` on this draft branch (`KIT_LOAD_URL`, `KIT_SWAP_LOG_URL`, `HW_KIT_UPDATE_URL`). None of the flows has been run. The local preview (section 14) rewrites every flow URL to a fake one, so it and its tests never call them. `HWTracker KitUpdate` and its script, and the go-live reconciliation in section 11, have **not** been run.

The Kits tab lets an **Admin** manage the five Sesame kits by drag and drop. A kit has **four required items** (8 TB SSD, Ambi-Mic, Camera, Radio Wave Transmitter) and **two paired MacBooks** that are a separate, optional row. Every change needs a reason, is written to a log, and (for the four required items) is mirrored into the Hardware Tracker's `kit` column.

## Contents

1. [How it fits together](#1-how-it-fits-together)
2. [Kit composition: required items and paired MacBooks](#2-kit-composition-required-items-and-paired-macbooks)
3. [Workbook: the Kit History Log restructure](#3-workbook-the-kit-history-log-restructure)
4. [What each action does](#4-what-each-action-does)
5. [JSON contracts](#5-json-contracts)
6. [Office Script: KitSwap Log](#6-office-script-kitswap-log)
7. [Hardware Tracker sync: HWTracker KitUpdate](#7-hardware-tracker-sync-hwtracker-kitupdate)
8. [Power Automate: KitSwap - Load](#8-power-automate-kitswap---load)
9. [Power Automate: KitSwap - Log](#9-power-automate-kitswap---log)
10. [Wiring it into index.html, and the save sequence](#10-wiring-it-into-indexhtml-and-the-save-sequence)
11. [Go-live reconciliation (one time, not run)](#11-go-live-reconciliation-one-time-not-run)
12. [Repair / Broken files a Device Issue](#12-repair--broken-files-a-device-issue)
13. [Access control: UI gating only](#13-access-control-ui-gating-only)
14. [Trying it locally with everything mocked](#14-trying-it-locally-with-everything-mocked)
15. [Decisions](#15-decisions)

---

## 1. How it fits together

```
Kits tab (admin)                 Power Automate                    Workbooks
────────────────                 ──────────────                    ─────────
on open / Reload ─ POST ───────► KitSwap - Load ──List rows──────► Daily_Technical_Issue_Tracker.xlsx
                 ◄─ {roster,log}                                    sheet 'Kit History Log': KitRoster, KitSwapLog
                 also reads the Hardware Tracker and Device Issues the way the rest of the app already does

each confirmed   ─ 1. POST ────► HWTracker KitUpdate ─Run script─► Hardware Tracker Data.xlsx, table Devices
action           ◄─ 200/409 ──    (new flow, new script)            writes ONLY kit (and optionally status) cells, by id
                 ─ 2. POST ────► KitSwap - Log ──Run script──────► appends 1 KitSwapLog row, updates KitRoster slot(s)
                 ◄─ 200/409 ──
                 ─ 3. (repair only) the existing Device Issue flow ► DeviceIssues table
```

- **The roster is the current state; the log is the history.** The page never edits a roster row itself.
- **The Hardware Tracker is read by the page and written only by `HWTracker KitUpdate`.** The page never posts a whole-table payload to the tracker and never goes near the tracker's full Save flow (section 7).
- **Spares are not stored anywhere.** They are computed in the page from devices the app already loads from the tracker (section 2).
- **The Repair / Broken box is derived from the tracker**: a device with `status = broken` in project Sesame, in the lab, of a kit type, and not in a kit. No third table.
- **Devices are identified by the tracker's `id`, never by tag.** `DC0API` exists twice in the tracker (id 189 and id 261), so every comparison in the page, both scripts and both payloads is by `id`. The roster stores that id in `Device Ref`.

## 2. Kit composition: required items and paired MacBooks

| Slot (`Slot` column) | Type | Required | Model the page accepts (exact, case-insensitive) | Tracker `kit` |
|---|---|---|---|---|
| `SSD` | SSD | yes | `8 TB SSD` (confirmed against the tracker) | `Sesame Kit N` |
| `Ambi-Mic` | mic | yes | `Ambi-Mic` | `Sesame Kit N` |
| `Camera` | camera | yes | `Insta 360 X5` | `Sesame Kit N` |
| `Radio Wave Transmitter` | transmitter | yes | `Radio Wave Transmitter` | `Sesame Kit N` |
| `Paired MacBook 1`, `Paired MacBook 2` | MacBook | **no** | `MacBook` | **never written** |

Rules that follow from the owner's correction:

- **Paired MacBooks are not a kit slot that forces anything.** Check Out and Check In do not require them. The Check Out tab already has a "MacBook" row in its checklist; that logic is untouched.
- **MacBooks are never written to the tracker's `kit` column.** Only the four required items get `Sesame Kit N`. The pairing lives **only** in the roster (and the log). When a MacBook is swapped, re-paired or removed the tracker gets no request at all; when one is marked broken or returned to service the tracker gets a **status-only** update (`newKit: null`, see section 7).
- **Re-pairing:** drag a MacBook onto a paired slot (spare to slot, or slot to slot across kits, with the same swap / send-to-spares choice as other items). A MacBook can only go on a paired slot and a non-MacBook can never go on one. Every change is logged with a reason.
- **A non-blocking hint on Check Out, for everyone (Mods included).** When something from a kit is in the basket and no MacBook is yet, the checklist says "MacBook: Kit 1 is usually paired with DC0xxx and DC0yyy." The pairing comes from a small **read-only** `KIT_LOAD_URL` call, made **in the background, at most once per page session**, the first time Check Out shows its checklist (an admin's Kits-tab load refreshes it). The page keeps only `kit -> paired MacBook tags`; a Mod never sees the Kits tab, the roster grid or the log. **If the load fails, or the URL is not set, there is no hint and no error.** It never changes what Check Out requires. This is why `KitSwap - Load` is called by non-admins too (UI-only gating, section 13).
- **Spares** are devices with `bucket = Sesame` and `location = NV.LasVegas` (the UI labels this "LV Lab"; no such string exists in the tracker), of one of the five models above, minus anything already in a kit (`kit` not blank), `status = broken`, checked out, or with an open Device Issue. `instock` and `inuse` both count as available. Same type only: the page matches by model.

## 3. Workbook: the Kit History Log restructure

**Described here only; not applied by this PR.** The old manual history rows can be deleted. Columns are matched **by header name, never by position**, so order is for people, not the scripts; the order below is the one the preview, the screenshots and the contracts assume, so build it exactly like this.

### 3-0. File, sheets, tables (exact names)

| Thing | Exact name |
|---|---|
| Workbook | `Daily_Technical_Issue_Tracker.xlsx` (the existing file) |
| Sheet holding the roster | `Kit History Log` (the existing sheet; clear it first: old history rows, and the old N:Q grid once the roster below is verified) |
| Roster table | `KitRoster`, at `A1` on `Kit History Log` (10 columns, header row + 30 data rows, `A1:J31`) |
| Sheet holding the log | `Kit Swap Log` (new sheet) |
| Log table | `KitSwapLog`, at `A1` on `Kit Swap Log` (21 columns) |

**As built:** the `Kit History Log` sheet now holds `KitRoster` (`A1:J31`, 30 rows, `Device Ref` filled). The `Kit Swap Log` sheet holds `KitSwapLog` (`A1:U2`: the header and one blank row). The previous sheet is kept as **`Kit History Log (old)`** as a backup.

Two tables on two sheets so neither one can grow into the other. Create each table with **Insert → Table** (tick "My table has headers"), then **Table Design → Table Name**. Table names are case-sensitive in the scripts.

Format `Asset #`, `Serial Number` and `Device Ref` (roster) and `Old/New Asset #`, `Old/New Serial Number`, `Old/New Device Ref` (log) as **Text** **before** pasting data, so Excel does not turn `00123` into `123` or an id into a number. Turn **pagination on** in every "List rows present in a table" action (section 8), or the flow silently returns only 256 rows.

### 3a. `KitRoster` — columns, in this order

| # | Column (exact header) | Filled by | Notes |
|---|---|---|---|
| 1 | `Kit` | you (seed) | `Kit 1` … `Kit 5` |
| 2 | `Slot` | you (seed) | exactly one of `SSD`, `Ambi-Mic`, `Camera`, `Radio Wave Transmitter`, `Paired MacBook 1`, `Paired MacBook 2` |
| 3 | `Device` | seed, then the script | the tracker `model` (`8 TB SSD`, `Ambi-Mic`, `Insta 360 X5`, `Radio Wave Transmitter`, `MacBook`) |
| 4 | `Serial Number` | seed, then the script | may be blank |
| 5 | `Asset #` | seed, then the script | display only; trim it; **never used to match** (tags are not unique) |
| 6 | `Device Ref` | seed, then the script | the Hardware Tracker **`id`**. **This is the identity** the page and the scripts compare |
| 7 | `Status` | seed, then the script | `Active` or `Empty` |
| 8 | `Updated` | the script | Pacific timestamp with the zone. Leave blank in the seed |
| 9 | `Updated By` | the script | leave blank in the seed |
| 10 | `Last Swap Id` | the script | leave blank in the seed |

All ten are **required**: the script throws, naming the column, if one is missing or renamed. Extra columns you add are left alone.

**Starter rows** (paste under the header; 30 rows). Asset numbers are the owner's roster. `Device Ref` holds the tracker `id` from section 11a (already filled in the live table; the page refuses to change a slot whose `Device Ref` is blank). In the old grid the Kit 1 / Kit 2 transmitters are written `DC0BTW` / `DC0BTV`; those tags are not in the tracker, so the rows below use the tracker devices they resolve to by serial: `DC0BTU` (Kit 1) and **id 261** (Kit 2, tag `DC0API`, serial `0724A177B0064`). `DC0API` is duplicated in the tracker (ids 189 and 261): never fill a `Device Ref` by looking that tag up.

```csv
Kit,Slot,Device,Serial Number,Asset #,Device Ref,Status,Updated,Updated By,Last Swap Id
Kit 1,SSD,8 TB SSD,,DC0AQF,224,Active,,,
Kit 1,Ambi-Mic,Ambi-Mic,,DC0APE,186,Active,,,
Kit 1,Camera,Insta 360 X5,,DC0ANQ,153,Active,,,
Kit 1,Radio Wave Transmitter,Radio Wave Transmitter,,DC0BTU,262,Active,,,
Kit 1,Paired MacBook 1,MacBook,,DC0ALU,87,Active,,,
Kit 1,Paired MacBook 2,MacBook,,DC0ALQ,79,Active,,,
Kit 2,SSD,8 TB SSD,,DC0AQG,225,Active,,,
Kit 2,Ambi-Mic,Ambi-Mic,,DC0APL,187,Active,,,
Kit 2,Camera,Insta 360 X5,,DC0AKV,9,Active,,,
Kit 2,Radio Wave Transmitter,Radio Wave Transmitter,0724A177B0064,DC0API,261,Active,,,
Kit 2,Paired MacBook 1,MacBook,,DC0AK9,33,Active,,,
Kit 2,Paired MacBook 2,MacBook,,DC0AN1,172,Active,,,
Kit 3,SSD,8 TB SSD,,DC0ALJ,66,Active,,,
Kit 3,Ambi-Mic,Ambi-Mic,,DC0AL8,101,Active,,,
Kit 3,Camera,Insta 360 X5,,DC0AMA,105,Active,,,
Kit 3,Radio Wave Transmitter,Radio Wave Transmitter,,DC0AOM,188,Active,,,
Kit 3,Paired MacBook 1,MacBook,,DC0AND,140,Active,,,
Kit 3,Paired MacBook 2,MacBook,,DC0AAA,28,Active,,,
Kit 4,SSD,8 TB SSD,,DC0ANL,148,Active,,,
Kit 4,Ambi-Mic,Ambi-Mic,,DC0AM8,129,Active,,,
Kit 4,Camera,Insta 360 X5,,DC0AOE,62,Active,,,
Kit 4,Radio Wave Transmitter,Radio Wave Transmitter,,DC0APG,190,Active,,,
Kit 4,Paired MacBook 1,MacBook,,DC0ALV,88,Active,,,
Kit 4,Paired MacBook 2,MacBook,,DC0AK8,34,Active,,,
Kit 5,SSD,8 TB SSD,,DC0AM0,126,Active,,,
Kit 5,Ambi-Mic,Ambi-Mic,,DC0AK0,16,Active,,,
Kit 5,Camera,Insta 360 X5,,DC0AON,179,Active,,,
Kit 5,Radio Wave Transmitter,Radio Wave Transmitter,,DC0APN,193,Active,,,
Kit 5,Paired MacBook 1,MacBook,,DC0AMP,121,Active,,,
Kit 5,Paired MacBook 2,MacBook,,DC0AN3,173,Active,,,
```

This is the roster as the owner gave it: the four required items plus the two paired MacBooks per kit; the SSD is a row (`Slot = SSD`) per kit. The `Serial Number` column can stay blank for rows other than Kit 2's transmitter, or be filled from the tracker.

If a `Device Ref` is ever blank or wrong, the row still displays, but the page shows a warning banner naming such rows and refuses any change that needs a tracker update for that device.

### 3b. `KitSwapLog` — columns, in this order (21)

Append-only: scripts only add rows; nobody edits or deletes them.

| # | Column (exact header) | Filled by | Notes |
|---|---|---|---|
| 1 | `Swap ID` | script | `ksw-…`, minted by the page; the duplicate key |
| 2 | `Date/Time` | script | Pacific with the zone |
| 3 | `Admin` | script | signed-in admin's name |
| 4 | `Action` | script | `replace`, `fill`, `move`, `remove`, `broken`, `restore` |
| 5 | `Kit` | script | the target slot's kit (blank for a spare marked broken, and for `restore`) |
| 6 | `Slot` | script | the target slot (same rule) |
| 7 | `Old Device` | script | what was there (or the item marked broken / removed) |
| 8 | `Old Serial Number` | script | |
| 9 | `Old Asset #` | script | |
| 10 | `Old Device Ref` | script | tracker `id` |
| 11 | `New Device` | script | what goes in (or the item restored) |
| 12 | `New Serial Number` | script | |
| 13 | `New Asset #` | script | |
| 14 | `New Device Ref` | script | tracker `id` |
| 15 | `From Kit` | script | `move` only |
| 16 | `From Slot` | script | `move` only |
| 17 | `Displaced To` | script | `spares`, `swap` or blank |
| 18 | `Reason` | script | required for **every** action, including removals |
| 19 | `HW Check In/Out` | **you** | verification checkbox, kept from the old sheet, far right |
| 20 | `Current Kits` | **you** | verification checkbox, kept from the old sheet |
| 21 | the third verification checkbox column | **you** | keep it exactly as it is named on the old sheet today (the name is deliberately not written in this public repo) |

Columns 1 to 18 are **required** (the script throws if one is missing). **19 to 21 are never read or written by name**: a new row arrives with them blank (unchecked). Insert them with **Insert → Checkbox** if you want the tick boxes; Excel stores a blank cell as unticked. Keep them the **last** columns; if you add columns, add them before 19.

New tables hold one empty data row that Excel will not let you delete. It is harmless: the page ignores rows without a `Swap ID` / `Kit`, and the script's duplicate check ignores a blank id. New rows are appended below it.

I have assumed the checkboxes belong on the **log** (tick per change). If they were meant for the roster, add the same three columns at the right of `KitRoster`; nothing in the scripts changes.

Excel returns each column under its header verbatim. The page maps them in one block in `index.html` (`KIT_ROSTER_FIELDS`, `KIT_LOG_FIELDS`). Renaming a **required** header empties that field in the page with no error; change both together.

## 4. What each action does

All six need a reason. All show old vs new in the right-hand panel, including what will be written to the Hardware Tracker, before anything is saved.

| Action | Gesture | Roster result | The item that comes out | Hardware Tracker (required items) |
|---|---|---|---|---|
| `replace` | spare onto an occupied slot | slot gets the spare | goes **back to spares** | in: `Sesame Kit N`; out: blank |
| `fill` | spare onto an empty slot | slot gets the spare | none | in: `Sesame Kit N` |
| `move` | a kit item onto a slot in **another** kit | target slot gets it | `swap` or `spares` (below) | moved: target kit; displaced: origin kit (swap) or blank (spares) |
| `remove` | `✕` on a slot, or drag to the Spares zone | slot becomes **empty** | goes to spares, **not** broken | out: blank |
| `broken` | a kit item, or a spare, onto Repair / Broken | slot becomes **empty** | stays in the box | out: blank **and** `status = broken`; also files a Device Issue (section 12) |
| `restore` | "Return to service" on an item in the box | no change | becomes a spare again | `status = instock` |

For **paired MacBooks** the Hardware Tracker column above is: **no request** for `replace`, `fill`, `move`, `remove`; **status only** for `broken` and `restore`. The kit cell is never touched.

Rules:

- **Same type only**: matched by exact model. Valid slots get a dashed green outline while dragging; others dim and turn red with the reason when hovered. A MacBook is valid only on the ten paired slots.
- **Moving within the same kit is refused** (it changes nothing).
- **Kit to kit, target occupied.** The page asks, defaulting to **Swap**: the displaced item takes the slot the moved item vacated, so both kits stay complete. The alternative is **Send it back to spares**, which leaves the vacated slot empty. `Displaced To` records the choice.
- **A restored item with an open Device Issue** does not reappear as a spare until the Audit Lead resolves the issue. The panel says so.
- **Touch fallback**: tap an item to select it, tap a highlighted slot, the Spares zone or Repair to stage the change, tap the item again to cancel. Slots have an `✕` button for removal, so no drag is ever required.

## 5. JSON contracts

Every field in the Load and Log payloads is always present, a plain string, `""` when it does not apply.

### 5a. `KIT_LOAD_URL` — `KitSwap - Load`

Request: `POST`, no body. Response `200`:

```json
{
  "roster": [
    { "Kit": "Kit 1", "Slot": "SSD", "Device": "8 TB SSD", "Serial Number": "",
      "Asset #": "EXAMPLE-0001", "Device Ref": "12345", "Status": "Active",
      "Updated": "", "Updated By": "", "Last Swap Id": "" }
  ],
  "log": [
    { "Swap ID": "ksw-…", "Date/Time": "12/1/2026, 9:12:03 AM PST", "Admin": "Example Admin",
      "Action": "replace", "Kit": "Kit 4", "Slot": "Camera",
      "Old Device": "…", "Old Serial Number": "", "Old Asset #": "…", "Old Device Ref": "",
      "New Device": "…", "New Serial Number": "", "New Asset #": "…", "New Device Ref": "",
      "From Kit": "", "From Slot": "", "Displaced To": "spares", "Reason": "Lens scratched" }
  ]
}
```

Use **value**, not **body**, from each List rows action. Each row is exactly what the connector returns: keys are the table's **header names**, plus Excel's `@odata.etag` and `ItemInternalId`, plus the checkbox columns on log rows. The page reads only the headers it knows and ignores everything else. Values may arrive as strings or numbers (an unformatted `Device Ref` arrives as a number); the page converts every value to trimmed text. A table with no entries still comes back as **one all-empty row**: the page drops roster rows without a `Kit` and log rows without a `Swap ID`.

### 5b. `KIT_SWAP_LOG_URL` — `KitSwap - Log`

`POST`, `Content-Type: application/json`, **once per confirmed action**, **after** the tracker update has succeeded (or when there is none, as for MacBook pairing):

```json
{
  "id": "ksw-mx9i6nqqwkijuf",
  "ts": "12/4/2026, 1:36:06 PM PST",
  "admin": "Example Admin",
  "action": "replace",
  "kit": "Kit 2",
  "slot": "Ambi-Mic",
  "oldDevice": "Ambi-Mic", "oldSerial": "", "oldTag": "EXAMPLE-0001", "oldRef": "12345",
  "newDevice": "Ambi-Mic", "newSerial": "SN-EXAMPLE-0001", "newTag": "EXAMPLE-0002", "newRef": "12346",
  "fromKit": "", "fromSlot": "",
  "displacedTo": "spares",
  "reason": "Mic crackles on channel 2"
}
```

| Field | Meaning |
|---|---|
| `id` | minted when the action is **staged**, not when sent, so every resend of the same action carries the same id |
| `kit`, `slot` | the **target** slot. `""` for a spare marked `broken` and for `restore` |
| `old*` | `replace`/`fill`/`move`: what was in the target slot. `remove`/`broken`: the item taken out |
| `new*` | `replace`/`fill`/`move`: the item going in. `restore`: the item returning to service |
| `*Ref` | the tracker `id`. **The scripts compare these, not tags** |
| `fromKit`, `fromSlot` | `move` only |
| `displacedTo` | `replace` → `spares`; `move` onto an occupied slot → `swap` or `spares`; otherwise `""` |

Response body is always `{ "status": "<script result>" }`: `200` applied or a harmless duplicate · `409` `conflict:` or `invalid:` (not retried) · `504`/`408` **never retried** (the run may still finish; the page tells the admin to reload and check) · `429`/`5xx` retried by the existing `postJsonWithRetry`, safe because of the `id`.

### 5c. `HW_KIT_UPDATE_URL` — `HWTracker KitUpdate`

`POST`, `Content-Type: application/json`, **one batch per action**:

```json
{
  "batchId": "ksw-mx9i6nqqwkijuf",
  "items": [
    { "id": "12346", "expectedKit": "",             "newKit": "Sesame Kit 2", "newStatus": "" },
    { "id": "12345", "expectedKit": "Sesame Kit 2", "newKit": "",             "newStatus": "broken" },
    { "id": "60001", "expectedKit": null,           "newKit": null,           "newStatus": "broken" }
  ]
}
```

| Field | Meaning |
|---|---|
| `batchId` | the action's `id`; for logging only |
| `id` | the tracker's device `id`. The **only** way a row is found |
| `expectedKit` | what this page last loaded for the device's `kit` |
| `newKit` | what to write; `""` clears the cell; **`null` = leave the kit cell alone and do not check it** (paired MacBooks) |
| `newStatus` | `""` = leave status alone; otherwise `instock`, `inuse` or `broken` |

Response (always `{ "status": … }`; `500` is `{ "status": "error" }`): `200 {"status":"applied"}` · `200 {"status":"already-applied"}` · `409 {"status":"conflict: …"}` (nothing written, **not retried**) · `504`/`408` **never retried** · `429`/`5xx` retried (safe: the script is idempotent).

## 6. Office Script: KitSwap Log

| | |
|---|---|
| Script name (exact) | **`KitSwap Log`** |
| Workbook | `Daily_Technical_Issue_Tracker.xlsx` |
| Tables it needs | `KitRoster` and `KitSwapLog` (section 3) |
| Reference copy | `KitSwap-Log.OfficeScript.ts` in this folder |

**Create it:** open the workbook in Excel for the web → **Automate** tab → **New script** → delete the template → paste the **whole** contents of `KitSwap-Log.OfficeScript.ts` → rename the script to `KitSwap Log` (top of the code pane) → **Save**. As with the other scripts, change it in Excel first and update the repo copy second.

**Parameters** (the `main` signature, in this order; all `string`; every one is always sent, `""` when it does not apply). These are exactly the names Power Automate shows as `ScriptParameters/<name>` in the Run script action (section 9, step 3):

| # | Parameter | Mapped from the trigger field | Example |
|---|---|---|---|
| 1 | `id` | `id` | `ksw-mx9i6nqqwkijuf` |
| 2 | `ts` | `ts` | `12/4/2026, 1:36:06 PM PST` |
| 3 | `admin` | `admin` | `Example Admin` |
| 4 | `action` | `action` | `replace` |
| 5 | `kit` | `kit` | `Kit 2` |
| 6 | `slot` | `slot` | `Ambi-Mic` |
| 7 | `oldDevice` | `oldDevice` | `Ambi-Mic` |
| 8 | `oldSerial` | `oldSerial` | |
| 9 | `oldTag` | `oldTag` | `EXAMPLE-0001` |
| 10 | `oldRef` | `oldRef` | `12345` |
| 11 | `newDevice` | `newDevice` | `Ambi-Mic` |
| 12 | `newSerial` | `newSerial` | |
| 13 | `newTag` | `newTag` | `EXAMPLE-0002` |
| 14 | `newRef` | `newRef` | `12346` |
| 15 | `fromKit` | `fromKit` | |
| 16 | `fromSlot` | `fromSlot` | |
| 17 | `displacedTo` | `displacedTo` | `spares` |
| 18 | `reason` | `reason` | `Mic crackles on channel 2` |

Each parameter is mapped to the trigger field **of the same name**, picked from the dynamic content list, never by position.

One run does everything for one action and writes nothing until every check has passed:

1. **Dedupe** — if `id` is already in `KitSwapLog`, return `duplicate`.
2. **Check** — every slot the action will change must still hold the device the page expected, **compared by `Device Ref`** (trimmed, case-insensitive), never by tag. Otherwise `conflict: …`.
3. **Write** — update the affected `KitRoster` rows (`Device`, `Serial Number`, `Asset #`, `Device Ref`, `Status`, `Updated`, `Updated By`, `Last Swap Id`), then append one `KitSwapLog` row **by header**.

**Returns** (a string; in the flow it is `outputs('Apply')?['body']?['result']`): `applied` · `duplicate` · `conflict: …` · `invalid: …` (including a blank reason). A missing or renamed required column **throws**, naming the column, which fails the run. Office Scripts are not transactional: the conflict check catches the realistic case (someone changed a kit between your load and your confirm); it is not a lock.

## 7. Hardware Tracker sync: HWTracker KitUpdate

**A new flow and a new script, separate from everything the tracker already has.**

| | |
|---|---|
| Script name (exact) | **`HWTracker KitUpdate`** |
| Workbook | `Hardware Tracker Data.xlsx` (the Hardware Tracker's own workbook) |
| Table it touches | `Devices` |
| Columns it uses (by header) | `id`, `kit`, `status` (the table's other columns, `tag`, `model`, `serial`, `bucket`, `location`, `tags`, `notes`, are never read or written) |
| Reference copy | `HWTracker-KitUpdate.OfficeScript.ts` in this folder |

**Create it:** open `Hardware Tracker Data.xlsx` in Excel for the web → **Automate** → **New script** → paste the whole of `HWTracker-KitUpdate.OfficeScript.ts` → name it `HWTracker KitUpdate` → **Save**. Do not edit the tracker's existing scripts or flows.

**Parameters:** exactly one.

| Parameter | Type | Mapped from | Example |
|---|---|---|---|
| `itemsJson` | `string` | the expression `string(triggerBody()?['items'])` | `[{"id":"12346","expectedKit":"","newKit":"Sesame Kit 2","newStatus":""}]` |

**What it does.** Why not the tracker's own Save: Save rewrites whole tables from a browser's copy. Check In/Out never posts a whole-table payload. This script touches exactly the cells it is asked to, and nothing else:

- it finds each row by **`id`** (a missing or duplicated `id` refuses the batch);
- it writes **only the `kit` cell**, and optionally the **`status` cell**, of those rows. No other column, no new rows, no deleted rows;
- columns are **matched by header name**; a missing header throws, naming it;
- comparisons are trimmed and case-insensitive; what is written is exactly `newKit`.

Rules, in order:

1. Every row is looked up first. Unknown or duplicate `id` → `conflict`.
2. An item is already done when its kit equals `newKit` (or `newKit` is `null`) **and** its status equals `newStatus` (or `newStatus` is empty). That makes a retry of a batch that really did land a harmless no-op.
3. Otherwise the row's current kit must equal `expectedKit` (skipped when `expectedKit` is `null`). **If any item fails, nothing is written** and the result is `conflict: …` (all-or-nothing, so a swap can never half-apply).
4. Only then are the cells written.

**Returns** (a string, `outputs('Apply')?['body']?['result']`): `applied` · `already-applied` · `conflict: …`. An invalid `itemsJson` also returns `conflict: …` so the flow answers `409`.

The item contract (`id`, `expectedKit`, `newKit`, `newStatus`, and what `null` means) is in section 5c.

### What the tracker's own Save does about this, and the remaining gap

The Hardware Tracker's full Save is guarded by a **fingerprint check that includes `kit`**: before it writes, it compares what the browser loaded with what is in the workbook, so a tracker tab left open from before a kit change **is blocked from overwriting** the new kit values.

**The gap that remains:** a Save can still revert a kit change if it happens **within `SAVE_SETTLE_MS` (3 s)** of that change, or **when the guard's check request itself fails**. In either case an older `kit` value can overwrite a kit change made here. The Kits tab does not currently compare the roster with the tracker and warn about a mismatch (a possible follow-up); re-applying the change through the Kits tab fixes it. Closing the gap needs a change to the tracker's Save, which is outside this feature.

The Check In/Out side **never retries a `504` or `408`** from this flow (or from the log flow): the run may have completed, so it reports "may still have gone through, reload and check". A `409` is never retried either.

## 8. Power Automate: `KitSwap - Load`

| | |
|---|---|
| Flow name (exact) | **`KitSwap - Load`** |
| Type | Instant cloud flow, trigger **When an HTTP request is received** |
| Page constant | `KIT_LOAD_URL` |
| Called by | the Kits tab (admins) and, read-only and once per session, the Check Out pairing hint (everyone) |

Build it:

1. **Create → Instant cloud flow.** Name `KitSwap - Load`. Trigger: **When an HTTP request is received** → **Skip** the action picker. In the trigger set **Who can trigger the flow?** to **Anyone** (same as the other flows). **Request Body JSON Schema** can be left empty; no body is sent.
2. **+ New step → Excel Online (Business) → List rows present in a table.** Rename the action **`Roster`** (click `…` → Rename). Location: the SharePoint site / OneDrive the workbook is in. Document Library: its library. File: `Daily_Technical_Issue_Tracker.xlsx`. Table: **`KitRoster`**. Then `…` → **Settings** → **Pagination: On**, **Threshold `10000`**.
3. **+ New step → List rows present in a table** again. Rename it **`Log`**. Same location and file. Table: **`KitSwapLog`**. **Pagination: On**, threshold `10000`.
4. **+ New step → Response** (the HTTP **Response** action). Status Code `200`. Headers: key `Content-Type`, value `application/json`. Body:

   ```
   {
     "roster": @{body('Roster')?['value']},
     "log": @{body('Log')?['value']}
   }
   ```

   Type the shape, then place the two `value` fields by choosing **value** from the dynamic content of `Roster` and `Log` (or paste the expressions above into the **Expression** tab).
5. **Save.** Copy the **HTTP POST URL** from the trigger. That is `KIT_LOAD_URL`. Treat it like the other flow URLs: do not paste it into issues, chat or screenshots.

Response body shape: section 5a.

## 9. Power Automate: `KitSwap - Log`

| | |
|---|---|
| Flow name (exact) | **`KitSwap - Log`** |
| Type | Instant cloud flow, trigger **When an HTTP request is received** |
| Page constant | `KIT_SWAP_LOG_URL` |
| Script it runs | `KitSwap Log` on `Daily_Technical_Issue_Tracker.xlsx` |

Build it:

1. **Create → Instant cloud flow.** Name `KitSwap - Log`. Trigger **When an HTTP request is received**, **Who can trigger the flow?: Anyone**. **Request Body JSON Schema** (paste exactly; all 18 are always sent as strings):

   ```json
   {
     "type": "object",
     "properties": {
       "id":          { "type": "string" },
       "ts":          { "type": "string" },
       "admin":       { "type": "string" },
       "action":      { "type": "string" },
       "kit":         { "type": "string" },
       "slot":        { "type": "string" },
       "oldDevice":   { "type": "string" },
       "oldSerial":   { "type": "string" },
       "oldTag":      { "type": "string" },
       "oldRef":      { "type": "string" },
       "newDevice":   { "type": "string" },
       "newSerial":   { "type": "string" },
       "newTag":      { "type": "string" },
       "newRef":      { "type": "string" },
       "fromKit":     { "type": "string" },
       "fromSlot":    { "type": "string" },
       "displacedTo": { "type": "string" },
       "reason":      { "type": "string" }
     },
     "required": ["id","ts","admin","action","kit","slot","oldDevice","oldSerial","oldTag","oldRef",
                  "newDevice","newSerial","newTag","newRef","fromKit","fromSlot","displacedTo","reason"]
   }
   ```

2. **Concurrency control stays OFF.** Power Automate refuses to enable it on a flow with synchronous Response actions, so two requests can run at the same moment. That is acceptable because the script is idempotent: a repeat of the same `id` returns `duplicate`, and the conflict check refuses a change made against a stale roster. (It is not a lock; section 6.)
3. **+ New step → Excel Online (Business) → Run script.** Rename it **`Apply`**. Location, Document Library: where the workbook is. File: `Daily_Technical_Issue_Tracker.xlsx`. Script: **`KitSwap Log`**. The 18 script parameters then appear; set each to the trigger field of the **same name** (dynamic content from the trigger, or the expression `triggerBody()?['<name>']`):

   | Run script parameter | Value |
   |---|---|
   | `ScriptParameters/id` | `triggerBody()?['id']` |
   | `ScriptParameters/ts` | `triggerBody()?['ts']` |
   | `ScriptParameters/admin` | `triggerBody()?['admin']` |
   | `ScriptParameters/action` | `triggerBody()?['action']` |
   | `ScriptParameters/kit` | `triggerBody()?['kit']` |
   | `ScriptParameters/slot` | `triggerBody()?['slot']` |
   | `ScriptParameters/oldDevice` | `triggerBody()?['oldDevice']` |
   | `ScriptParameters/oldSerial` | `triggerBody()?['oldSerial']` |
   | `ScriptParameters/oldTag` | `triggerBody()?['oldTag']` |
   | `ScriptParameters/oldRef` | `triggerBody()?['oldRef']` |
   | `ScriptParameters/newDevice` | `triggerBody()?['newDevice']` |
   | `ScriptParameters/newSerial` | `triggerBody()?['newSerial']` |
   | `ScriptParameters/newTag` | `triggerBody()?['newTag']` |
   | `ScriptParameters/newRef` | `triggerBody()?['newRef']` |
   | `ScriptParameters/fromKit` | `triggerBody()?['fromKit']` |
   | `ScriptParameters/fromSlot` | `triggerBody()?['fromSlot']` |
   | `ScriptParameters/displacedTo` | `triggerBody()?['displacedTo']` |
   | `ScriptParameters/reason` | `triggerBody()?['reason']` |

4. **+ New step → Control → Condition.** Rename it **`IsRefused`** (Power Automate does not allow `?` in action names). Choose **Edit in advanced mode** and enter:

   ```
   @or(startsWith(string(outputs('Apply')?['body']?['result']), 'conflict'), startsWith(string(outputs('Apply')?['body']?['result']), 'invalid'))
   ```

   - **If yes:** **Response**: Status Code `409`, Headers `Content-Type: application/json`, Body `{ "status": "@{outputs('Apply')?['body']?['result']}" }`.
   - **If no:** **Response**: Status Code `200`, same header, same body.
5. A failure branch, so a broken script answers the page instead of hanging until the gateway gives up: under `Apply`, **Add a parallel branch → Response**: Status Code `500`, header `Content-Type: application/json`, body `{ "status": "error" }`. On that Response's `…` → **Configure run after**: tick **has failed** and **has timed out**, untick **is successful**.
6. **Save.** Copy the **HTTP POST URL** from the trigger: that is `KIT_SWAP_LOG_URL`.

The Device Issue for a broken item is **not** filed by this flow; the page files it (section 12).

### 9b. Power Automate: `HWTracker KitUpdate`

| | |
|---|---|
| Flow name (exact) | **`HWTracker KitUpdate`** |
| Type | Instant cloud flow, trigger **When an HTTP request is received** |
| Page constant | `HW_KIT_UPDATE_URL` |
| Script it runs | `HWTracker KitUpdate` on `Hardware Tracker Data.xlsx` |

1. **Create → Instant cloud flow.** Name `HWTracker KitUpdate`. Trigger **When an HTTP request is received**, **Who can trigger the flow?: Anyone**. **Request Body JSON Schema** (paste exactly). `items` is deliberately not described further: its entries carry `null`s, and the script validates every entry itself.

   ```json
   {
     "type": "object",
     "properties": {
       "batchId": { "type": "string" },
       "items":   { "type": "array" }
     },
     "required": ["batchId", "items"]
   }
   ```

2. **Concurrency control stays OFF** (Power Automate refuses it with synchronous Response actions). The script is idempotent and all-or-nothing, so concurrent or repeated batches are safe: a repeat is `already-applied`, a stale one is a `conflict`.
3. **Excel Online (Business) → Run script.** Rename **`Apply`**. Location, Document Library: where the **Hardware Tracker's** workbook is. File: `Hardware Tracker Data.xlsx`. Script: **`HWTracker KitUpdate`**. Mapping:

   | Run script parameter | Value |
   |---|---|
   | `ScriptParameters/itemsJson` | `string(triggerBody()?['items'])` (use the **Expression** tab) |

4. **Condition**, rename it **`IsRefused`**, advanced mode:

   ```
   @startsWith(string(outputs('Apply')?['body']?['result']), 'conflict')
   ```

   - **If yes:** **Response** `409`, header `Content-Type: application/json`, body `{ "status": "@{outputs('Apply')?['body']?['result']}" }`.
   - **If no:** **Response** `200`, same header and body.
5. **Parallel branch under `Apply` → Response** `500`, body `{ "status": "error" }`, **Configure run after**: **has failed** and **has timed out** only.
6. **Save.** Copy the trigger's **HTTP POST URL**: that is `HW_KIT_UPDATE_URL`.

Contract (request, the `null` rules, responses): section 5c. Nothing else in the tracker's workbook or flows is touched, and this flow is **not** a variant of its Save flow.

## 10. Wiring it into `index.html`, and the save sequence

The three constants near the other flow URLs hold the built flows' URLs on this draft branch (shown here as placeholders; do not paste the real ones into issues or chat):

```js
const KIT_LOAD_URL      = "PASTE_YOUR_KITSWAP_LOAD_FLOW_URL_HERE";
const KIT_SWAP_LOG_URL  = "PASTE_YOUR_KITSWAP_LOG_FLOW_URL_HERE";
const HW_KIT_UPDATE_URL = "PASTE_YOUR_HWTRACKER_KITUPDATE_FLOW_URL_HERE";
```

If a constant is ever set back to a `PASTE_YOUR…` placeholder the Kits tab shows a banner saying which is missing and makes no request. Before the first live save, test the flows against **copies** of both workbooks.

**What Confirm does, in order:**

1. **Tracker first** (skipped when the action touches no tracker field, for example a MacBook swap): `POST HW_KIT_UPDATE_URL`. The page goes by the HTTP status (`200` ok, `409` refused, `500` retried because the script is idempotent) and also treats a `200` whose `status` starts with `conflict` or `invalid` as refused. A `409` stops here: "Nothing was saved", reload. A `504`/`408` stops here too and is **not retried**.
2. **Then the roster and log**: `POST KIT_SWAP_LOG_URL`, same `id` on every attempt.
3. **For `broken` only**, file the Device Issue (section 12). A failure here does not undo the change and is reported separately.

If step 2 comes back `409` after step 1 succeeded, the roster no longer matches what the admin was looking at: the panel says so and offers **Reload** instead of a pointless retry. If step 2 fails any other way after step 1 succeeded, the panel says the Hardware Tracker **was** updated and the button becomes **Retry saving log**; the retry sends the log again with the same `id` and does **not** resend the tracker batch. (Even if it did, the batch is idempotent.)

The tracker and the log are two separate systems, so they cannot be made atomic. The order is chosen so that the failure that can occur is the harmless one: a correct tracker with a log row still to write, which the retry repairs. The reverse (log written, tracker not) cannot happen.

## 11. Go-live reconciliation (one time, not run)

The N:Q roster is the source of truth. Before the Kits tab is used, make the tracker's `kit` column agree with it for the **four required slots**. Run this **once**, through the **`HWTracker KitUpdate`** flow, **by `id`**, never by tag, and never by editing the tracker by hand or through its Save. **It has not been run.**

### 11a. The id table

The ids below come from the `Devices` table of `Hardware Tracker Data.xlsx` (read by the owner) and are the same values as the roster's `Device Ref` column (section 3a). **`DC0API` is duplicated in the tracker: this table uses id 261 (serial `0724A177B0064`); id 189 has the same tag and must never be touched.** `DC0BTU` is id **262** and is already in `Sesame Kit 1`; id **261** is already in `Sesame Kit 2`.

| Tag | Roster slot | Model (`Devices.model`) | Tracker `id` | Note |
|---|---|---|---|---|
| DC0AQF | Kit 1 · SSD | 8 TB SSD | 224 |  |
| DC0APE | Kit 1 · Ambi-Mic | Ambi-Mic | 186 | go-live: set |
| DC0ANQ | Kit 1 · Camera | Insta 360 X5 | 153 |  |
| DC0BTU | Kit 1 · Radio Wave Transmitter | Radio Wave Transmitter | 262 | go-live: already `Sesame Kit 1` (no-op). The old grid calls it `DC0BTW`, which is not in the tracker; resolved by serial |
| DC0ALU | Kit 1 · Paired MacBook 1 | MacBook | 87 | roster only |
| DC0ALQ | Kit 1 · Paired MacBook 2 | MacBook | 79 | roster only |
| DC0AQG | Kit 2 · SSD | 8 TB SSD | 225 |  |
| DC0APL | Kit 2 · Ambi-Mic | Ambi-Mic | 187 |  |
| DC0AKV | Kit 2 · Camera | Insta 360 X5 | 9 |  |
| DC0API | Kit 2 · Radio Wave Transmitter | Radio Wave Transmitter | 261 | **Use id 261 (serial `0724A177B0064`).** `DC0API` is duplicated in the tracker: id 189 has the same tag. **Never look this one up by tag, and never touch 189.** The old grid calls it `DC0BTV`. go-live: already `Sesame Kit 2` (no-op) |
| DC0AK9 | Kit 2 · Paired MacBook 1 | MacBook | 33 | roster only |
| DC0AN1 | Kit 2 · Paired MacBook 2 | MacBook | 172 | roster only |
| DC0ALJ | Kit 3 · SSD | 8 TB SSD | 66 |  |
| DC0AL8 | Kit 3 · Ambi-Mic | Ambi-Mic | 101 | go-live: set |
| DC0AMA | Kit 3 · Camera | Insta 360 X5 | 105 |  |
| DC0AOM | Kit 3 · Radio Wave Transmitter | Radio Wave Transmitter | 188 |  |
| DC0AND | Kit 3 · Paired MacBook 1 | MacBook | 140 | roster only |
| DC0AAA | Kit 3 · Paired MacBook 2 | MacBook | 28 | roster only |
| DC0ANL | Kit 4 · SSD | 8 TB SSD | 148 |  |
| DC0AM8 | Kit 4 · Ambi-Mic | Ambi-Mic | 129 |  |
| DC0AOE | Kit 4 · Camera | Insta 360 X5 | 62 |  |
| DC0APG | Kit 4 · Radio Wave Transmitter | Radio Wave Transmitter | 190 | go-live: set |
| DC0ALV | Kit 4 · Paired MacBook 1 | MacBook | 88 | roster only |
| DC0AK8 | Kit 4 · Paired MacBook 2 | MacBook | 34 | roster only |
| DC0AM0 | Kit 5 · SSD | 8 TB SSD | 126 |  |
| DC0AK0 | Kit 5 · Ambi-Mic | Ambi-Mic | 16 |  |
| DC0AON | Kit 5 · Camera | Insta 360 X5 | 179 | go-live: set |
| DC0APN | Kit 5 · Radio Wave Transmitter | Radio Wave Transmitter | 193 |  |
| DC0AMP | Kit 5 · Paired MacBook 1 | MacBook | 121 | roster only |
| DC0AN3 | Kit 5 · Paired MacBook 2 | MacBook | 173 | roster only |
| DC0APJ | (not in the roster) | Ambi-Mic | 183 | go-live: clear (was Kit 1's mic) |
| DC0AAH | (not in the roster) | Ambi-Mic | 131 | go-live: clear (was Kit 3's mic) |
| DC0APC | (not in the roster) | Radio Wave Transmitter | 191 | go-live: clear (was Kit 4's transmitter) |
| DC0ANF | (not in the roster) | Insta 360 X5 | 81 | go-live: clear (was Kit 5's camera) |

### 11b. The batch

Ten items, all required-slot devices; **no MacBook is touched**, and the SSDs already agree with the tracker's `kit` column. Items 9 and 10 (`DC0BTU` id 262 and id 261) are **already** in `Sesame Kit 1` / `Sesame Kit 2`, so their `expectedKit` is their current value and they come back as no-ops.

| # | Device | id | Set `kit` to | `expectedKit` (what the tracker has today) |
|---|---|---|---|---|
| 1 | DC0APE | 186 | `Sesame Kit 1` | `""` |
| 2 | DC0APJ | 183 | `""` | `Sesame Kit 1` |
| 3 | DC0AL8 | 101 | `Sesame Kit 3` | `""` |
| 4 | DC0AAH | 131 | `""` | `Sesame Kit 3` |
| 5 | DC0APG | 190 | `Sesame Kit 4` | `""` |
| 6 | DC0APC | 191 | `""` | `Sesame Kit 4` |
| 7 | DC0AON | 179 | `Sesame Kit 5` | `""` |
| 8 | DC0ANF | 81 | `""` | `Sesame Kit 5` |
| 9 | DC0BTU (Kit 1 transmitter) | 262 | `Sesame Kit 1` | `Sesame Kit 1` |
| 10 | tag `DC0API` (Kit 2 transmitter) | **261** | `Sesame Kit 2` | `Sesame Kit 2` |

As the request body:

```json
{
  "batchId": "go-live-reconciliation-1",
  "items": [
    { "id": "186", "expectedKit": "",             "newKit": "Sesame Kit 1", "newStatus": "" },
    { "id": "183", "expectedKit": "Sesame Kit 1", "newKit": "",             "newStatus": "" },
    { "id": "101", "expectedKit": "",             "newKit": "Sesame Kit 3", "newStatus": "" },
    { "id": "131", "expectedKit": "Sesame Kit 3", "newKit": "",             "newStatus": "" },
    { "id": "190", "expectedKit": "",             "newKit": "Sesame Kit 4", "newStatus": "" },
    { "id": "191", "expectedKit": "Sesame Kit 4", "newKit": "",             "newStatus": "" },
    { "id": "179", "expectedKit": "",             "newKit": "Sesame Kit 5", "newStatus": "" },
    { "id": "81",  "expectedKit": "Sesame Kit 5", "newKit": "",             "newStatus": "" },
    { "id": "262", "expectedKit": "Sesame Kit 1", "newKit": "Sesame Kit 1", "newStatus": "" },
    { "id": "261", "expectedKit": "Sesame Kit 2", "newKit": "Sesame Kit 2", "newStatus": "" }
  ]
}
```

Procedure:

1. Build and test `HWTracker KitUpdate` against a **copy** of `Hardware Tracker Data.xlsx` first.
2. Check each id against the `tag` **and** the model in the tracker (11a), just before sending.
3. `POST` the batch to the `HWTracker KitUpdate` flow's URL (not done from this repo or its tests) (for example `Invoke-RestMethod -Method Post -ContentType application/json -Uri '<flow URL>' -Body (Get-Content batch.json -Raw)`; keep the URL out of shell history and chat). One batch, one call.
4. A **`409 conflict`** means the tracker is not how this table assumes (say a device already carries another kit). **Nothing was written.** Fix the surprise (or the `expectedKit` for that item), then resend.
5. **Safe to resend.** If the batch already landed, the answer is `already-applied` and nothing changes. An item whose kit is already the target counts as done, which is why items 9 and 10 are no-ops.
6. Check the Kits tab afterwards: the four displaced devices (DC0APJ, DC0AAH, DC0APC, DC0ANF) are now ordinary lab spares, and no roster row shows a missing-`Device Ref` warning.

The preview exercises this exact batch (with made-up ids) using `?prereconcile=1` (section 14).

## 12. Repair / Broken files a Device Issue

Dropping an item on **Repair / Broken** also files a Device Issue, through the **existing** mechanism, with no new flow: `postIssue()` in `index.html`, which posts to `ISSUES_LOG_URL` (the same call a Damaged check-in uses). The payload is the existing fourteen fields:

| Field | Value |
|---|---|
| `id` | `iss-…` minted by the page |
| `ts` | Pacific timestamp |
| `reportedBy`, `partner` | the signed-in admin and their partner |
| `project`, `location` | the device's project and location from the tracker |
| `serial`, `tag`, `deviceType` | the device's |
| `description` | `Marked broken from the Kits tab (was in Kit 2 · Camera): <reason>` |
| `context` | `Other` |
| `status`, `resolutionNotes` | `Open`, blank (set by `postIssue`; the Audit Lead owns them afterwards) |
| `deviceRef` | the tracker `id` |

It is filed **after** the kit change is saved. If it fails, the change stands and the page says the issue was not filed (or, on `504`/`408`, "check Device Issues before filing it again": it is never retried). "Return to service" sets the tracker status back to `instock`; the Device Issue is left for the Audit Lead to resolve, and until they do the device is not offered as a spare.

## 13. Access control: UI gating only

The tab and panel are shown only when the signed-in person's **Credentials `role`** is `Admin` (trimmed, case-insensitive; `Mod` and anything else sees nothing). It is re-checked after every Load from the freshly loaded Credentials list, fails closed until the first load, and the panel's data is dropped when the role is not Admin. It is unrelated to `sessionRole`.

**This is UI gating only, not security.** The flows are open URLs, like every other flow here: anyone with `KIT_LOAD_URL`, `KIT_SWAP_LOG_URL` or `HW_KIT_UPDATE_URL` (all readable in the page source once filled in) can call them directly. If that matters, the flows need their own authentication, for example an Entra-protected trigger. That is a larger change than this tab, and it matters more now that one of the flows writes to the Hardware Tracker.

## 14. Trying it locally with everything mocked

```bash
node preview/serve.js           # http://localhost:8099/             signed in as a fake Admin
                                # http://localhost:8099/?user=mod    a fake Mod: no Kits tab
                                # ?kitlog=504|409|500                make the roster/log call fail
                                # ?hwupdate=504|409|500              make the tracker update fail
                                # ?issuelog=500                      make the Device Issue call fail
                                # ?prereconcile=1                    tracker as it is BEFORE section 11
                                # ?numrefs=1                        Device Ref arrives as a number, as an unformatted column would
                                # ?kitload=500                       make the roster load fail (the Check Out hint just disappears)
                                # ?nomacout=1                        empty checkout log (shows the Check Out hint)
```

`preview/serve.js` serves a copy of `index.html` from memory (the file on disk is untouched), replaces **every** flow URL constant with `https://mock.invalid/<NAME>` and injects `preview/kits-mock.js`, which answers those fake URLs from fake data (fake users, fake serials, made-up ids; the real asset numbers appear only because the roster is expressed in them) and applies actions with the same rules as the two Office Scripts. The server refuses to start if a real Power Automate URL is still in the page, and the mock throws on any other network call.

## 15. Decisions

Confirmed by the owner:

- **SSD model string** is exactly `8 TB SSD` (checked against `Hardware Tracker Data.xlsx`).
- **The roster keeps an SSD row per kit** (30 rows), not wide columns.
- **"Return to service" sets status `instock`.**
- **The pairing hint is shown to Mods as well as admins**, through the small read-only roster load described in section 2.
- **UI-only admin gating is accepted for now** (section 13).
- **The go-live id list** is prepared in section 11, with the ids still to be filled in (the workbook could not be read from here).

Design decisions (easy to change):

- **Violet** stays the accent. Green is only for "you can drop here"; red for refused and Repair.
- **Identity is the tracker `id`** everywhere (page, both scripts, both payloads, the roster's `Device Ref`), because tags are not unique.
- **Tracker first, then roster/log**, each idempotent, with a "Retry saving log" that does not resend the tracker batch (section 10).
- **Kit-to-kit onto an occupied slot defaults to a swap**, with "send to spares" as the alternative.
- **Paired MacBooks live only in the roster.** Their tracker `kit` is never read as a guard or written; only `status` can change (broken / return to service).
- **The third checkbox column's header is deliberately not written in this public repo**; it is called "the third verification checkbox column".

Still open:

1. The tracker ids in section 11a (and so the roster's `Device Ref` column) need filling in.
2. The roster-versus-tracker mismatch banner (section 7) is not built.
