# Kits tab (admin only) — data model, contracts and flow setup

> **Status: proposal, built for review.** Nothing here is live. `KIT_LOAD_URL`, `KIT_SWAP_LOG_URL` and `HW_KIT_UPDATE_URL` in `index.html` are placeholders, the Kits tab calls nothing until real URLs are pasted in, and none of the tables, scripts or flows below exist yet. Everything in this document is for the workbook owner to approve before it is built. The reconciliation in section 11 has **not** been run.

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
15. [Decisions and open questions](#15-decisions-and-open-questions)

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
| `SSD` | SSD | yes | `8 TB SSD` (see open question 1) | `Sesame Kit N` |
| `Ambi-Mic` | mic | yes | `Ambi-Mic` | `Sesame Kit N` |
| `Camera` | camera | yes | `Insta 360 X5` | `Sesame Kit N` |
| `Radio Wave Transmitter` | transmitter | yes | `Radio Wave Transmitter` | `Sesame Kit N` |
| `Paired MacBook 1`, `Paired MacBook 2` | MacBook | **no** | `MacBook` | **never written** |

Rules that follow from the owner's correction:

- **Paired MacBooks are not a kit slot that forces anything.** Check Out and Check In do not require them. The Check Out tab already has a "MacBook" row in its checklist; that logic is untouched.
- **MacBooks are never written to the tracker's `kit` column.** Only the four required items get `Sesame Kit N`. The pairing lives **only** in the roster (and the log). When a MacBook is swapped, re-paired or removed the tracker gets no request at all; when one is marked broken or returned to service the tracker gets a **status-only** update (`newKit: null`, see section 7).
- **Re-pairing:** drag a MacBook onto a paired slot (spare to slot, or slot to slot across kits, with the same swap / send-to-spares choice as other items). A MacBook can only go on a paired slot and a non-MacBook can never go on one. Every change is logged with a reason.
- **A non-blocking hint on Check Out.** When an admin has something from a kit in the basket and no MacBook yet, the checklist says "MacBook: Kit 1 is usually paired with DC0xxx and DC0yyy." It only reads the roster already loaded on the Kits tab, so it shows for admins who have opened Kits in that browser session and not for Mods (open question 4). It never changes what is required.
- **Spares** are devices with `bucket = Sesame` and `location = NV.LasVegas` (the UI labels this "LV Lab"; no such string exists in the tracker), of one of the five models above, minus anything already in a kit (`kit` not blank), `status = broken`, checked out, or with an open Device Issue. `instock` and `inuse` both count as available. Same type only: the page matches by model.

## 3. Workbook: the Kit History Log restructure

**Described here only; not applied.** The old manual history rows can be deleted, and columns can be added, removed or reordered freely: the scripts and the site match columns **by header, never by position**. Rework the **Kit History Log** sheet of `Daily_Technical_Issue_Tracker.xlsx` into two Excel tables.

### 3a. `KitRoster` — one row per slot, 30 rows (this is the N:Q grid, made a table)

The current N:Q grid is the source of truth for what is in each kit. It needs an **SSD** added. In the table form each slot is a row, so the SSD is simply a sixth row per kit (`Slot = SSD`). A table is what lets both scripts find a slot by header and compare by `Device Ref`.

| Column | Required | Notes |
|---|---|---|
| `Kit` | yes | `Kit 1` … `Kit 5` |
| `Slot` | yes | exactly one of `SSD`, `Ambi-Mic`, `Camera`, `Radio Wave Transmitter`, `Paired MacBook 1`, `Paired MacBook 2` |
| `Device` | yes | what the item is (the tracker model); shown on the card |
| `Serial Number` | yes | may be blank |
| `Asset #` | yes | display only. Trim before storing. **Never used to match**: tags are not unique |
| `Device Ref` | yes | the Hardware Tracker `id`. **This is the identity** the page and the script compare |
| `Status` | yes | `Active` or `Empty`. The script writes `Empty` when a slot has nothing in it |
| `Updated`, `Updated By`, `Last Swap Id` | yes | written by the script |

Seed rows, from the owner's roster. Asset numbers are the owner's. In the grid the Kit 1 / Kit 2 transmitters are written `DC0BTW` / `DC0BTV`; those tags do not exist in the tracker and resolve **by serial** to `DC0BTU` (Kit 1) and **id 261** (Kit 2, which is tag `DC0API`, serial `0724A177B0064`). Fill `Device Ref` for each row from the tracker's `id` column, by looking up the tag (serial for the transmitters). The one id known up front is **261**. Do **not** look up `DC0API` by tag: it also matches id 189.

```csv
Kit,Slot,Device,Serial Number,Asset #,Device Ref,Status
Kit 1,SSD,8 TB SSD,,DC0AQF,<id>,Active
Kit 1,Ambi-Mic,Ambi-Mic,,DC0APE,<id>,Active
Kit 1,Camera,Insta 360 X5,,DC0ANQ,<id>,Active
Kit 1,Radio Wave Transmitter,Radio Wave Transmitter,<serial of DC0BTU>,DC0BTU,<id>,Active
Kit 1,Paired MacBook 1,MacBook,,DC0ALU,<id>,Active
Kit 1,Paired MacBook 2,MacBook,,DC0ALQ,<id>,Active
Kit 2,SSD,8 TB SSD,,DC0AQG,<id>,Active
Kit 2,Ambi-Mic,Ambi-Mic,,DC0APL,<id>,Active
Kit 2,Camera,Insta 360 X5,,DC0AKV,<id>,Active
Kit 2,Radio Wave Transmitter,Radio Wave Transmitter,0724A177B0064,DC0API,261,Active
Kit 2,Paired MacBook 1,MacBook,,DC0AK9,<id>,Active
Kit 2,Paired MacBook 2,MacBook,,DC0AN1,<id>,Active
Kit 3,SSD,8 TB SSD,,DC0ALJ,<id>,Active
Kit 3,Ambi-Mic,Ambi-Mic,,DC0AL8,<id>,Active
Kit 3,Camera,Insta 360 X5,,DC0AMA,<id>,Active
Kit 3,Radio Wave Transmitter,Radio Wave Transmitter,,DC0AOM,<id>,Active
Kit 3,Paired MacBook 1,MacBook,,DC0AND,<id>,Active
Kit 3,Paired MacBook 2,MacBook,,DC0AAA,<id>,Active
Kit 4,SSD,8 TB SSD,,DC0ANL,<id>,Active
Kit 4,Ambi-Mic,Ambi-Mic,,DC0AM8,<id>,Active
Kit 4,Camera,Insta 360 X5,,DC0AOE,<id>,Active
Kit 4,Radio Wave Transmitter,Radio Wave Transmitter,,DC0APG,<id>,Active
Kit 4,Paired MacBook 1,MacBook,,DC0ALV,<id>,Active
Kit 4,Paired MacBook 2,MacBook,,DC0AK8,<id>,Active
Kit 5,SSD,8 TB SSD,,DC0AM0,<id>,Active
Kit 5,Ambi-Mic,Ambi-Mic,,DC0AK0,<id>,Active
Kit 5,Camera,Insta 360 X5,,DC0AON,<id>,Active
Kit 5,Radio Wave Transmitter,Radio Wave Transmitter,,DC0APN,<id>,Active
Kit 5,Paired MacBook 1,MacBook,,DC0AMP,<id>,Active
Kit 5,Paired MacBook 2,MacBook,,DC0AN3,<id>,Active
```

If the owner would rather keep the grid **wide** (one row per kit, with an SSD column next to the mic, camera, transmitter and MacBook columns), that is workable for reading but not for the scripts, which need one row per slot. Section 15, question 2.

A roster row with a blank `Device Ref` still displays, but the page shows a warning banner naming such rows and refuses to save any change that needs a tracker update for that device.

### 3b. `KitSwapLog` — append-only, one row per confirmed action

| Column | Required | Notes |
|---|---|---|
| `Swap ID` | yes | client-generated (`ksw-…`); the duplicate key |
| `Date/Time` | yes | Pacific with the zone, like the Device Issues table |
| `Admin` | yes | signed-in admin's name |
| `Action` | yes | `replace`, `fill`, `move`, `remove`, `broken`, `restore` |
| `Kit`, `Slot` | yes | the target slot (blank for a spare marked broken, a restore, and for `remove` it is the slot being emptied) |
| `Old Device`, `Old Serial Number`, `Old Asset #`, `Old Device Ref` | yes | what was there (or the item marked broken / removed) |
| `New Device`, `New Serial Number`, `New Asset #`, `New Device Ref` | yes | what goes in (or the item restored) |
| `From Kit`, `From Slot` | yes | for `move`: where the moved item came from |
| `Displaced To` | yes | `spares`, `swap` or blank (section 4) |
| `Reason` | yes | required for **every** action, including removals |
| three owner-verification checkbox columns | no | **keep, far right.** They are the three columns that sit in I, J and K of the old sheet (`HW Check In/Out`, `Current Kits` and a third tracker-owner column). Nothing reads or writes them by name, so a new row arrives unchecked and the owner ticks them as each change is confirmed elsewhere |

I have assumed the checkboxes belong on the **log** (tick per change). If they were meant for the roster, add the same three columns there: nothing in the scripts changes, because anything unknown is left blank.

Practical notes:

- Put the tables where they can grow without hitting each other (separate sheets are safest). Keep the checkbox columns the **last** columns of `KitSwapLog` so new columns slot in before them.
- **Format `Asset #`, `Serial Number` and `Device Ref` as Text.**
- **Pagination must be on** in every "List rows present in a table" action (`SETUP.md`, section 5), or the flow silently returns only 256 rows.
- Excel returns each column under its header verbatim. The page maps them in one block in `index.html` (`KIT_ROSTER_FIELDS`, `KIT_LOG_FIELDS`). Renaming a **required** header empties that field in the page with no error; change both together.

## 4. What each action does

All six need a reason. All show old vs new in the right-hand panel, including what will be written to the Hardware Tracker, before anything is saved.

| Action | Gesture | Roster result | The item that comes out | Hardware Tracker (required items) |
|---|---|---|---|---|
| `replace` | spare onto an occupied slot | slot gets the spare | goes **back to spares** | in: `Sesame Kit N`; out: blank |
| `fill` | spare onto an empty slot | slot gets the spare | none | in: `Sesame Kit N` |
| `move` | a kit item onto a slot in **another** kit | target slot gets it | `swap` or `spares` (below) | moved: target kit; displaced: origin kit (swap) or blank (spares) |
| `remove` | `✕` on a slot, or drag to the Spares zone | slot becomes **empty** | goes to spares, **not** broken | out: blank |
| `broken` | a kit item, or a spare, onto Repair / Broken | slot becomes **empty** | stays in the box | out: blank **and** `status = broken`; also files a Device Issue (section 12) |
| `restore` | "Return to service" on an item in the box | no change | becomes a spare again | `status = instock` (open question 3) |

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

Use **value**, not **body**, from each List rows action. Extra keys (`@odata.etag`, the checkbox columns) are ignored.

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

Response (no body is read): `200` applied or a harmless duplicate · `409` `conflict:` or `invalid:` (not retried) · `504`/`408` **never retried** (the run may still finish; the page tells the admin to reload and check) · `429`/`5xx` retried by the existing `postJsonWithRetry`, safe because of the `id`.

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

Response: `200 {"status":"applied"}` · `200 {"status":"already-applied"}` · `409 {"status":"conflict: …"}` (nothing written, **not retried**) · `504`/`408` **never retried** · `429`/`5xx` retried (safe: the script is idempotent).

## 6. Office Script: KitSwap Log

`KitSwap-Log.OfficeScript.ts` is the **reference copy**. Create it in Excel (Automate → New script → paste → name **`KitSwap Log`** → Save) against `Daily_Technical_Issue_Tracker.xlsx`. As with the other scripts, change it in Excel first and update the copy second.

One run does everything for one action and writes nothing until every check has passed:

1. **Dedupe** — if `id` is already in `KitSwapLog`, return `duplicate`.
2. **Check** — every slot the action will change must still hold the device the page expected, **compared by `Device Ref`** (trimmed, case-insensitive), never by tag. Otherwise return `conflict: …`.
3. **Write** — update the affected `KitRoster` rows (`Device`, `Serial Number`, `Asset #`, `Device Ref`, `Status`, `Updated`, `Updated By`, `Last Swap Id`), then append one `KitSwapLog` row by header.

It returns `applied`, `duplicate`, `conflict: …` or `invalid: …` (including a blank reason). A missing or renamed required column **throws**, naming the column. Office Scripts are not transactional; the conflict check catches the realistic case (someone changed a kit between your load and your confirm), it is not a lock.

## 7. Hardware Tracker sync: HWTracker KitUpdate

**A new flow and a new script, separate from everything the tracker already has.** `HWTracker-KitUpdate.OfficeScript.ts` is the reference copy; it is **not created live**. Create it in Excel against `Hardware Tracker Data.xlsx` (name **`HWTracker KitUpdate`**).

Why not the tracker's own Save flow: Save rewrites whole tables from a browser's copy. Check In/Out never posts a whole-table payload. This script touches exactly the cells it is asked to, and nothing else:

- it finds each row by **`id`** (a missing or duplicated `id` refuses the batch);
- it writes **only the `kit` cell**, and optionally the **`status` cell**, of those rows. No other column, no new rows, no deleted rows;
- columns (`id`, `kit`, `status`) are **matched by header name**; a missing header throws;
- comparisons are trimmed and case-insensitive; what is written is exactly `newKit`.

Rules, in order:

1. Every row is looked up first. Unknown or duplicate `id` → `conflict`.
2. An item is already done when its kit equals `newKit` (or `newKit` is `null`) **and** its status equals `newStatus` (or `newStatus` is empty). That makes a retry of a batch that really did land a harmless no-op.
3. Otherwise the row's current kit must equal `expectedKit` (skipped when `expectedKit` is `null`). **If any item fails, nothing is written** and the result is `conflict: …` (all-or-nothing, so a swap can never half-apply).
4. Only then are the cells written. Returns `applied`, or `already-applied` if there was nothing to do.

The script's parameters are `itemsJson` (the `items` array as a string) and nothing else; `batchId` is only for the flow's run history.

**Flow `HWTracker KitUpdate`:**

1. Instant cloud flow, trigger **When an HTTP request is received**, schema `{ "batchId": string, "items": array of { "id": string, "expectedKit": ["string","null"], "newKit": ["string","null"], "newStatus": string } }`. Turn on **Concurrency control**, degree of parallelism 1, if offered.
2. **Excel Online (Business) → Run script** on `Hardware Tracker Data.xlsx`, script `HWTracker KitUpdate`, `itemsJson` = `string(triggerBody()?['items'])`. Rename the action `Apply`.
3. **Condition** `startsWith(outputs('Apply')?['body']?['result'], 'conflict')` → **Yes**: Response `409`; **No**: Response `200`; body `{ "status": "@{outputs('Apply')?['body']?['result']}" }`.
4. Parallel **Response `500`** after `Apply` with Configure run after → has failed / has timed out.

### What the tracker's own Save does about this, and the remaining gap

The Hardware Tracker's full Save is guarded by a **fingerprint check that includes `kit`**: before it writes, it compares what the browser loaded with what is in the workbook, so a tracker tab left open from before a kit change **is blocked from overwriting** the new kit values.

**The gap that remains:** a Save can still revert a kit change if it happens **within `SAVE_SETTLE_MS` (3 s)** of that change, or **when the guard's check request itself fails**. In either case an older `kit` value can overwrite a kit change made here. The Kits tab does not currently compare the roster with the tracker and warn about a mismatch (a possible follow-up); re-applying the change through the Kits tab, or the go-live batch in section 11, fixes it. Closing the gap needs a change to the tracker's Save, which is outside this feature.

The Check In/Out side **never retries a `504` or `408`** from this flow (or from the log flow): the run may have completed, so it reports "may still have gone through, reload and check". A `409` is never retried either.

## 8. Power Automate: `KitSwap - Load`

1. **Create → Instant cloud flow** → `KitSwap - Load` → trigger **When an HTTP request is received** (no inputs).
2. **List rows present in a table**: `Daily_Technical_Issue_Tracker.xlsx`, table `KitRoster`, rename `Roster`, **Pagination on**, threshold `10000`.
3. A second **List rows present in a table**: table `KitSwapLog`, rename `Log`, pagination on.
4. **Response** `200`, header `Content-Type: application/json`, body `{ "roster": @{body('Roster')?['value']}, "log": @{body('Log')?['value']} }` (pick **value** from the dynamic content panel).
5. Save, copy the URL, keep it for section 10. Treat it like the other flow URLs.

## 9. Power Automate: `KitSwap - Log`

1. **Create → Instant cloud flow** → `KitSwap - Log` → trigger **When an HTTP request is received**. Request Body JSON Schema: an object whose properties are the 18 string fields in section 5b (`id`, `ts`, `admin`, `action`, `kit`, `slot`, `oldDevice`, `oldSerial`, `oldTag`, `oldRef`, `newDevice`, `newSerial`, `newTag`, `newRef`, `fromKit`, `fromSlot`, `displacedTo`, `reason`), all required.
2. If offered, **Concurrency control** on with parallelism 1.
3. **Run script**: `Daily_Technical_Issue_Tracker.xlsx`, script `KitSwap Log`, rename `Apply`. Map each `ScriptParameters/<name>` to the trigger field of the **same name**.
4. **Condition**: `startsWith(result, 'conflict')` **or** `startsWith(result, 'invalid')` → Yes: Response `409`, No: Response `200`, body `{ "status": "@{outputs('Apply')?['body']?['result']}" }`.
5. A **Response `500`** on a parallel branch after `Apply` (run after: failed / timed out).
6. Save, copy the URL, keep it for section 10.

The Device Issue for a broken item is **not** filed by this flow; the page files it (section 12).

## 10. Wiring it into `index.html`, and the save sequence

Three constants near the other flow URLs:

```js
const KIT_LOAD_URL      = "PASTE_YOUR_KITSWAP_LOAD_FLOW_URL_HERE";
const KIT_SWAP_LOG_URL  = "PASTE_YOUR_KITSWAP_LOG_FLOW_URL_HERE";
const HW_KIT_UPDATE_URL = "PASTE_YOUR_HWTRACKER_KITUPDATE_FLOW_URL_HERE";
```

Until all three are replaced the Kits tab shows a banner saying which are missing and makes no request. Test against **copies** of both workbooks first.

**What Confirm does, in order:**

1. **Tracker first** (skipped when the action touches no tracker field, for example a MacBook swap): `POST HW_KIT_UPDATE_URL`. A `409` stops here: "Nothing was saved", reload. A `504`/`408` stops here too and is **not retried**.
2. **Then the roster and log**: `POST KIT_SWAP_LOG_URL`, same `id` on every attempt.
3. **For `broken` only**, file the Device Issue (section 12). A failure here does not undo the change and is reported separately.

If step 2 fails after step 1 succeeded, the panel says the Hardware Tracker **was** updated and the button becomes **Retry saving log**; the retry sends the log again with the same `id` and does **not** resend the tracker batch. (Even if it did, the batch is idempotent.)

The tracker and the log are two separate systems, so they cannot be made atomic. The order is chosen so that the failure that can occur is the harmless one: a correct tracker with a log row still to write, which the retry repairs. The reverse (log written, tracker not) cannot happen.

## 11. Go-live reconciliation (one time, not run)

The N:Q roster is the source of truth. Before the Kits tab is used, make the tracker's `kit` column agree with it for the **four required slots**. Run this **once**, through the **`HWTracker KitUpdate`** flow, **by `id`**, never by tag, and never by editing the tracker by hand or through its Save. **Do not run it now.**

| Device (tag) | Set `kit` to | Why |
|---|---|---|
| DC0APE | `Sesame Kit 1` | the roster's Kit 1 mic |
| DC0APJ | blank | it was the tracker's Kit 1 mic; the roster has replaced it |
| DC0AL8 | `Sesame Kit 3` | roster's Kit 3 mic |
| DC0AAH | blank | tracker's old Kit 3 mic |
| DC0APG | `Sesame Kit 4` | roster's Kit 4 transmitter |
| DC0APC | blank | tracker's old Kit 4 transmitter |
| DC0AON | `Sesame Kit 5` | roster's Kit 5 camera |
| DC0ANF | blank | tracker's old Kit 5 camera |
| DC0BTU (Kit 1 transmitter) | `Sesame Kit 1` | grid text `DC0BTW`, resolved by serial |
| **id 261** (Kit 2 transmitter, tag `DC0API`) | `Sesame Kit 2` | grid text `DC0BTV`, resolved by serial `0724A177B0064` |

Procedure:

1. Look up each device's `id` in the tracker (by tag, **except the last row, which is id 261**). Do **not** look up `DC0API` by tag: id 189 has the same tag and must not be touched.
2. Send **one batch** with all ten items as `{ id, expectedKit, newKit, newStatus: "" }`, where `expectedKit` is what the tracker has right now for that device (blank for the ones being set, `Sesame Kit N` for the ones being cleared). If anything differs from what you expected, the whole batch is refused with `conflict:` and nothing is written; fix the surprise, then resend.
3. Safe to resend: a batch that already landed returns `already-applied`.
4. Check the Kits tab afterwards: the four displaced devices (DC0APJ, DC0AAH, DC0APC, DC0ANF) are now ordinary lab spares, and no roster row shows a missing-Device-Ref warning.

The SSDs (K1 DC0AQF, K2 DC0AQG, K3 DC0ALJ, K4 DC0ANL, K5 DC0AM0) already agree with the tracker's kit column. **No MacBook is touched.** The preview exercises this exact batch with `?prereconcile=1` (section 14).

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
                                # ?nomacout=1                        empty checkout log (shows the Check Out hint)
```

`preview/serve.js` serves a copy of `index.html` from memory (the file on disk is untouched), replaces **every** flow URL constant with `https://mock.invalid/<NAME>` and injects `preview/kits-mock.js`, which answers those fake URLs from fake data (fake users, fake serials, made-up ids; the real asset numbers appear only because the roster is expressed in them) and applies actions with the same rules as the two Office Scripts. The server refuses to start if a real Power Automate URL is still in the page, and the mock throws on any other network call.

## 15. Decisions and open questions

Decisions made (easy to change):

- **Violet** stays the accent. Green is only for "you can drop here"; red for refused and Repair.
- **Identity is the tracker `id`** everywhere (page, both scripts, both payloads, the roster's `Device Ref`), because tags are not unique.
- **Tracker first, then roster/log**, each idempotent, with a "Retry saving log" that does not resend the tracker batch (section 10).
- **Kit-to-kit onto an occupied slot defaults to a swap**, with "send to spares" as the alternative.
- **Paired MacBooks live only in the roster.** Their tracker `kit` is never read as a guard or written; only `status` can change (broken / return to service).
- **"Return to service" sets status `instock`** (the tracker has no other "available" value that means "not in use").
- **The third checkbox column's header is deliberately not written in this public repo**; it is called "a third tracker-owner column".

Open questions for the owner:

1. **What is the tracker's exact model string for the SSD?** I assumed `8 TB SSD`. It must match exactly (`KIT_SLOT_TYPES` in `index.html`); anything else is not recognised as an SSD spare.
2. **The roster's "SSD column":** I have made it an `SSD` **row** per kit (30 rows). Did you want literal wide columns instead? That would need a different table shape and a script change.
3. **Return to service sets `instock`.** Is that the right status, or should it restore whatever it had before?
4. **The Check Out MacBook hint is admin-only today**, because only the Kits tab loads the roster. Should Mods see it? That would need a small read-only load of `KitRoster` on the Check Out tab.
5. **Admin-only UI gating** (section 13) is enough, or should the flows get their own authentication, especially the tracker one?
6. The go-live batch (section 11) needs the tracker `id`s looked up. Do you want me to prepare that list from a copy of the tracker?
