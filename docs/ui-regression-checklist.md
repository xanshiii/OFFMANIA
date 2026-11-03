# UI regression checklist

Run this after every phase of the UI rewrite. Open `Custom.html` directly (`file://`)
in the browser you normally use, with DevTools open on the Console tab.
Any red error in the console is a failure, even if the screen looks fine.

Keep one small test `.osz` (4K, ~1 min, at least 2 difficulties) and one loose `.osu` + audio pair handy.

Tip: before starting, export a copy of your localStorage (DevTools > Application > Local Storage)
so persisted settings can be restored if a phase breaks them. Keys in use:
`gameplaySettings`, `skinData`, `bindKey`, `pauseKey`, `totalPlaytimeMs`, `hudLayout`.
IndexedDB database: `BosuBaniaLibrary` (stores `beatmapSets`, `scores`).

## 1. Startup
- [ ] Page loads with no console errors.
- [ ] Song Select is visible; library list populates from IndexedDB.
- [ ] "Time Played" shows the saved total.
- [ ] Empty library (fresh profile / after clearing) shows the empty hint with a working Import button.

## 2. Song Select
- [ ] Search filters the list as you type; several words must all match (title, artist, mapper or difficulty).
      "No matches" state has a working Clear search button; Esc in the search box clears it, a second Esc leaves it.
- [ ] Typing anywhere on Song Select starts a search; Ctrl+F and / focus the search box.
- [ ] Sort by Title / Artist / Recently Added / Difficulty each reorders the list.
- [ ] Group by Artist shows one header per artist with a set count; None removes the headers.
- [ ] Sort and Group choices survive a page reload.
- [ ] A set is always selected (the hardest difficulty by default); its card expands to show its difficulties.
      Carousel curve follows scroll and window resize.
- [ ] Clicking another set selects it. Clicking a difficulty selects it; clicking the selected difficulty again plays it.
- [ ] Selecting a difficulty updates title, artist, mapper, stars, length, BPM, keys, notes/holds, OD/HP,
      background tint and the local leaderboard.
- [ ] Best grade/score shows on difficulties that have been played.
- [ ] Keyboard: Up/Down step through difficulties (continuing into the next/previous set), Left/Right step
      through sets (wrapping), F2 picks a random set, Enter plays. Enter on a focused button activates the button.
      Keys do nothing while a modal or confirm dialog is open.
- [ ] Delete (trash icon on the card head) asks via a confirm dialog; Cancel and Esc keep the set; Delete removes it,
      shows a toast, keeps scores, and moves the selection to the next set.
- [ ] Play button / launching a difficulty starts gameplay (see 6); returning keeps the same selection.

## 3. Import
- [ ] "+ Import beatmaps" opens the Import modal with backdrop; file summary says "No files selected".
- [ ] Choose .osz via click: summary updates. Drag-and-drop onto the drop zone: highlight appears, summary updates.
- [ ] Save to Library imports every selected .osz; modal closes; list shows new sets.
- [ ] "Advanced" switches to manual import; "Import .osz instead" switches back.
- [ ] Manual import with several .osu + one audio file creates one set with all difficulties.
- [ ] Close (x) and clicking the backdrop both close the modal without importing.

## 4. Settings
- [ ] Gear opens Settings; skin fields are filled from the active skin; saved skin list is populated.
- [ ] Change note visible time, scroll mode (hint text updates), offset, zoom; close; reload page: values kept.
- [ ] Change several skin values (shape, font, colors, lane tint checkbox enables its color picker,
      judgement text/colors, stroke widths/toggles, fast/slow, show/hide toggles); close; reload: values kept.
- [ ] Lane width uses `onchange`: edit it and close without blurring the field; value is still saved.
- [ ] Reset Skin restores defaults.
- [ ] Skin library: Save Current as New Skin, Apply, Export (downloads JSON), Import (adds JSON), Delete.
- [ ] Keybinds: click a lane button, press a key, label updates and persists after reload. Same for Pause.
- [ ] Danger Zone buttons ask for confirmation and only clear after confirming. (Test on a throwaway profile.)
- [ ] Close via x, Back button and backdrop click all save and return to Song Select.

## 5. Offset Wizard
- [ ] Settings > Offset Wizard hides Settings and opens the wizard showing the current offset.
- [ ] Start: count-in clicks play, status updates, taps (key or pad click) fill the progress bar and flash the pad.
- [ ] Result shows strip ticks, mean marker, average, spread, suggested offset; Apply is enabled.
- [ ] Apply writes the offset into Settings and returns to Settings.
- [ ] Esc during a run cancels; backdrop click during a run does NOT cancel; backdrop click when idle closes.

## 6. Gameplay
- [ ] Playfield is centered at the configured lane width x zoom; sharp on a high-DPI display.
- [ ] Notes scroll; keys hit lanes; hold notes work; combo/judgement/fast-slow show on the playfield.
- [ ] Screen HUD: score + accuracy top-right, progress bar on top, hit-error bar bottom-center, using skin colors.
- [ ] Show/hide toggles from Settings take effect.
- [ ] Touch (DevTools device mode): tapping each quarter of the playfield hits the matching lane.

## 7. Pause
- [ ] Pause key mid-song opens Pause menu; audio stops.
- [ ] Continue resumes from the same spot (also during lead-in, before the song starts).
- [ ] Pause key again while paused resumes.
- [ ] Restart Map restarts from the beginning.
- [ ] Back to Song Select returns to the library; playtime counter increased.
- [ ] Backdrop click while paused resumes.

## 8. Results
- [ ] Finishing a song shows Results; gameplay canvas and HUD are hidden.
- [ ] Title/artist/meta, grade (with color), score, accuracy, max combo, judgement counts, UR, histogram, mods row all populated.
- [ ] "NEW BEST" appears only when beating the previous best.
- [ ] Retry restarts the map. Song Select (button and Space key) returns to the library.
- [ ] Export downloads a PNG of the results.
- [ ] The new score appears in the Song Select leaderboard and best-grade display.

## 9. Cross-cutting
- [ ] Rapid screen changes (open/close modals quickly, pause/unpause spam) leave no stuck backdrop or invisible overlay blocking clicks.
- [ ] Window resize on Song Select and Results does not break layout.
- [ ] No console errors through the entire run.
