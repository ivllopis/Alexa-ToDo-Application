# Product Requirements Document (PRD)
## Media Backlog & Recommender Application

**Version:** 1.2  
**Last updated:** December 2026  
**Scope:** This PRD describes the **current configuration and behavior** of the application as implemented in the repository. Agreed future changes (e.g. a Refresh button, data-driven tags) are not described here.

---

## 1. Overview

### 1.1 Purpose

This document describes the product requirements for a **media backlog and recommender application** that:

- Syncs backlog items from a **Todoist** account (movies, series, videogames, books) written in natural language.
- Enriches each item with metadata (cover, description, genre, etc.) via external APIs.
- Stores enriched data in **Google Cloud Datastore** by category.
- Presents media in a **web frontend** as carousels, with filtering by tags and a "recommend me something" feature.

### 1.2 Summary

| Aspect | Description |
|--------|-------------|
| **Deployment** | Google App Engine (Node.js 22, standard environment) |
| **Data source** | Todoist (API v1 Sync endpoint), via project folders per category |
| **Storage** | Google Cloud Datastore |
| **Enrichment** | OMDb (movies/series), IGDB + Twitch OAuth (videogames), Open Library (books) |
| **Frontend** | Express + Handlebars, Bootstrap, Slick carousels, session-based auth |

---

## 2. Goals & Non-Goals

### 2.1 Goals

- **Single source of truth:** Todoist is the canonical backlog; the app reflects it.
- **Rich metadata:** Each media item has cover, synopsis/description, and category-specific fields (e.g. pages for books, playtime for videogames).
- **Consistent state:** Sync token is updated only after a successful Datastore transaction so no data or sync progress is lost.
- **Usability:** Browse by category (Series, Movies, Videogames, Books), filter by Todoist tags, and get random recommendations (optionally by tag).
- **Completion tracking:** Consumed items are marked complete and completion date is stored; some types (e.g. videogames) support extra fields like first playthrough time.

### 2.2 Non-Goals (current scope)

- Editing media metadata from the app (e.g. custom cover, playtime) is stored but not yet exposed via UI (future: "triggered by the user").
- Search in the frontend is present in the nav but not implemented.
- Sync is triggered **on application startup only**; no scheduled/cron or user-triggered sync is implemented yet.
- Alexa integration is mentioned in package description but is out of scope for this PRD.

---

## 3. User Personas & Use Cases

### 3.1 Primary user

- Maintains a Todoist account with projects/folders for **Series**, **Movies**, **Videogames** (e.g. PC, PS4), and **Books**.
- Writes task names in natural language (e.g. "Show Name (2020)", "Book Title (Author)").
- Uses Todoist labels/tags to classify items (e.g. "anime", "souls-like", "documentary").
- Wants to see covers and details in one place and get random recommendations from the backlog.

### 3.2 Use cases

1. **View backlog:** Open the app, log in, and see carousels of series, movies, videogames (by platform), and books (backlog vs completed).
2. **Filter by tag:** Use tag buttons above the carousel to show only items with a given Todoist tag.
3. **Get a recommendation:** Click "Recommend me" to get a random item (optionally respecting the active tag filter) and jump the carousel to it.
4. **View details:** Click "Info" to see full metadata (synopsis, year, actors, tags, completion date, etc.) in a modal.
5. **Track completion:** Complete items in Todoist; on next app sync, items are marked completed and completion date is stored.

---

## 4. Data Model

### 4.1 Todoist mapping

Category-to-project mapping is configured per deployment (e.g. via environment variables). The app maps:

- **Series** → one Todoist project id
- **Movies** → one Todoist project id
- **Videogames (PC)** → one Todoist project id
- **Videogames (PS4)** → one Todoist project id
- **Books** → one Todoist project id

**Do not store real project IDs in documentation or version control.** Use `.env` or deployment config; see §8.1 for the required environment variables.

Entity keys in Datastore use the **Todoist item id as a string** so that one-to-one mapping is preserved across syncs. Project IDs are configured via environment variables (see §8.1).

### 4.2 Datastore kinds and properties

#### Sync_token

| Property | Type   | Description                    |
|----------|--------|--------------------------------|
| Token    | string | Todoist sync token for incremental sync |

- Key: `Sync_token` / `Sync_token` (single entity).

#### Serie / Movie (shared shape)

| Property      | Type     | Description |
|---------------|----------|-------------|
| Name          | string   | Title |
| Synopsis      | string   | Plot/description (excluded from indexes) |
| Cover         | string   | URL to poster/cover |
| Cover_selected| string   | Optional user-selected cover URL (preserved on re-sync) |
| Writers       | string   | (excluded from indexes) |
| Actors        | string   | (excluded from indexes) |
| Year          | string   | Release year |
| Completed     | boolean  | Consumed or not |
| Date_completion | string | When completed (from Todoist) |
| Slide_number  | int      | Order in carousel |
| Tags          | string[] | Todoist labels |
| Linked_video  | string   | Optional embed URL (preserved on re-sync) |

#### Videogame

- Same as above where applicable, plus:
- **Platform:** `PC` or `PS4` (determined by Todoist project).
- **Storyline / Summary:** long text (excluded from indexes).
- **Genres:** array of genre names (from IGDB).
- **Expected_time_to_beat_h:** optional (preserved on re-sync).
- **First_playthrough_h:** optional; time spent by the user to complete (preserved on re-sync).

#### Book

| Property        | Type     | Description |
|-----------------|----------|-------------|
| Name            | string   | Title |
| Authors         | string/array | Author(s) |
| Synopsis        | string   | Description (excluded from indexes) |
| Publishing_year | number   | First publish year |
| Rating          | number   | Open Library rating |
| Number_of_pages | number   | Median page count |
| Cover           | string   | URL |
| Author_image    | string   | Optional author image URL |
| Completed, Date_completion, Slide_number, Tags, Cover_selected, Linked_video | As above |

#### Not_found

- Items that could not be matched to any external API (OMDb, IGDB, Open Library) are stored with kind `Not_found` and keyed by Todoist item id. When a later sync finds metadata (e.g. after title fix), the entity is deleted from `Not_found` and stored in the correct kind.

### 4.3 Indexes

- Defined in `index.yaml` for queries that filter by `Completed`, `Platform` (Videogames), `Tags`, `Name`, `Slide_number`, and `Cover` where needed.
- Long text fields (e.g. Storyline, Summary, Synopsis, Writers, Actors) are in `excludefromindexes` to avoid index size limits.

---

## 5. External Integrations

### 5.1 Todoist

- **API:** Todoist API v1 — Sync endpoint (`https://api.todoist.com/api/v1/sync`). Reference: [developer.todoist.com/api/v1](https://developer.todoist.com/api/v1/).
- **Request format:** Sync requests must be sent as **`application/x-www-form-urlencoded`** (not JSON). Implemented in `routes/apiCalls.js` via `URLSearchParams` and `Content-Type: application/x-www-form-urlencoded`.
- **Auth:** Bearer token (`TODOIST_API_KEY`).
- **Behavior:**  
  - First run: `sync_token: '*'` for full sync.  
  - Subsequent runs: stored `Sync_token` for incremental sync.  
- **Resource:** `resource_types: '["items"]'` (JSON-encoded array in the form body).
- **Data used:** `item.id`, `item.project_id`, `item.content`, `item.checked`, `item.completed_at`, `item.labels` (tags), `item.is_deleted`.

### 5.2 OMDb (Movies & Series)

- **Purpose:** Title, year, plot, poster, writers, actors.
- **Input:** Task content; optional `(YYYY)` in name for year.
- **Auth:** `OMDb_API_KEY` query param.

### 5.3 IGDB + Twitch (Videogames)

- **Purpose:** Game name, storyline/summary, cover, genres.
- **Auth:** Twitch OAuth2 client credentials (`IGDB_API_CLIENT_ID`, `IGDB_API_SECRET`); token stored in `global.twitchcredentials` for the sync run.
- **Search strategy:** "exact" → "general" (version_parent = null) → "permissive" to improve match quality.

### 5.4 Open Library (Books)

- **Purpose:** Title, author(s), description, cover, first publish year, ratings, number of pages, author image.
- **Input:** Task content; optional `(Author)` in name.
- **Endpoints:** Search API + work/author details for description.

---

## 6. Sync Flow (update_database)

### 6.1 Trigger

- **Current:** Runs once at application startup (`updateDatabase()` in `app.js`).
- **Planned (per code comment):** "In the future this will be optionally triggered by the user too."

### 6.2 Steps (high level)

0. **Check config:** all five `TODOIST_PROJECT_*` variables must be set (non-empty). If any is missing, the sync logs `stage: config` with the missing names and aborts before anything is fetched, so the sync token is untouched and no items are skipped.
1. **Read sync token:** Query Datastore for `Sync_token` entity. If none, use `'*'`; otherwise use stored token.
2. **Get Twitch token:** For IGDB calls during the run.
3. **Call Todoist Sync API** with the chosen sync token. If an incremental sync returns HTTP 400 (e.g. invalid token), retry once with a full sync (`'*'`).
4. **Create the transaction object** (`datastore.transaction()`); it is **not started yet**.
5. **For each item in `data.items`** (all external API calls and Datastore reads happen here, **outside** the transaction; results are collected in `batchStoreEntities` / `batchDeleteEntities`):
   - **If `is_deleted`:** Resolve kind by trying Videogame → Serie → Movie → Book → Not_found by id; add entity key to `batchDeleteEntities`.
   - **Else, by `project_id`:**
     - **Series/Movies:** Key = Serie or Movie with `item.id`. If `item.checked`, update the entity (under its kind, or under `Not_found`) to `Completed = true`, `Date_completion = item.completed_at` and add to `batchStoreEntities`. If it exists under neither (e.g. created and completed between two syncs), it is enriched like a new item and stored as completed (logged as `completed_unknown_item`). Otherwise fetch OMDb data, merge tags and preserved fields (Tags, Cover_selected, Date_completion, Expected_time_to_beat_h, First_playthrough_h, Linked_video), handle Not_found and re-store.
     - **Videogames (PC/PS4):** Same pattern; key = Videogame with `item.id`; fetch from IGDB + cover + genres; preserve same fields on update.
     - **Books:** Key = Book with `item.id`; fetch from Open Library; preserve same fields on update.
     - **Moved between projects:** whenever an item is stored (or marked completed) under a kind, any copy under another media kind (Serie, Movie, Videogame, Book) is added to `batchDeleteEntities` (logged as `moved_item`), so the item lives under one kind only. If the item is found under its new kind and has no entity there yet, the user-set fields of the old copy carry over (if the new kind's API doesn't find it, it is stored under `Not_found` without them): Tags and Linked_video always, Cover_selected only between Serie and Movie, Date_completion unless Todoist provides a completion date; the game-only hour fields never cross kinds. PC ↔ PS4 moves stay under `Videogame` (only `Platform` changes).
6. **Run and apply transaction:** `transaction.run()`, then `transaction.delete(batchDeleteEntities)`, `transaction.save(batchStoreEntities)`, save new sync token entity, then `transaction.commit()`.
7. **Post-commit:** Call `updateSlideNumbersDatabase()` to recalculate `Slide_number` for all kinds (and platforms for Videogames) so carousel order is consistent.
8. **On errors:**
   - **During steps 6–7:** `transaction.rollback()` is called and the error is logged (`stage: transaction_commit`) but not rethrown. Note that a failure in step 7 happens after the commit, so the data and token are already saved.
   - **During steps 1–5** (Todoist, enrichment APIs, reads): nothing has been written; the error is logged (`stage: update_database`) and **rethrown** to the caller. `app.js` catches it and logs that the startup sync failed, so the instance keeps running and serves the data already in Datastore.
   - Error logs (`update_database_error`) include the stack trace.
   - In both cases the sync token is only ever written by a successful commit, so the next run retries the same delta.

### 6.3 Consistency guarantees

- Sync token is updated **only inside the same transaction** that saves all new/updated/deleted entities. If commit fails, token is not updated and Todoist will return the same changes again on the next sync.
- A missing `TODOIST_PROJECT_*` variable aborts the sync before the token is read or fetched, so items of that category are never skipped past.

---

## 7. Frontend & Application Behavior

### 7.1 Stack

- **Server:** Express (Node.js).
- **Templating:** Handlebars (`.hbs`), with partials for carousel, footer, and category-specific scripts.
- **UI:** Bootstrap 4, Slick carousel.
- **Auth:** Session-based; `express-session` (in-memory; 15 min cookie), `bcrypt` compare for password. Login uses `APPLICATION_LOGIN_USER` and `APPLICATION_LOGIN_SECRET` (stored value must be bcrypt hash).

### 7.2 Routes (summary)

- **Auth:** `/auth`, `/auth/login`, `/auth/logout` (GET/POST as needed).
- **Category pages (auth required):**  
  `/series`, `/series/completed`, `/movies`, `/movies/completed`, `/books`, `/books/completed`, `/videogames`, `/videogames/ps4`, `/videogames/pc`, `/videogames/ps4_completed`, `/videogames/pc_completed`.
- **Data APIs (used by frontend, all require login):** handlers are in `routes/respond.js`. Not logged in → `401` JSON `{ error }` (the HTML pages redirect to `/auth/login` instead). Errors return JSON `{ error }` with status `400` (invalid id), `404` (item not found, or nothing to recommend) or `500` (server error; details only in the server log as a `route_error` line).
  - **Covers / list for carousel:** e.g. `GET /series/infoSeries`, `GET /series/completed/infoSeries`, same pattern for movies, books, and videogames (with platform).
  - **Single item by slide index:** e.g. `GET /series/:id`, `GET /videogames/pc/:id`.
  - **Random recommendation:** e.g. `GET /series/any`, `GET /series/any/:filtertag`, same for completed and for other categories/platforms. The item is picked uniformly at random; `GET /videogames/any` and `/videogames/any_completed` pick uniformly across all PC and PS4 games (each platform weighted by its number of games).

### 7.3 Carousel and tags

- Each category view loads cover list from the corresponding `info*` endpoint and renders slides with `data-slide-number` and tag names as CSS classes.
- Tag buttons (e.g. "Animes", "Souls-like") filter slides client-side by showing/hiding elements with matching class; "Clear filters" resets.
- "Recommend me" uses current filter: if a tag is selected, calls `.../any/:filtertag`; otherwise `.../any`. Response includes `index` and `data`; carousel jumps to `index` and modal shows `data`. If the request fails (nothing to recommend, server error, expired session), the modal shows a short message instead: the server's `{ error }` text for a 404, or a log-in prompt for a 401 (`loadIntoModal` in `views/partials/footer.hbs`).
- "Info" uses the current center slide's `data-slide-number` to fetch full entity and display it in the modal (cover, synopsis, year, tags, completion date, videogame-specific fields, linked video, etc.).

### 7.4 Navigation and defaults

- `/` redirects to `/series`.
- Nav shows Series, Movies, Videogames, Books and Log out when logged in; otherwise Log in. Search is present but not wired.

---

## 8. Configuration & Environment

### 8.1 Environment variables

| Variable | Purpose |
|----------|---------|
| `TODOIST_API_KEY` | Todoist Sync API |
| `TODOIST_PROJECT_SERIES` | Todoist project ID for Series (required for sync) |
| `TODOIST_PROJECT_MOVIES` | Todoist project ID for Movies (required for sync) |
| `TODOIST_PROJECT_VIDEOGAMES_PC` | Todoist project ID for Videogames PC (required for sync) |
| `TODOIST_PROJECT_VIDEOGAMES_PS4` | Todoist project ID for Videogames PS4 (required for sync) |
| `TODOIST_PROJECT_BOOKS` | Todoist project ID for Books (required for sync) |

If any `TODOIST_PROJECT_*` variable is missing or empty, the startup sync is aborted and logged (`stage: config`); the app keeps serving existing data.

| `OMDb_API_KEY` | OMDb |
| `IGDB_API_CLIENT_ID` | IGDB / Twitch |
| `IGDB_API_SECRET` | Twitch OAuth for IGDB |
| `SESSION_SECRET` | Express session signing |
| `APPLICATION_LOGIN_USER` | Login username |
| `APPLICATION_LOGIN_SECRET` | Bcrypt hash of login password |
| `PORT` | Server port (default 5000) |

Sample provided in `.env_sample` (key placeholders only; no real secrets).

### 8.2 Deployment

- **App Engine:** `app.yaml` specifies `runtime: nodejs22`, `env: standard`. No cron or task queue is configured; sync runs only on process start.

### 8.3 Migration (Todoist entity ID and project config)

If you are moving from integer entity keys to string keys (Todoist item id as string) and env-based project IDs:

1. Set the five Todoist project ID environment variables (see §8.1) in your target environment (e.g. in `.env` or deployment config).
2. Run the one-time migration script from the project root:  
   `node scripts/migrate-datastore-ids-to-string.js`  
   > **Note (Dec 2026):** this script is **not in the repository** (no `scripts/` folder exists, now or in git history). If the migration has already been done, this section is historical; if you still need to run it, the script must be recovered or rewritten first.  
   Optionally run with `--dry-run` first to log planned changes without writing. The script matches existing (integer-keyed) entities to current Todoist items: first by **API-derived Name** (the Name returned by getShowData / getVideogameData / getBookData for each Todoist item, i.e. the same as stored in Datastore), then by raw Todoist `item.content`. It prompts for confirmation per match, creates new string-keyed entities, and sets `IsClone=true` on the originals. Unmatched Todoist items are added as new entries.
3. Verify in Datastore: new string-keyed entities exist and originals have `IsClone=true` where a match was applied.
4. Deploy the app with the same env vars set. Sync will use string ids and env-based project IDs.

Do not store real project IDs or secrets in documentation or version control.

---

## 9. Out of Scope / Future Work (from codebase)

- **User-triggered or scheduled sync** (comment in routes and update_database).
- **Refactor:** Map `item.project_id` to kind + fetch method instead of hardcoded ids (TODO in update_database).
- **Two-way tags:** "Update the tags in Todoist" when keeping existing Tags if stored entity has more than incoming (TODO).
- **Semaphore / user notification** when database has been updated (TODO).
- **Search** in the navbar (UI only).
- **Editing** Cover_selected, First_playthrough_h, Expected_time_to_beat_h, Linked_video from the app (data model supports it; no UI yet).

---

## 10. Open Questions for Product / Dev (current)

- **CORS:** `app.js` currently hardcodes `Access-Control-Allow-Origin: http://localhost:5000` for every environment. It has no practical effect today, because the browser calls the app on its own origin (same-origin requests don't use CORS). Open question: remove the middleware, or make the origin configurable per environment (e.g. an env var). Do not hardcode production URLs in docs or code.
- **Frontend base URL:** the carousel scripts (`views/partials/footer_carousel_*.hbs`) hardcode the production URL as `home_url`, so a local or staging instance loads its data from production. Agreed fix: use relative URLs.

---

## 11. Document history

| Version | Date       | Changes |
|---------|------------|---------|
| 1.0     | Feb 2025   | Initial PRD from repository review. |
| 1.1     | Feb 2026   | Todoist: document API v1 Sync endpoint, correct URL, and form-urlencoded request format (fix for 400 Bad Request). |
| 1.2     | Dec 2026   | §6.2 sync steps corrected to match code (transaction runs after all external calls; error paths). §8.3 note: migration script not in repo. §10: CORS and frontend base URL are hardcoded (previously described as per-environment). Removed links to draft PRDs and design docs, which are no longer kept in the repository. |
| 1.3     | Dec 2026   | §7.2–7.3: recommend endpoints now require login; uniform random pick with explicit 404 when empty; data APIs return 400/401/404/500 JSON errors (401 instead of a login redirect) and the modal shows a message on failure; (each platform weighted by its number of games). |
| 1.4     | Dec 2026   | §6.2–6.3: sync aborts (token untouched) when a `TODOIST_PROJECT_*` variable is missing; a completed item unknown to Datastore is enriched and stored as completed instead of being dropped; sync error logs include the stack. §8.1 note on missing project variables. |
| 1.5     | Dec 2026   | §6.2: an item moved between Todoist projects of different kinds no longer leaves a copy under its old kind; user-set fields carry over to the new kind when the item is found there. A failed Datastore read while marking an item completed now aborts the sync (token untouched) instead of skipping the completion. |
