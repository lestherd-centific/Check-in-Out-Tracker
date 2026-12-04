# Kits tab (admin only) — data model, contracts and flow setup

> **Status: proposal, built for review.** Nothing here is live. `KIT_LOAD_URL` and `KIT_SWAP_LOG_URL` in `index.html` are placeholders, the Kits tab calls nothing until real URLs are pasted in, and none of the tables or flows below exist yet. Everything in this document is for the workbook owner to approve before it is built.

The Kits tab lets an **Admin** manage the five Sesame kits (five slots each) by drag and drop: swap in a spare, move an item between kits, or send an item to Repair / Broken. Every change needs a reason and is written down.

## Contents

1. [How it fits together](#1-how-it-fits-together)
2. [Workbook: tables on the Kit History Log sheet](#2-workbook-tables-on-the-kit-history-log-sheet)
3. [What each action does](#3-what-each-action-does)
4. [JSON contracts](#4-json-contracts)
5. [Office Script](#5-office-script)
6. [Power Automate: KitSwap - Load](#6-power-automate-kitswap---load)
7. [Power Automate: KitSwap - Log](#7-power-automate-kitswap---log)
8. [Wiring it into index.html](#8-wiring-it-into-indexhtml)
9. [Access control: UI gating only](#9-access-control-ui-gating-only)
10. [Hardware Tracker sync — hook only, not built](#10-hardware-tracker-sync--hook-only-not-built)
11. [Trying it locally with everything mocked](#11-trying-it-locally-with-everything-mocked)
12. [Decisions and open questions](#12-decisions-and-open-questions)

---

## 1. How it fits together

```
Kits tab (admin)                       Power Automate                    Daily_Technical_Issue_Tracker.xlsx
────────────────                       ──────────────                    sheet 'Kit History Log'
 on open / Reload  ── POST ──────────► KitSwap - Load  ── List rows ───► KitRoster   (current state, 25 rows)
                   ◄── {roster, log} ──                                  KitSwapLog  (append-only history)

 each confirmed    ── POST ──────────► KitSwap - Log   ── Run script ──► appends 1 row to KitSwapLog
 action (once)     ◄── 200 / 409 ────                       "KitSwap Log"  AND updates the KitRoster slot(s)
```

- **The roster is the current state; the log is the history.** The page never edits a roster row itself. It sends one action and the script applies it to both tables in a single run.
- **Spares are not stored anywhere.** They are computed in the page from devices the app already loads from the main Hardware Tracker: project **Sesame**, location **LV Lab / Las Vegas Lab** (trimmed, case-insensitive, same `bucket`/`location` fields the Check Out tab filters on), of a type a kit takes (MacBook, Ambi-Mic, camera, Radio Wave Transmitter), minus anything that is checked out, held by an open Device Issue, already in a kit, or in the Repair / Broken box.
- **The Repair / Broken box is derived from the log.** An item is in the box if its latest `broken` entry has no later `restore` entry. That avoids a third table. The Load flow therefore returns the whole log (it is small: a handful of rows per swap).

## 2. Workbook: tables on the Kit History Log sheet

Rework the existing **Kit History Log** sheet of `Daily_Technical_Issue_Tracker.xlsx` into two Excel tables.

Owner rules this layout follows:

- The old manual history rows can be **deleted**.
- Columns can be **added or removed freely**. The script and the site match columns **by header, never by position**, so order does not matter either.
- The **three owner-verification checkbox columns** are kept and moved to the **far right** of the table.
- `KitSwapLog` is **append-only**: scripts only add rows; nobody edits or deletes them.

### 2a. `KitRoster` — one row per slot, 25 rows

| Column | Required | Notes |
|---|---|---|
| `Kit` | yes | `Kit 1` … `Kit 5` |
| `Slot` | yes | exactly one of `MacBook 1`, `MacBook 2`, `Ambi-Mic`, `Camera`, `Radio Wave Transmitter` |
| `Device` | yes | what the item is (for example `MacBook (B)`); free text, shown on the card |
| `Serial Number` | yes | may be blank |
| `Asset #` | yes | trim before storing; this is how the site matches a roster item to a Hardware Tracker device until `Device Ref` is filled in |
| `Device Ref` | yes | the Hardware Tracker's internal device id (the same value as `Device Ref` on the Device Issues table). May be blank to start with. Needed later for the tracker sync |
| `Status` | yes | `Active` or `Empty`. The script writes `Empty` when a slot has nothing in it |
| `Updated` | yes | written by the script (Pacific, zone labelled) |
| `Updated By` | yes | written by the script |
| `Last Swap Id` | yes | written by the script; the `Swap ID` of the log row that last changed this slot |

Seed rows (asset numbers are as provided by the owner; serials are left blank for the owner to fill in; add `Device Ref` when it is known). Trim the asset numbers; the real data has trailing spaces.

```csv
Kit,Slot,Device,Serial Number,Asset #,Device Ref,Status
Kit 1,MacBook 1,MacBook (B),,DC0ALU,,Active
Kit 1,MacBook 2,MacBook (I),,DC0ALQ,,Active
Kit 1,Ambi-Mic,Ambi-Mic,,DC0APE,,Active
Kit 1,Camera,Camera,,DC0ANQ,,Active
Kit 1,Radio Wave Transmitter,Radio Wave Transmitter,,DC0BTW,,Active
Kit 2,MacBook 1,MacBook (A),,DC0AK9,,Active
Kit 2,MacBook 2,MacBook (J),,DC0AN1,,Active
Kit 2,Ambi-Mic,Ambi-Mic,,DC0APL,,Active
Kit 2,Camera,Camera,,DC0AKV,,Active
Kit 2,Radio Wave Transmitter,Radio Wave Transmitter,,DC0BTV,,Active
Kit 3,MacBook 1,MacBook (H),,DC0AND,,Active
Kit 3,MacBook 2,MacBook (F),,DC0AAA,,Active
Kit 3,Ambi-Mic,Ambi-Mic,,DC0AL8,,Active
Kit 3,Camera,Camera,,DC0AMA,,Active
Kit 3,Radio Wave Transmitter,Radio Wave Transmitter,,DC0AOM,,Active
Kit 4,MacBook 1,MacBook (G),,DC0ALV,,Active
Kit 4,MacBook 2,MacBook (E),,DC0AK8,,Active
Kit 4,Ambi-Mic,Ambi-Mic,,DC0AM8,,Active
Kit 4,Camera,Camera,,DC0AOE,,Active
Kit 4,Radio Wave Transmitter,Radio Wave Transmitter,,DC0APG,,Active
Kit 5,MacBook 1,MacBook (C),,DC0AMP,,Active
Kit 5,MacBook 2,MacBook (D),,DC0AN3,,Active
Kit 5,Ambi-Mic,Ambi-Mic,,DC0AK0,,Active
Kit 5,Camera,Camera,,DC0AON,,Active
Kit 5,Radio Wave Transmitter,Radio Wave Transmitter,,DC0APN,,Active
```

### 2b. `KitSwapLog` — append-only, one row per confirmed action

| Column | Required | Notes |
|---|---|---|
| `Swap ID` | yes | client-generated (`ksw-…`); the duplicate key |
| `Date/Time` | yes | Pacific with the zone, like the Device Issues table |
| `Admin` | yes | signed-in admin's name |
| `Action` | yes | `replace`, `fill`, `move`, `broken`, `restore` |
| `Kit`, `Slot` | yes | the target slot (blank for a spare marked broken, and for a restore) |
| `Old Device`, `Old Serial Number`, `Old Asset #`, `Old Device Ref` | yes | what was there (or the item marked broken) |
| `New Device`, `New Serial Number`, `New Asset #`, `New Device Ref` | yes | what goes in (or the item restored) |
| `From Kit`, `From Slot` | yes | for `move`: where the moved item came from |
| `Displaced To` | yes | `spares`, `swap` or blank (see section 3) |
| `Reason` | yes | required, free text |
| `Tracker Sync` | no | **left blank on purpose**: reserved for the future tracker sync (section 10) |
| three owner-verification checkbox columns | no | **keep, far right.** They are the ones that were in columns I, J and K of the old sheet (headers `HW Check In/Out`, `Current Kits` and a third tracker-owner column). The script and the site never read or write them by name, so a new row arrives with them unchecked and the owner ticks them as they confirm each change elsewhere |

I have assumed the checkboxes belong on the **log** (tick per change). If the owner meant them for the roster, add the same three columns there too: nothing in the scripts would change, because anything unknown is left blank.

Practical notes:

- **Where the tables sit.** Put `KitRoster` at the left (A:J) and `KitSwapLog` starting around column N, with a few empty columns between. Both grow downward, so side by side they never collide, but a table that gains a column will push into whatever is to its right: keep that space empty. Two different sheets is the safer choice if you would rather not think about it.
- **Format `Asset #`, `Serial Number` and `Device Ref` as Text** so Excel does not turn something like `00123` into the number 123.
- **Pagination must be on** in every "List rows present in a table" action (see `SETUP.md`, section 5), or the flow silently returns only 256 rows.
- Excel returns each column under its **header verbatim** (`Asset #`, `Date/Time`). The page maps them in one labelled block in `index.html` (`KIT_ROSTER_FIELDS`, `KIT_LOG_FIELDS`). Renaming one of the **required** headers empties that field in the page with no error; change both together.

## 3. What each action does

All five need a reason. All five show old vs new in the right-hand panel before anything is saved.

| Action | Gesture | Roster result | The item that comes out |
|---|---|---|---|
| `replace` | spare onto an occupied slot | slot gets the spare | goes **back to spares** |
| `fill` | spare onto an empty slot | slot gets the spare | none |
| `move` | an item in one kit onto a slot in **another** kit | target slot gets the item | see below |
| `broken` | a kit item, or a spare, onto Repair / Broken | the kit slot becomes **empty** (a spare has no slot) | stays in the box until restored |
| `restore` | "Return to service" on an item in the box | no change | becomes a spare again |

Rules:

- **Same type only**: Ambi-Mic for Ambi-Mic, camera for camera, radio for radio, and **either MacBook slot takes any MacBook**. Valid slots get a dashed green outline while dragging; others dim, and turn red with the reason when hovered. A drop on an invalid slot is refused with a message.
- **Moving within the same kit is refused** (it changes nothing; use a spare).
- **Kit to kit, target occupied.** The page asks, defaulting to **Swap**: the displaced item takes the slot the moved item vacated, so both kits stay complete. The alternative is **Send it back to spares**, which leaves the vacated slot empty. Because both slots hold the same type, a swap is always type-valid. `Displaced To` records the choice (`swap` or `spares`); a move into an empty slot leaves it blank and empties the origin slot.
- **Touch fallback**: tap an item to select it (highlighted valid targets appear), tap a target to stage the change, tap the item again to cancel.

## 4. JSON contracts

Every field is always present, a plain string, `""` when it does not apply. That mirrors the existing flows and keeps the Office Script parameters aligned.

### 4a. `KIT_LOAD_URL` — `KitSwap - Load`

Request: `POST`, no body (same as the other Load flows).

Response `200`:

```json
{
  "roster": [
    { "Kit": "Kit 1", "Slot": "MacBook 1", "Device": "MacBook (B)", "Serial Number": "",
      "Asset #": "DC0ALU", "Device Ref": "", "Status": "Active",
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

Rows are the connector's rows, oldest first, extra keys (`@odata.etag`, `ItemInternalId`, the checkbox columns) are ignored. Use **value**, not **body**, from each List rows action.

### 4b. `KIT_SWAP_LOG_URL` — `KitSwap - Log`

Request: `POST`, `Content-Type: application/json`, **once per confirmed action**:

```json
{
  "id": "ksw-mx9i6nqqwkijuf",
  "ts": "12/4/2026, 1:36:06 PM PST",
  "admin": "Example Admin",
  "action": "replace",
  "kit": "Kit 2",
  "slot": "Ambi-Mic",
  "oldDevice": "Ambi-Mic",
  "oldSerial": "",
  "oldTag": "DC0APL",
  "oldRef": "",
  "newDevice": "Ambi-Mic",
  "newSerial": "SN-EXAMPLE-0001",
  "newTag": "EXAMPLE-0001",
  "newRef": "device-id-example",
  "fromKit": "",
  "fromSlot": "",
  "displacedTo": "spares",
  "reason": "Mic crackles on channel 2"
}
```

| Field | Meaning |
|---|---|
| `id` | minted when the action is **staged**, not when sent, so every resend of the same action carries the same id |
| `kit`, `slot` | the **target** slot. `""` for a spare marked `broken` and for `restore` |
| `old*` | `replace`/`fill`/`move`: what was in the target slot (`""` when empty). `broken`: the item being marked broken |
| `new*` | `replace`/`fill`/`move`: the item going in. `restore`: the item returning to service. `broken`: `""` |
| `fromKit`, `fromSlot` | `move` only |
| `displacedTo` | `replace` → `spares`; `move` onto an occupied slot → `swap` or `spares`; otherwise `""` |

Response (no body is read by the page):

| Status | Meaning | Page behaviour |
|---|---|---|
| `200` | applied, **or** a duplicate `id` that was safely ignored | success, applies the change locally |
| `409` | `conflict:` the slot is no longer what the admin saw, or `invalid:` (for example no reason) | not retried; "Not saved … reload and try again" |
| `504` / `408` | gateway gave up waiting; the run may still finish | **never retried**; "this may still have been saved, reload to check" and the Confirm button is replaced by Reload |
| `429` / `5xx` | busy or broken | retried by the existing `postJsonWithRetry` (up to twice); safe because of the `id` |
| anything else | deliberate rejection | not retried |

## 5. Office Script

`KitSwap-Log.OfficeScript.ts` in this folder is the **reference copy**. Create it in Excel (Automate → New script → paste → name it **`KitSwap Log`** → Save) against `Daily_Technical_Issue_Tracker.xlsx`. As with the other scripts, change it in Excel first and update the copy second.

One run does everything for one action, and writes nothing until every check has passed:

1. **Dedupe** — if `id` is already in `KitSwapLog`, return `duplicate`.
2. **Check** — every slot the action will change must still hold what the page expected (compared by asset tag, falling back to serial; trimmed, case-insensitive). Otherwise return `conflict: …`.
3. **Write** — update the affected `KitRoster` rows (`Device`, `Serial Number`, `Asset #`, `Device Ref`, `Status`, `Updated`, `Updated By`, `Last Swap Id`), then append one `KitSwapLog` row by header.

It returns `applied`, `duplicate`, `conflict: …` or `invalid: …`. A missing or renamed required column **throws**, naming the column, so a bad header fails on the first write instead of quietly blanking a field.

Limits worth knowing: Office Scripts are not transactional, and two admins confirming at the same instant could both pass step 2. The conflict check catches the realistic case (someone changed a kit between your load and your confirm); it is not a lock.

## 6. Power Automate: `KitSwap - Load`

1. **Create → Instant cloud flow** → name `KitSwap - Load` → trigger **When an HTTP request is received** (no inputs needed). Set **Who can trigger** to anyone with the link, same as the other flows.
2. Add **Excel Online (Business) → List rows present in a table**: File `Daily_Technical_Issue_Tracker.xlsx`, Table **`KitRoster`**. Rename the action `Roster`. **Settings → Pagination → On**, threshold `10000`.
3. Add a second **List rows present in a table**: Table **`KitSwapLog`**. Rename `Log`. **Pagination → On**, threshold `10000`.
4. Add **Response**: Status `200`, Headers `Content-Type: application/json`, Body:

   ```json
   {
     "roster": @{body('Roster')?['value']},
     "log": @{body('Log')?['value']}
   }
   ```

   (Pick **value** from the dynamic content panel rather than typing it, as in `SETUP.md` 2b.)
5. Save, copy the HTTP POST URL from the trigger, and keep it for section 8. Treat it like the other flow URLs: do not paste it into issues, chat or screenshots.

## 7. Power Automate: `KitSwap - Log`

1. **Create → Instant cloud flow** → name `KitSwap - Log` → trigger **When an HTTP request is received**. Request Body JSON Schema:

   ```json
   {
     "type": "object",
     "properties": {
       "id": { "type": "string" }, "ts": { "type": "string" }, "admin": { "type": "string" },
       "action": { "type": "string" }, "kit": { "type": "string" }, "slot": { "type": "string" },
       "oldDevice": { "type": "string" }, "oldSerial": { "type": "string" },
       "oldTag": { "type": "string" }, "oldRef": { "type": "string" },
       "newDevice": { "type": "string" }, "newSerial": { "type": "string" },
       "newTag": { "type": "string" }, "newRef": { "type": "string" },
       "fromKit": { "type": "string" }, "fromSlot": { "type": "string" },
       "displacedTo": { "type": "string" }, "reason": { "type": "string" }
     },
     "required": ["id","ts","admin","action","kit","slot","oldDevice","oldSerial","oldTag","oldRef",
                  "newDevice","newSerial","newTag","newRef","fromKit","fromSlot","displacedTo","reason"]
   }
   ```

2. If the trigger's **Settings** offer **Concurrency control**, turn it on with **Degree of parallelism = 1** so two swaps are applied one after the other. (Not every trigger type offers it; the script's duplicate and conflict checks are the real protection.)
3. Add **Excel Online (Business) → Run script**: File `Daily_Technical_Issue_Tracker.xlsx`, Script **`KitSwap Log`**. Rename `Apply`. Map each `ScriptParameters/<name>` to the trigger field of the **same name**, by name, not by position: `id`, `ts`, `admin`, `action`, `kit`, `slot`, `oldDevice`, `oldSerial`, `oldTag`, `oldRef`, `newDevice`, `newSerial`, `newTag`, `newRef`, `fromKit`, `fromSlot`, `displacedTo`, `reason`.
4. Add **Condition**: `startsWith(outputs('Apply')?['body']?['result'], 'conflict')` **or** `startsWith(outputs('Apply')?['body']?['result'], 'invalid')`.
   - **Yes** → **Response** `409`, body `{ "status": "@{outputs('Apply')?['body']?['result']}" }`.
   - **No** → **Response** `200`, body `{ "status": "@{outputs('Apply')?['body']?['result']}" }`.
5. Add a **Response** `500` on a parallel branch after `Apply` with **Configure run after → has failed / has timed out**, so a broken script returns an error to the page rather than hanging until the gateway gives up.
6. **Optional, recommended later:** in the same flow, after `Apply` succeeds with `applied` and `action` is `broken`, run the existing `DeviceIssues-LogIssue` script so a broken item also gets a Device Issue (the page already withholds it from spares; this would also withhold it from Check Out). Left out here because `SETUP.md` keeps the issue workbook and its flows deliberately separate; if you add it, put it on a branch that **continues on failure** so an issue-log problem can never fail a kit swap.
7. Save, copy the URL, keep it for section 8.

## 8. Wiring it into `index.html`

Two constants near the other flow URLs:

```js
const KIT_LOAD_URL = "PASTE_YOUR_KITSWAP_LOAD_FLOW_URL_HERE";
const KIT_SWAP_LOG_URL = "PASTE_YOUR_KITSWAP_LOG_FLOW_URL_HERE";
```

Until both are replaced, the Kits tab shows a banner saying which one is missing and never makes a request. Check the tables and flows with the preview in section 11 first, then paste the URLs on a branch and test against a **copy** of the workbook before pointing at the real one.

## 9. Access control: UI gating only

The tab and panel are shown only when the signed-in person's **Credentials `role`** is `Admin` (trimmed, case-insensitive; `Mod` and anything else sees nothing). It is re-checked after every Load, using the freshly loaded Credentials list rather than the copy saved in the browser at sign-in, and the panel's contents are dropped from memory when the role is not Admin.

**This is UI gating only, not security.** The flows are open URLs, like every other flow here: anyone who has `KIT_LOAD_URL` or `KIT_SWAP_LOG_URL` (both are readable in the page source once filled in) can call them directly. If that matters, the flows need their own authentication, for example an Entra-protected trigger, which is a larger change than this tab.

It is also unrelated to `sessionRole` (Moderating / Uploading), which is what someone is doing this shift.

## 10. Hardware Tracker sync — hook only, not built

The plan is for the Hardware Tracker's `kit` field (and `status: broken`) to follow what is decided here. Today the tracker is read-only to this site and **nothing writes to it**.

What is already in place so that this can be added without redesign:

- `KitRoster.Device Ref` and the `old*Ref` / `new*Ref` log columns hold the tracker's device id.
- `KitSwapLog.Tracker Sync` is a blank column reserved for "synced at / result".
- `index.html` has one function, `ktAfterSwapSaved(entry)`, called once after a confirmed save with the exact payload the Log flow received. It is empty. A future `KitSwap - Sync` flow would be called from there, or (better) be triggered by new rows in `KitSwapLog` so it can retry independently.
- What a sync would do per action: `replace`/`fill` set the new device's `kit` to the kit name and clear the displaced device's; `move` sets both kits' fields; `broken` clears the kit and sets `status` to `broken`; `restore` clears `broken`.

Heads-up before building it: the Check Out and Check In tabs build their one-tap "select the whole kit" chips from the tracker's `kit` field, so syncing it will change those chips.

## 11. Trying it locally with everything mocked

```bash
node preview/serve.js          # http://localhost:8099/            signed in as a fake Admin
                               # http://localhost:8099/?user=mod   signed in as a fake Mod: no Kits tab
                               # ?kitlog=504 | 409 | 500           make the swap-log call fail
```

`preview/serve.js` serves a copy of `index.html` from memory (the file on disk is not touched), replaces **every** flow URL constant with `https://mock.invalid/<NAME>` and injects `preview/kits-mock.js`, which answers those fake URLs from fake data (fake users, fake devices, the five-kit roster) and applies swaps with the same rules as the Office Script. The server refuses to start if a real Power Automate URL is still present in the page, and the mock throws on any other network call. Neither file is part of the deployed site's behaviour; they are just static files in the repo.

## 12. Decisions and open questions

Decisions made (easy to change):

- **Layout.** Violet stays the app's accent. Green is used only for "you can drop here", as in the design reference; red for refused and Repair.
- **One POST per action**, so Repair / Broken does *not* also file a Device Issue (section 7, step 6 describes how to add that safely). Broken items are kept out of spares by the page, from the log.
- **"Return to service"** was added (a button on items in the box), because otherwise an item marked broken could never come back.
- **Kit-to-kit onto an occupied slot defaults to a swap**, with "send to spares" as the alternative (section 3).
- **Roster codes are treated as asset numbers** and matched to tracker devices by tag; serials are left blank.

Open questions for the owner:

1. The grid gives one code per item; the old sheet's columns were `Serial Number | Asset #`. I assumed the codes are **asset numbers** (you mentioned trailing spaces on asset tags). Is that right, and where should the serials come from?
2. Where do the three checkbox columns belong: on the log (assumed), the roster, or both?
3. What are the exact **model names** in the Hardware Tracker for the four device types? The page recognises a device's type from its model (`MacBook`, `Ambi-Mic`, `Insta 360`/`Camera`, `Radio Wave Transmitter`); anything else is not offered as a spare. The list is `KIT_SLOT_TYPES` in `index.html`.
4. What **location** does the tracker give to a kit item that is in a kit (and to one that was displaced back to spares)? The spares list is filtered to LV Lab / Las Vegas Lab, so a displaced item only reappears in spares if the tracker has it there.
5. Should Repair / Broken also file a Device Issue (step 6 in section 7)? That keeps a broken item out of Check Out too, but couples the kit log to the issue workbook.
6. Is **Admin-only UI gating** enough for now (section 9)?
7. Should an item be removable from a kit **without** being broken (for example back to the spares shelf)? Not built; today a slot empties only through Repair / Broken, or by moving its item to another kit.
