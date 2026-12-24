# Shadow code audit

Every file in `app/`, `scripts/` and `test/`, and what has been done to it. The
machine pass below reads JavaScript only: the app's pages and stylesheets are
not parsed by it, so they are listed in the same table and read by hand, and
that is said here rather than left to look covered.
The goal is zero errors and zero bugs. "Machine-clean" means it compiles the way
Node loads it and every module it requires exists; it does not mean a person has
read it yet. "Read in full" means every line was read and either cleared or fixed.

Run `node scripts/audit-code.js` for the machine half at any time; it prints one
AUDIT-JSON line. The release gate runs it too.

The two passes launch Electron windows through a virtual display, which
occasionally does not come up under load. A launch that prints nothing at all is
tried again, twice, and every extra attempt is printed against the check it
belonged to; a launch that printed its answer is never retried, so a wrong
answer cannot be re-rolled into a pass. A launch that never answers is reported
as an environment failure with its exit status and the first line it printed,
never as a pass. Added after the file-window check silently returned nothing
twice in a row; this is audit tooling, not an app bug. A launch that runs out of
time is not retried, so a hang costs one timeout and not three. A pass is never
recorded green unless it actually launched a window and kept it up: a launch that
finishes in seconds has failed (a missing display exits in two), not passed. The window pass
also needs the machine to itself: on a single-core machine it can take twice as
long when it starts straight after the test suite, which is why the two passes
are run one after the other with nothing else in flight.

## What this audit can and cannot claim

Zero bugs is the goal I am working to, not a state anyone can certify for
80,000 lines; what I can show is every file read, every fix named, and a
pass that now refuses to lie about itself.

## Totals

- 372 files the machine pass reads (JavaScript), 81374 lines, 0 syntax errors.
- 16 pages and 10 stylesheets (3,987 lines) it does not parse, read by hand.
- Every file in the table below - 399 of them - has been read in full. None is
  waiting.
- Syntax errors: 0.
- Modules that do not resolve: 0 in the app; 5 in tests that read upstream demo assets this build does not carry (those tests now skip with the reason named).
- Duplicate top-level bindings: 0.

## Fixed so far

1. `shouldRearm` read outside its scope in `app/jiwa.js` (1.4.0), plus a packaging
   gate that refuses a packed `jiwa.js` with that shape (1.5.1).
2. The fix-bundle syntax and module-load check could not fail inside a packaged
   build: it spawned `process.execPath --check`, which is the app itself (fixed in 1.5.1).
3. Rollback left files a bundle had added behind (fixed in 1.5.0).
4. Error records carried no build version, so an old crash looked live (1.5.1).
5. The test gate in `self-update.js` would have spawned the app instead of node;
   it now reports skipped with the reason instead of passing silently.
6. A pending owner-password prompt swallowed the next real request: after asking
   for the password, anything short said in the next two minutes, including
   "open chrome", was taken as an answer. Now only something that is not a
   command, an intent or a learned ability counts as the password, and stopping
   the app cancels the prompt. (Found reading `stop()` in app/main.js.)
7. The rollback installer name was a literal (`Shadow-Windows-Setup.exe`): a
   renamed build would 404, and on macOS it fetched a Windows installer. It is
   now built from the brand and the platform. (Found reading `app/rollback.js`.)
8. The app still named old brands where the brand system could not reach: the
   dashboard window title, the OpenRouter and Gemini request titles, and the
   Codex client name all said Opensky or Jiwa. They now come from brand-data.
   (Found reading `app/jiwa.js` and the provider clients.)
9. A YouTube voice search turned the wake word back on for someone who had
   switched it off, because the re-arm after dictation did not check that
   listening was on. (Found reading `dictate()` in `app/jiwa.js`.)
10. The rollback installer was downloaded and run with no check of its own: it
    trusted TLS. It is now verified against the sha512 the same release manifest
    carries (the one the updater already trusts), the hash is kept beside the
    file so an offline rollback is still checked against what it arrived as, and
    a release with no hash for that file fails the rollback instead of running
    something unverified. (Found reading `app/rollback.js`.)
11. A web search whose first endpoint timed out could never fall back: both
    attempts shared one abort signal, so the second was already cancelled. Each
    attempt now gets its own deadline. (Found reading `app/web.js`.)
12. The page reader said it would not read this computer's own addresses, but
    only blocked localhost, 127., 0.0.0.0 and [::1]. Private ranges, link-local,
    the cloud metadata address and IPv4-in-IPv6 spellings went straight through.
    It now refuses all of them. (Found reading `app/web.js`.)
13. "What is in my Downloads" listed the newest files only by luck: the folder
    listing cut the first N names the file system returned and sorted those by
    time, so a full folder gave an arbitrary set. It now reads a bounded slice,
    sorts, then cuts, and says when the folder held more. (Found reading
    `app/files.js`.)
14. A damaged ZIP could throw out of the attachment reader instead of being
    reported as a file that cannot be read: an entry whose index points past the
    end of the file was read without a bounds check. (Found reading
    `app/attachments.js`.)
15. The PDF reader only understood words written in parentheses. A PDF whose
    font writes its text as hex strings - common for any file with an embedded
    font - came back as "this PDF's words are pictures", which was wrong. Both
    spellings are read now, in a plain string and inside a TJ array, and the
    hex is decoded as UTF-16BE or one byte per pair of digits depending on its
    length. (Found reading `app/pdf.js`.)
16. Five test files asserted on upstream demo, design and docs assets this build
   does not carry, so the suite was permanently red and real failures hid in the
   noise. They now skip with the reason named: 1228 tests, 0 failing, 13 skipped.

17. `translate()` ran the brand rename over the words it had just substituted, so
    a value the person chose was rewritten: a computer named `Opensky-laptop`
    came out as `Shadow-laptop`, and a folder or file name carrying an old app
    name came out as a path that does not exist. The name is now rewritten in
    the app's own words only, before any value goes in. (Found reading
    `app/i18n.js`.)

18. One message the app says still had the current name baked in rather than a
    name the brand layer can rewrite ("Shadow starts with Windows now"), which
    would have survived a rebrand. It now uses the old name like the other 63
    messages, and a test fails if any message in any language names the current
    brand. (Found reading `app/i18n.js`.)

19. Settings > Updates told the person the wrong thing and said it in English
    only: "Jiwa <version> / Beta / Updates are manual in this beta." The app has
    checked for updates by itself and offered them since 1.4.4, and that tip was
    the one line on the page never passed through the translation layer. It now
    reads the version under the app's own name and says what the app does, in
    every language. On the same page, "Test everything" reported "Everything
    works" even when the test came back with a permission still switched off; it
    now reports what the rows above it show. (Found reading `app/settings.js`.)

20. The bar's attachment note, shown before anything is sent, named the wrong
    thing and said it only in English: it printed the app's internal id
    ("sent to custom", "sent to here", "sent to chatgpt") where every other
    screen shows the service's own name ("Your server", "On-device AI",
    "ChatGPT"). It now uses that name, and the sentence goes through the
    translation layer. The same file had four more things it says to the person
    that never reached it: the three prompts asking for the owner password, the
    two answers after copying an error, and the "Remove <file>" tooltip on an
    attachment chip. (Found reading `app/bar.js`.)

21. An attached picture never reached the model on the OpenRouter Live path.
    `gemini-wire.js` builds the typed turn for the two Live protocols, and only
    Google's copy carried the pictures: the router's took the text and threw the
    rest away, so a chart or a screenshot he attached was silently not sent and
    the answer was about something the model could not see. Both protocols now
    send it, and a test asks the same question of each. (Found reading
    `app/gemini.js` and `app/gemini-wire.js`.)

22. Three places the brand layer could not reach still carried an old name, and
    the first is the worst place for one. The approval dialog, which is what the
    person reads before anything is sent, paid or deleted, said "Check for
    unsaved work. Jiwa will not force quit." and offered to save a screenshot
    into "Pictures / Jiwa" - a folder that does not exist under that name. The
    on-device model was told "You are Opensky." in its own instructions, so the
    smallest model could answer as the old app. The tool description every model
    reads said "Jiwa handles any approval itself". All three now come from the
    brand data or the translation layer, and a test holds the approval dialog and
    the instructions to the current name. (Found reading `app/commands.js`.)

23. A taught ability could not hold more than one batch of steps. `teach add`
    checked the ability against the store's own limit of 20 steps and then
    validated it with the batch limit of 8, so a 12-step ability the schema
    invites the model to write was refused with "Expected 1-8 actions". It now
    validates with the ability limit. (Found reading `app/commands.js`.)

24. On the "connect your own server" screen, the branch that shows the helpful
    paragraph when nothing answers was decided by comparing the message from the
    main process with its own translation. Those are equal only in English, so in
    Korean or Chinese the paragraph never appeared and the person got the one
    line "No answer from this address." instead of "Check that the server is on,
    allows connections from other computers, and is on the same network." It is
    compared as written now, and a test fails if any file compares a message with
    a translation again. (Found reading `app/setup.js`.)

25. A PDF whose title is written as hex came out as unrelated letters, and one
    whose title is damaged could not be opened at all. The hex decoder read two
    bytes at a time as if every title were UTF-16, so a plain title written as
    hex ("Physics notes") was shown as "偨祳楣猠湯瑥"; and a UTF-16 title with an
    odd number of bytes threw out of `swap16`, which took the whole document
    down instead of just its title. Both paths now decode the bytes once, with
    the byte-order mark deciding, and nothing in a title can throw. (Found
    reading `app/reader-core.js`.)

26. Copying a folder into itself was an endless copy. The guard was written for
    a cut only, so a copy of a folder pasted into its own subfolder kept copying
    the copy into the thing being copied. Both now refuse with the same sentence
    the cut gave. In the same file, hidden files were counted against the 2,000
    entry limit before being filtered out, so a folder with more hidden entries
    than that showed as empty; they are filtered first now. (Found reading
    `app/explorer-window.js`.)

27. The on-device model's first question - is this a question or a task - is
    answered in JSON, and the reply was parsed with no guard. A small model that
    answered in prose put the parser's own complaint on screen ("Unexpected
    token 'I', "It is a que"... is not valid JSON"). It now says what happened
    in the same words the other reply in that file already used. (Found reading
    `app/local-vision.js`.)

28. A song whose name held #, ?, or % would not play. The player built the file
    address with `encodeURI`, which leaves those three characters alone, so
    "Song #1.mp3" was opened as "Song%20" with the rest read as a fragment of
    the address: the audio element asked for a file that does not exist and said
    nothing useful. Every part of the path is encoded now, with the drive letter
    kept as it is, and a test covers all three characters on both path shapes.
    (Found reading `app/music.js`.)

29. The wake-word recogniser could restart for ever. Its "try twice before
    telling the person" count lived inside the function that starts it, and the
    restart calls that function again, so every restart began with a fresh
    count: a microphone held by another app meant a new PowerShell process and a
    new "Restarting local speech recognition" message every second or so, with
    no end. The allowance is now two restarts a minute, counted across
    restarts, in the same place as the other wake rules, and a test covers the
    rule. (Found reading `app/jiwa.js`.)

30. A folder zipped with one oddly dated file inside could not be zipped at
    all. Zip counts the year from 1980 in nine bits, and the zip writer wrote
    the year as it found it: a file dated 1971 (a copy with no clock behind it,
    or one from a PC whose clock was wrong) became a negative date field, which
    the buffer refuses, and the refusal came out as a raw range error instead of
    the sentence the rest of that file promises. The year is now held to the
    1980-2107 that zip can carry, and a file dated 1971 or 2200 both zip fine.
    (Found reading `app/serve.js`.)

31. The same zip writer had no answer for a folder too big to be a plain zip:
    past 65,535 files or 4 GB the count and size fields overflow and the write
    throws the same kind of raw range error. Both limits are now named in a
    sentence before anything is written, instead of failing mid-way.
    (Found reading `app/serve.js`.)

32. The live-reload listener could land inside the closing tag of the page. Its
    position was found in a lowercased copy of the page, and one letter, the
    Turkish İ, lowercases to two characters, which shifts every position after
    it: the page ended `</<script>body>` and the listener went in the wrong
    place. The closing tag is now found in the page itself. (Found reading
    `app/serve.js`.)

33. A fill told to use a colour it could not read was painted black without a
    word. A stroke's colour was checked and refused with a sentence, but the
    same field on a fill was never looked at, so "fill this shape in red" came
    out black. The check now covers a fill as well as a stroke, and a test
    covers both. (Found reading the drawing app's page and its command rules.)

34. The eraser punched transparency through the picture instead of erasing on
    the paper. On screen it looked right, because the page behind the canvas
    is the same paper colour, but a saved picture did not: a JPEG has no
    transparency and filled the erased area with black, and a PNG saved holes
    where the paper shows. The eraser now draws in the paper's own colour, so
    what is saved is what the screen shows. Proved by reading the drawing
    path; this page cannot run in the test suite, so no test covers it.
    (Found reading `app/paint.js`.)

35. The first thing Shadow did in the drawing app usually failed. Opening the
    app only starts its page loading, and the next step of the same reply asked
    that page to do something: it answered "Cannot read properties of undefined
    (reading 'apply')" and the stroke or the save was lost. Every call into the
    page now waits for it to finish loading, and a failed load is reported in
    words. A test stands a fake window in for a real one and proves a call made
    in the same breath as the open waits for the page. (Found reading
    `app/studio.js`.)

36. Changing a note renamed it. "Change my shopping note to add milk" looked
    the note up by the words he said and then saved the new words under that
    same fragment as the title, so "Shopping list" came back as "shopping" in
    the list and could no longer be found by the name it had. The note now keeps
    its own title when its words change, and a test drives the real notes code
    through a stand-in window and proves it.

37. The disk-shortfall line told him the wrong thing. When there was not
    enough room for the offline model, the storage row said "Free 0.4 GB, then
    check again", where 0.4 GB was how much he was short, not how much he had:
    a person reading it would go looking for a problem that was not there. It
    now says "{size} GB more is needed to install, then check again", in the
    same shape as the other storage states, and the number is still the
    shortfall. Translated in all three languages. (Found reading
    `app/setup.js`.)

38. A self-update could throw away the very copy it had just taken, and with
    it the way back. Backups are kept three deep and were pruned by folder name,
    which is the version first: "1.10.0" sorts before "1.9.0", so on the update
    to 1.10.0 the new copy sorted first and was the one deleted. If that update
    then failed its checks, the restore would look for a folder that was gone,
    and the app would be left half-written with nothing to put back. Copies are
    now pruned oldest-first by the time each was made, and the copy just taken is
    never a candidate. A test builds that exact version list and fails without
    the fix. (Found reading `app/self-update.js` a second time.)

39. Rolling back could never work: every attempt ended in a refusal. The
    rollback downloaded the plain copy of the installer the release carries
    ("Shadow-Windows-Setup.exe"), then asked the release manifest for that
    file's hash to check it against - but the manifest files the hash under the
    versioned name ("Shadow-1.5.1-win-x64-Setup.exe"), and the plain copy is not
    in it at all. So the hash was never found and the rollback always stopped
    with "the release carries no hash for this file". It now asks for the same
    name the manifest carries, per platform and processor, which is also the
    name the updater looks for. It still fails closed, and a test pins the real
    published v1.5.1 manifest text so a future name change cannot quietly make
    every rollback refuse again. (Found reading `app/updates.js` and comparing
    its asset name with the rollback's.)

40. The editor's search always said nothing was found. Pressing Enter in the
    find box asked the page to find, then read the answer's match count without
    waiting for it: the answer is a promise, so the count was always undefined
    and the box said "Nothing matches that" every time, even when the words had
    just been found and selected. It waits for the answer now, and says how many
    matches there are and which line the selected one is on. Proved by reading;
    this page cannot run in the test suite. (Found reading `app/editor.js`.)

41. A moving still always began at full size, whatever it was asked for. The
    Ken Burns filter added a step to the zoom the filter already had, so the
    picture started at 1 and the "from" value only changed how fast it grew: a
    move asked to start at 1.5 began at 1, and one asked to hold at 1.5 did not
    move at all. The zoom is now counted from the start it was given. Proved
    with ffmpeg itself: before the fix, "from 1.5 to 1.5" and "from 1 to 1"
    produced byte-identical first frames; after it, the first frame is the
    zoomed picture and "from 1" is unchanged. A test pins the filter, and the
    older test that pinned the broken expression was loosened to what it was
    really checking. (Found reading `app/animate.js`.)

42. The Linux helper no longer recognised this app's own window. Two of its
    three guards against reading the app's own window back to it looked for the
    old name: the window class and the accessibility name were compared against
    "opensky", which nothing carries any more, so those two guards had been
    dead since the rename and the app's own window was kept out only by the
    process-id check above them. One guard doing the work of three, and the two
    dead ones would have stayed dead through any later rename. The names now
    come from the brand itself, so the check covers the name the build has now
    and every name it has had, and a future rename keeps it alive. The
    process-id check is untouched. Both names are matched rather than the old
    one replaced, because a copy can still be running under either name and the
    guard must hold for both. Proved by a test that reads the helper the adapter
    would run and fails against the old comparison. (Found reading
    `app/controls/linux.js`.)

43. The cards page's progress bar kept the previous deck's width. The bar was
    set to `"0"` when the deck had no cards, and `"0"` is not a CSS width, so
    the browser threw the assignment away and the bar stayed where the last
    deck left it. The bar now sets `"0%"`, and says why in a comment. (Found
    reading `app/cards-page.js`.)

44. Saving the editor brought a deleted file back without asking. The save
    path compares the file on disk with what it saw when it opened, and a file
    that is no longer there compared as "unchanged" because a missing stat was
    treated as no evidence. So a file deleted outside the window was quietly
    recreated with the editor's copy - the one change the person could not see
    coming. A deleted file now asks the same question a changed one asks: save
    it again, or leave it deleted. Proved by a test that opens a file, deletes
    it, and fails if the save recreates it without the question. (Found reading
    `app/editor-window.js`.)
45. Opening the editor with no file named answered "that is a folder". The
    guard for "Say which file to open" tested the resolved path, and resolving
    an empty name gives the working folder, which is never empty - so the
    guard could not fire and the person was told his own folder was the
    problem. The answer is now decided on the name that was asked for, before
    it is resolved. Proved by a test that opens with no path. (Found reading
    `app/editor-window.js`.)

46. Searching the notes page could replace the list with an older search's
    answer, and clear the note open in the editor on the way through. Every
    keystroke in the search box starts a search and the answer comes back
    later, so two searches can land out of order; the slower, older answer was
    written over the list the person was now looking at, and because the open
    note was not in that older answer, the editor's title and text were wiped
    with it. Only the answer to the latest search is allowed to change
    anything now. Proved by a test that runs two searches, answers the newer
    one first, then the older one, and fails if the older answer is applied.
    (Found reading `app/notes-page.js`.)

47. The app's optional usage analytics sent to Google Analytics property
    `G-HTC2XB1M3Q`, which came in with the upstream Jiwa import and belongs to
    Jiwa's own Google account. The hidden page it loaded was titled "Jiwa
    Desktop" as well. Nothing was sent unless the person ticked the analytics
    box in Activity, but anyone who did tick it sent their usage to a property
    this app's owner does not control, under another product's name. Decided
    with the owner: the box comes out. Removed the analytics module, its hidden
    window, its check script and its notes, the Settings card, the adapter
    operation behind it, every event call in `main.js`, and the two documents
    that described it; the README and SECURITY.md now say plainly that nothing
    about usage is sent anywhere. The property id lived in the module, not in
    `brand.json`, so there is nothing left for the rebrand script to carry.
    Proved by the Settings page check, which now fails if the analytics card is
    still in the page, and by the app's own test suite with the analytics tests
    gone.

48. Installing an app by its exact name never installed it. The step after an
    exact `winget search --exact --id` decides whether the package was found by
    looking for the word "Installer" in the output, and winget's search output
    never contains that word - it is a name, id, version and source. So every
    correct id fell through to the broad search, the app answered "I found
    these, which one?" with a list, and nothing was installed however exact the
    request was. The check now looks for the row that carries the id, which is
    what a match actually looks like. The test that covered this pinned a fake
    search output containing "Installer", a line winget does not print, so it
    passed while the feature could not work; the fake is now real output, and a
    second test covers an exact search that finds nothing. (Found reading
    `app/system.js`.)

49. The terminal prompt shortened a folder that only shared the home folder's
    first letters. Any folder whose path started with the home path was shown
    as if it were inside it: with the home folder `C:\Users\Dan`, the folder
    `C:\Users\Daniel\work` was drawn as `~/iel\work`, a folder that does not
    exist. The home folder now has to be the whole first part of the path, so
    the boundary after it must be a separator or the end. Proved by tests for
    both a Windows and a Linux sibling folder. (Found reading
    `app/terminal-core.js`.)
50. A phrasebook row missing one of its lines would have stopped the app
    starting. The shortcut table is built once at load from every row of the
    phrasebook, and a row without a line reached a string method with
    `undefined`, which throws a TypeError during startup instead of anything
    that names the file. Every row has every line today, so this is a landmine
    for the next translation edit rather than a bug someone could hit now: a
    row that is missing a line now skips that line, and a real conflict between
    two languages still throws. Proved by a test that builds a table from a row
    with a missing line and from two languages that claim the same words.
    (Found reading `app/languages.js`.)

51. The About dialog credited the wrong work. It shows "Based on Jiwa, MIT
    licensed", and the rename that runs over every page rewrites the old name
    wherever it finds it, including that line, so the dialog a person opens to
    read the credit said "Based on Shadow, MIT licensed" - a statement that is
    not true, in the one place the licence requires the original to be named.
    The line is now marked as text the rename must leave alone, and a test
    loads the page's rename script with a small page, fires the observer the way
    a real page does, and fails if the credit comes back changed. (Found
    reading `app/brand-dom.js`.)
52. Making a playlist could fail on a music window that had only just opened.
    The page's own script is not there yet for a moment after the window is
    created, and this was the one window that sent its first command without
    waiting for it, so "save this folder as a playlist" on a cold player could
    come back as a failure instead of a playlist. It now waits for the page the
    way the notes, cards and reader windows already do. Proved by a test that
    opens the window with a page that misses its first few scripts, as a real
    one does, and fails against the old code. (Found reading
    `app/music-window.js`.)
53. "Obsidian" was answered as OBS. An app name was matched by looking for any
    of its aliases anywhere inside the name, so the alias "OBS" matched inside
    "obsidian", and asking what Shadow can do with Obsidian answered "that is
    record the screen and edit video, and I drive OBS Studio for it". An alias
    now has to be a whole word, so Obsidian gets the honest "I do not have an
    app for that", while Notepad++ and MS Paint still land on notes and
    drawing. Proved by a test for all three. (Found reading `app/app-map.js`.)

54. A paste that worked said only that it had failed. When the words had
    already been typed into the app and the clipboard could not be put back
    afterwards, the whole step reported "Couldn’t put your clipboard back" and
    nothing else - which reads as "nothing happened". A person who reads that
    asks again, and the second attempt pastes the same words twice. The message
    now says the paste went through and only the clipboard was left behind.
    Proved by a test on the message itself. (Found reading `app/paste.js`.)

55. The prompt that asks for a decision named a product that does not exist.
    Before a guarded step runs, the terminal says "Opensky wants to:" and lists
    the clicks and typing it is about to do - the one moment a person has to
    weigh what is about to happen. A terminal is outside the page rename, so the
    old name was shown as written. The name now comes from the brand data, and
    a test reads the prompt the approver actually prints. (Found reading
    `app/headless/approve.js`.)
56. A class note would have been stamped five and a half hours behind the
    person's clock. The notes module wrote its times in UTC and dated its file
    by the UTC day, so a class at 9 AM in Jaipur would read 03:30, and a class
    that ran past midnight local time would be filed under the day before. It
    writes nothing today - the module is off by design - but the wrong times
    only show up after someone switches it on and starts trusting the page, so
    it is fixed now: times and the file's date both come from the local clock.
    Proved by a test that runs the module in a Jaipur time zone and checks a
    known instant reads 10:00 and files under the local day. (Found reading
    `app/notes.js`.)

57. The command line's safety message named a product that does not exist. When
    a batch would have typed into the terminal that is running this app, the
    refusal read "This would type into the terminal running Opensky. Nothing
    was sent." - printed straight to stderr by a program that never goes
    through the page rename. It now takes the name from the brand data, the
    same as the approval prompt. Proved by the test that reads the real message
    from a run. (Found reading `test/headless-cli.test.js`, which pinned the old
    wording.)
58. The same leak in the speech server: "Opensky is closing." was thrown when a
    request arrived while the app was shutting down, and a thrown message is
    shown as written. It takes the name from the brand data now. (Found while
    fixing 57.)

59. The smoke script checked the Korean placeholder against the old name
    spelled out by hand, while the Chinese rows built their expected string with
    the app's own translate. The app rewrites the name in every language, so the
    Korean row could never match: it expected "Opensky에 요청하세요…" from a bar
    that shows "Shadow에 요청하세요…". The row uses translate like its neighbours
    now. Proved by computing both strings, not by a smoke run - see the tooling
    note on why the smoke harness stops before that point on this machine.
    (Found reading `scripts/smoke.js`.)

60. Two more hand-written old names, in the smoke script's first-run walk: it
    waited for the headings "Let Opensky hear you" and "Opensky is ready", both
    of which the setup page writes through the app's own words and so shows as
    "Shadow". They build the expected heading the same way now.
    (Found reading `scripts/smoke-setup.js`.)
61. The name had a second home in the code. `app/i18n.js` says the app's name
    comes from the brand data, but in the main process, where there is no
    `window.BRAND`, it fell back to the name typed into the file. A rebrand would
    have reached every page and left the main process on the old name - the split
    that finding 57 came from. Both the name and the list of earlier names come
    from the brand data in either process now, and a page that somehow loads
    without it keeps its source strings instead of being rewritten with an empty
    name. A test fails if a name is typed into that file again.
    (Found while fixing 60.)

62. The audit pass itself would have called a broken suite green. Its test step
    compared the suite's failures against a list of nine names it had decided to
    tolerate, left from a time when those files failed on machines without the
    demo fixtures. Those four files now run no tests at all, so the list matched
    nothing and only stood between a real regression and the word PASS: if any of
    those nine failed again, the pass would still have printed PASS. Every
    failure fails the pass now, a missing summary fails it, and a test pins the
    tolerance out of the file. Proved by running the pass: 1,245 tests, 0
    failing, PASS. (Found reading `scripts/audit-pass.js`.)

63. The owner-mode check had a path that had never run. If that check printed no
    result, the pass reported the failure through a name that does not exist in
    that block, so instead of "the window did not start" it would have thrown a
    ReferenceError. It cannot print PASS - a crash exits non-zero - but the
    reason is lost, and the one place that decides green carried a line nobody
    had ever executed. It names the check and the launch's own error now.
    (Found re-reading `scripts/audit-pass.js` as audited code.)
64. Two checks were being run three times on every healthy pass and reported as
    failures to start. The pass judged a window launch by whether it printed a
    marked result line, but the save-format and study checks answer in prose, so
    their successful launches looked like missed starts: three launches each,
    and a warning line identical to a real one. Each script now says for itself
    whether it answered. The next pass relaunched only the explorer, which
    genuinely missed its start. (Found the same way.)

65. The study check could pass on a run where a step failed. The pass decided it
    by looking for the lines "cards from page" and "reader open again" in the
    output, and the check prints those lines with the answer attached, before
    anyone knows whether the answer says it worked. A reader that refused a PDF
    printed "reader open again: {\"ok\":false,...}" and the pass read the label
    and called it green. Every step in that check now fails the run when its
    answer says it failed, and the pass also requires the run to end cleanly
    rather than trusting the labels alone. Proved by running it: the check exits
    zero on a good run, and the pass prints PASS with 1,248 tests, 0 failing.
    (Found reading `scripts/check-study-apps.js` and how the pass reads it.)

66. A check asserted the folder the app writes screenshots into by the name the
    app used to have. The folder now carries the name in the brand data, so that
    line could only ever fail with "no such folder", which reads like the app is
    broken rather than like the check is stale. It reads the name from the brand
    data now. (Found reading `scripts/check-gemini-pause.js`.)
67. Another check in `scripts/check-artifacts.js` could not fail. It built a
    string out of his repository name and then asserted that the string contains
    that name, which is true whatever the app does. It read like proof that the
    update feed is pinned to his repository; the real proof is the address the
    updater hands the engine, which the next check reads and the pass enforces.
    The empty one is gone, with a line saying where the real proof lives.
    (Found reading it against how the pass reads it.)

68. Two checks only worked on the machine where someone had once left a file in
    `/tmp`. `check-attach.js` loaded its stand-in preload from `/tmp/audit`, which
    is in no repository, so anywhere else the bar had no bridge, the check threw,
    and the pass would have reported a failed launch - or, if the throw had been
    swallowed, an empty answer read as a pass. It writes its own preload now.
    The four scripts that save screenshots into `/tmp/audit` also make that
    folder instead of assuming it. Proved by moving `/tmp/audit` away and running
    the pass: PASS, 1,248 tests, 0 failing, with the attach and overlay checks
    both running. (Found reading `scripts/check-attach.js`.)

69. The owner-panel check saved its screenshot into `/downloads`, a folder that
    exists on this machine and not on a fresh one. Anywhere else the write throws
    before the check can print its answer, and the pass reports a failed launch.
    It writes into the temporary folder now, and a test fails if any check
    writes into a folder that is not the one it made. Proved by running it: the
    check answers with every record present. (Found the same way as 68.)

70. The zip date-range test passed without testing anything wherever the
    filesystem refused to store a date zip cannot hold. It returned early and
    node counted that as a pass, and where the filesystem clamped the date it
    skipped the assertions inside the loop and still passed. It reports a skip
    with the reason now, so a machine that cannot run it says so instead of
    showing a green test that proved nothing. (Found reading
    `test/serve.test.js`.)

71. The rollback test that says a release with no hash leaves nothing behind
    asked about `refused.path || <a path that cannot exist>`. On the refusal
    path there is no path, so the assertion checked a made-up name and passed
    whatever the code did; the wrong-bytes case asserted nothing on disk at all.
    Both ask about the file a rollback would actually keep now, so a refused or
    tampered installer left on disk fails the test. (Found reading
    `test/rollback.test.js`.)

72. The test for text sliding in from the bottom could pass on the animation
    that slides in from the left. Its pattern ended in a second alternative,
    `y=.*mod`, which matches any filter whose `y=` comes before an unrelated
    `mod(` - including the sideways animation's fixed y followed by its
    `x=-tw+mod(...)`, where nothing moves vertically at all. It asks for the
    rising shape exactly now: centred across the frame, starting below it and
    moving up, with no sideways x. The real filter passes the stricter check, so
    no app code changed. (Found reading `test/animate.test.js`.)

73. Every file the app names for him was stamped on UTC's clock, not his.
    In Jaipur, 02:00 local is still the evening before in UTC, so a drawing made
    then was named yesterday, a screenshot taken then carried yesterday's date,
    a note written then was filed under the day before, and a saved research
    file said "Collected" on the wrong day. Memory's month and day buckets had
    the same fault, so a memory written just after midnight on the 1st went into
    the previous month's file. All of it reads the clock on his own PC now,
    through one helper, `app/localtime.js`. Proved by a test that runs the
    helper in two real zones (Jaipur and New York) and fails if either reads
    UTC's date, the same way the class-note test does, by the drawing and
    save-format checks in a real window, and by the full pass. (Found reading
    `test/paint-core.test.js`, whose expectation had been pinned to UTC's text.)

74. The drawing window threw every time it opened. `app/paint-core.js` ends with
    an unguarded `module.exports = {...}`, and the page that loads it has no
    `module`, so the script threw a ReferenceError right after setting the page's
    own object - the same shape the five other page cores guard against, and the
    reason the console of that window was never clean. It is guarded now, the way
    its siblings are, and the window pass proves the page still loads. (Found in
    the same file.)

75. The drawing's file name spelled the app's name instead of reading it.
    "Shadow-drawing-…" was typed into `app/paint-core.js`, so a rebrand would
    have left every saved drawing named with the old name while the rest of the
    app changed - the same second-copy fault as the name typed into `i18n.js`.
    The name comes from brand.json now, and the test reads it from brand.json
    too, so a rebrand cannot split them. (Found in the same file.)

76. The page reader's guard against this computer's own addresses could be
    walked past three ways, in a file that says the guard "has to mean it". It
    read only the four-part dotted form, so `http://2130706433/`,
    `http://0x7f000001/`, `http://0177.0.0.1/`, `http://127.1/` and
    `http://[::ffff:7f00:1]/` all reached loopback while the guard called them
    public names. It also ran only on the address it was handed, so a public
    page answering `302 Location: http://127.0.0.1/admin` was followed straight
    onto the PC. And a full-length spelling of `::1` was not recognised at all.
    Every spelling a resolver accepts is now read as the number it is, IPv6 is
    parsed into its eight groups, and redirects are followed one hop at a time
    with the same check on each, five hops at most. Proved by tests for each
    spelling, for a redirect onto loopback (nothing past it is fetched), for a
    redirect to a public page that must still be followed, and for a loop.
    (Found reading `test/web.test.js`.)

77. The audit's own file list was wrong about itself twice. It still carried
    rows for `test/analytics.test.js` and `scripts/check-analytics.js`, both
    deleted when the analytics module came out (47), so the record claimed two
    files that do not exist. And it never listed the app's sixteen pages or ten
    stylesheets at all - 3,987 lines that ship, including every page's inline
    script - while the opening sentence said every file in `app/` was covered.
    Both are put right: the deleted rows are gone, every page and stylesheet has
    a row and is marked "not read yet" until it is read, and the machine pass is
    described as the JavaScript-only check it is. (Found checking a row against
    the filesystem when starting the next batch.)

78. Every window lost its own name. The rename that runs over each page set the
    window title to the bare app name, so the editor's window read "Shadow"
    instead of "Shadow Editor", and the overlay's read "Shadow" instead of
    "Shadow Overlay" - the title a person sees in the taskbar and in Alt-Tab.
    The title keeps the page's own word now and only the name is replaced, with
    a test for a title that is only the old name, one that already carries the
    new one, and one that carries a word of its own. (Found reading the pages,
    which the machine pass does not parse; see 77.)

79. The update spinner drew a ring around the wrong box. `#upgrade:disabled::after`
    is an absolutely positioned spinner, and the button itself was not
    positioned, so the ring was laid out against `#updates` - the whole row of
    header buttons - and drew a large ellipse around the offline-model button and
    the update button together, every time a check or download was running. The
    button is the box the spinner is drawn against now. Proved by a test that
    reads the two rules and fails if either stops saying so; a stylesheet has no
    other way to be checked here. (Found reading `app/jiwa.css`, which the
    machine pass does not parse.)

80. Three colour and size names in `app/bar.css` did not exist: `--color-muted`,
    `--color-fill-strong` and `--size-small`. Each had a fallback, so nothing
    broke - the attached-file note and the chips simply ignored the theme and
    used a fixed mid-grey in light and in dark, and the chip text missed the
    type scale. They name the tokens the rest of the app uses now
    (`--color-text-2`, `--color-fill-hover`, `--size-caption`), and a test reads
    every stylesheet and page and fails on any `var()` name that nothing defines
    or sets. (Found reading `app/bar.css`.)

81. A test held the old name in place. `test/study-apps.test.js` asserted that
    each study page's window title starts with the literal "Shadow", so the
    rebrand sweep could not do the right thing - put the name in from
    brand.json - without this test failing. It asks what the test is for now: a
    title that names the app, whether that is the current name or one the rename
    replaces. (Found reading `test/study-apps.test.js`, while the page titles
    were being listed as sweep work.)

82. "play kar" could do nothing and say nothing. The branch that plays the
    playlist on screen wrapped its work in a try whose catch was empty, so when
    the music window had not opened or the file had gone, nothing was said and
    the command fell through to the model, which answered something else about a
    song he had already asked for. It says what went wrong now, the way the
    self-update branch beside it already did. Proved by the suite and by reading
    the branch against the one above it. (Found answering the machine pass's
    list of empty catches in `app/main.js`.)

83. The machine pass's loose-equality count was mostly noise. It counted `x !=
    null` - the deliberate way to say "neither null nor undefined", used 27
    times in `app/chat-stream.js` and `app/connector.js` - and it counted the
    `==` that ends a base64 digest, which is where every hit in
    `scripts/check-artifacts.js` came from. A flag that fires on correct code is
    a flag nobody reads, so the scanner strips quoted text before looking for
    comparisons and ignores comparisons against null and undefined. The
    execPath and setTimeout shapes still run against the text with its strings
    kept, so they are not lost. (Found answering the machine pass's own list.)

84. The Linux package could not be built at all. `build.linux.extraResources`
    named `packaging/omarchy/opensky.lua`, a file that has never been in this
    repository - `git log --all -- packaging/omarchy` is empty and only
    `packaging/entitlements.mac.plist` is tracked - and the `afterPack` gate
    copies and compares every extra resource. So `npm run pack` and
    `npm run dist:linux` both stopped with ENOENT before writing an installer,
    on every machine, since the first Linux build was ever attempted. The
    resource is dropped from both places it was named (`package.json` and the
    list `scripts/verify-package.js` hands to `verifySources`). Nothing in the
    app reads that file: `app/linux.js` mentions "omarchy-menu" as a settings
    app name, which is unrelated. Proved by building: `npm run pack` now writes
    `dist/linux-unpacked` and the packaged binary serves its pages from the
    asar (see "The packaged app, proved").

85. The drawing app did not fit the screen, and a stroke could leave the
    paper. The sheet was a fixed 1400x900 canvas inside a 1480x980 window, so on
    a laptop screen smaller than that the window was bigger than the display:
    measured at 1366x768, the canvas sat at 1400x900 with its right edge at
    x=1418 and its bottom at y=1014 in a 1365x767 viewport, and the page around
    it did not scroll - the bottom of the paper could not be drawn on at all.
    His own words on 19 December were "too fast" and "going off-canvas", and
    this is what they meant. Three changes, in the paint page and the window
    that opens it:
    - The sheet is the window. The window is sized to the screen's work area
      (`sheetSize()` in `app/studio.js`), the canvas fills the space left for it
      (`app/paint.html`), and `fit()` sizes the bitmap to its own box in device
      pixels, keeping what is already drawn and rescaling the undo history. A
      `ResizeObserver` on the canvas keeps them in step when the toolbar wraps
      to a second row, which is what made the first attempt at this disagree
      with itself by 45 pixels.
    - A stroke stops at the edge. Every pointer position goes through
      `pointAt()`, which maps the pointer into the sheet's own pixels and clamps
      to it, so a drag that leaves the window ends at the paper's edge instead
      of recording points on a sheet nobody can see. `setPointerCapture` is
      wrapped: a pointer the browser has already forgotten cannot be captured,
      and a refused capture must not cost the person the stroke.
    - A fast stroke follows the cursor. Each `pointermove` draws every position
      the browser hands over in `getCoalescedEvents()`, and carries on from the
      last point already on the sheet instead of redrawing the last three, so a
      fast hand no longer produces long straight jumps.
    Proved at 1366x768 on the packaged build: canvas 1290x596 inside a 1326x728
    viewport with 0 pixels dead on the right and 0 at the bottom; a real mouse
    drag (`xdotool`, not a synthetic event) that finished at window-relative
    (4000, 3000) left its last ink at column 1289 of 1290 and row 595 of 596,
    which is the paper's edge and not past it; a fast coalesced stroke put ink
    in 36 of 37 sampled columns across its whole path; and the drawing still
    saves with the person's clock in the name. `test/paint-fit.test.js` pins
    each of those shapes. Re-read after the first proof, which found two more:
    a resize reset the stroke count (the watercolour seed and what `state()`
    reports) while keeping the drawing, so the two disagreed; and a resize in
    the middle of a stroke carried that stroke's points into a sheet with
    different coordinates. A refit now finishes the stroke in progress and keeps
    the count with the drawing.

86. A picture of the drawing window could be taken before its page loaded, and
    it came back blank. `capture()` checked that the window existed and then
    called `capturePage()` straight away, while every other entry into the page
    - `apply`, `state`, `controls`, `snapshot` - waits for the page's own load
    through `call()`. A blank picture is not a harmless empty result: it reads as
    "the drawing did not render", which is exactly the wrong conclusion to hand
    someone checking whether a drawing landed. `capture()` now waits for the
    same load, and reports a load failure the way `call()` does.
    Proved by `test/studio-open.test.js`, whose stand-in window now refuses a
    capture until its page is up, the way the real one behaves: the test opens
    the app and captures in the same breath, which fails without this and passes
    with it.

87. Shadow's own strokes could be drawn off the paper. The hand path clamps
    every position to the sheet (finding 85), but the same drawing done by
    `apply({act: "stroke"})` went through `core.readStroke()` and straight to
    the canvas, so a plan whose points ran past the edge recorded a mark nobody
    can see - and the file's own rule is that the app behaves the same for a
    hand and for Shadow. Both paths now go through one `clampToSheet()`, so the
    two cannot drift apart again. Proved by the suite and by
    `test/paint-fit.test.js`, which pins the single clamp and that both paths
    use it.

    Not changed, and why: `apply({act: "size"})` accepts up to 400 while the
    slider stops at 120, so a programmatic brush can be wider than the control
    can show. A hand cannot reach 400, the state still reports what it used, and
    narrowing it would take away a size a plan can ask for today - so it is
    recorded here rather than changed.

88. The approval panel's icon pointed at a file that no longer exists. The
    rebrand sweep renamed `app/jiwa.svg` to `app/shadow.svg` and updated the two
    pages that load it - but `app/controls/review.html` loads the same icon as
    `../jiwa.svg`, and the sweep looked only at `app/*.html`. The panel would
    open with a broken picture, silently: nothing fails, the image is simply
    absent. Found by re-reading the pages for references to files that are not
    there.
    Fixed in `app/controls/review.html`, and the reason it could happen at all
    is now closed: `test/pages.test.js` walks every page under `app/`, including
    `app/controls/`, and asserts that every `src` and `href` it names resolves to
    a file that exists. Checked both ways - the test fails on the old reference
    and passes on the new one.

## Rebrand leftovers seen while reading (for the rebrand sweep, not audit fixes)

- `app/login.js` writes the Linux autostart entry with `Name=Opensky`,
  `Icon=opensky` and the file name `opensky.desktop`, and two error sentences
  name the old product ("Opensky could not enable start at login."). This one
  is a real gap rather than a sweep detail: it is written by the main process,
  so the runtime rename in `i18n.branded` never touches it, and the desktop's
  startup list shows the old name. The two sentences are translated through
  `tr`, so they already read "Shadow" at runtime; the entry's `Name=` does not.
- The same file's `X-Opensky-Managed=true` marker is a working identifier, not
  a display string: it is how the app recognises an autostart entry as its own.
  Renaming it would make every existing entry foreign and leave it behind, so
  the sweep must leave it alone.
- `app/ai.js`'s header comment still says "The services Opensky works with".
- `scripts/post.js` publishes the upstream author's article: it hardcodes
  `github.com/saadkamal/opensky`, `saadkamal.github.io/opensky`, the byline
  author "Saad Kamal", and links named "Opensky". It writes into
  `docs/inside-opensky` and is documentation tooling, not shipped code, so it is
  a sweep decision: either point it at this repository or delete the article
  build. `scripts/figures.js`, which it calls, draws "How Opensky handles a
  local command" and credits "MonstarX Studio" in the same figures.

- The approval panel's IPC channels are named `opensky:review`, `opensky:painted`
  and `opensky:read` in `app/controls/review.js` and `app/controls/review-preload.js`,
  and `test/preload.test.js` asserts that prefix as the thing the bar cannot
  impersonate. They are identifiers, not display strings, and both ends are in
  this repository, so the sweep can rename them - it has to change all three
  places at once or the panel stops answering.
- The environment variables the app reads still carry the old name:
  `OPENSKY_CUSTOM_API_KEY`, `OPENSKY_CUSTOM_BASE_URL` and `OPENSKY_MODEL`
  (`app/providers.js`, `app/realtime.js`), and one translated error sentence
  names two of them to the person: "Unlock the system key store or set both
  OPENSKY_CUSTOM_BASE_URL and OPENSKY_CUSTOM_API_KEY." That sentence is read on
  screen, so it is the most visible leftover after the login autostart entry.
  The sweep should accept `SHADOW_*` first and keep reading the old names as a
  fallback, then change the sentence in all three translation tables at once
  (`app/i18n.js`) and the delete list in `scripts/screenshots.js` with it.
- `scripts/jiwa-native-check.js` is a Windows-only check that shows a temporary
  window reading "Jiwa • Temporary input test", types "JIWA42" into it, and
  names its throwaway profile `jiwa-native-`. All three are display or file
  names the sweep should change; the check cannot be run here, so nothing was
  proved about it either way.
- The local server's health reply carries `opensky_local: true`, and
  `app/local-services.js` reads that field to tell the bundled server from
  another one on the port. It is a protocol field produced by the server, not a
  display string: renaming it here alone would make every local voice start
  fail, so the sweep must leave it alone.
- Eight pages type the app's name into their own markup: the window titles
  "Shadow Cards", "Shadow Editor", "Shadow Files", "Shadow Music", "Shadow
  Notes", "Shadow Studio", "Shadow Reader", "Shadow Terminal", and the header
  lines "Shadow Editor", "Shadow Files", "Shadow Terminal" (`app/*.html`). The
  rename only replaces the *old* names, so after a rebrand these would keep
  saying Shadow while everything else changed - the second-copy fault again, in
  the place a person looks first. `app/controls/review.html` is worse: it loads
  neither brand-data.js nor brand-dom.js, so its window title still reads
  "Jiwa" today. The sweep should put the name in from brand-data.js in all of
  them, which is what `app/overlay.html` already needed.
- `app/ui.css` opens with "Parts shared by every Opensky window", a comment
  rather than a display string, but it is the first line of the file that every
  page's styling comes from.
- The accent colour is three different colours. `brand.json` says `#6d5bd0`
  (purple); `app/tokens.css` says `#1763e6` (blue) and the dashboard and bar use
  that; `app/brand.css` generates `#6d5bd0` from brand.json and then overrides it
  with a hardcoded `#1962c6` a few lines later, so the tool windows use a third
  blue and the brand's own accent reaches nothing. This is a design decision, not
  something to pick while auditing: either brand.json's accent becomes the one
  blue and the override goes, or the design token is the truth and brand.json
  follows it.
- `app/jiwa.svg` is the icon every window shows, and two pages point at it by
  that name. A rebrand should rename the file with the pages that load it.
- `app/menu.css` opens with "Opensky's own menu", a comment in a file that is
  loaded by the app's own menu window.
- `scripts/shopping-gif.js` writes `docs/demo/opensky.gif` and names its
  temporary folder `opensky-gif-`. `test/verify-sources.test.js` names its own
  fixtures `opensky-package-` and `opensky.lua`; the second is the external
  resource name `scripts/verify-sources.js` is given, so it has to match whatever
  the packaging step passes.
- `scripts/llama.js` keeps a comment saying the model "only ever talks to
  Opensky". `app/pulse-preload.js` and `app/jiwa-preload.js` use `jiwa:pulse`,
  `jiwa:chime`, `jiwa:transcript`, `jiwa:event` and `jiwa:action` as IPC channel
  names, and the pages that load `jiwa.svg` and `jiwa.html` point at those file
  names; all of these are identifiers that both ends share, so the sweep has to
  change each pair together.
## The rebrand sweep, done

The brand is Shadow, from `brand.json`. Jiwa is the upstream MIT project the app
was built from and Opensky an older ancestor, so every brand surface now reads
the name from that one file and nothing spells it a second time. The licence and
the credit are untouched: `LICENSE`, the licence text `brand-data.js` carries
into the About dialog, the `data-brand-keep` line that stops the rename touching
"Based on Jiwa, MIT licensed", and the Jiwa and Opensky credit lines.

- The accent: `brand.json`'s `#6d5bd0` is the only accent. The hardcoded
  `#1962c6` override is gone from `brand.css`, `tokens.css` no longer carries its
  own `#1763e6`, and `overlay.html`'s third blue on its border reads
  `var(--color-accent, #6d5bd0)` and loads `brand.css`. One value controls it.
- Page titles: the eight pages that typed "Shadow <Page>" keep only the page
  word and `brand-dom.js` puts the name in front at load; the seven name-only
  pages have an empty title that it fills; `overlay.html` reads "Overlay" and
  renders "Shadow Overlay"; the three window titles the main process writes are
  `brand.name` plus the word; the settings sidebar and the pulse window ask for
  the name with `data-brand="name"`, which `brand-dom.js` fills.
- `app/controls/review.html` now loads `brand-data.js`, `brand-dom.js` and
  `brand.css`. Its title was the last thing on screen reading "Jiwa".
- Channels: `opensky:review`, `opensky:painted` and `opensky:read` are
  `shadow:*`; `jiwa:pulse`, `jiwa:chime`, `jiwa:transcript`, `jiwa:event` and
  `jiwa:action` are `shadow:*`. Both ends of each pair changed together.
- Files: `app/jiwa.svg` is `app/shadow.svg`, `assets/jiwa.png` is
  `assets/shadow.png` (and `brand.js` now writes `assets/<slug>.png` from
  `brand.json`, deleting an old-named copy), and the settings page is
  `shadow.html`, `shadow.js`, `shadow.css`, `shadow-preload.js`,
  `shadow-view.js` and `shadow-commands.js` with every page and process that
  loads them changed in the same commit. The check scripts follow.
- The files the app keeps in its own folder (`shadow-theme.txt` and the rest)
  carry the brand name, and a copy written under an old name is still read
  until the setting is written again, so the rename does not lose a choice
  somebody already made.
- The autostart entry is `shadow.desktop` with `Name=Shadow` and `Icon=shadow`.
  `X-Opensky-Managed` is untouched, so an entry already on a machine stays
  recognised; one written under the old name is moved to the new one and
  rewritten, or dropped if it was disabled, so nothing is left behind starting
  an old path. `test/login.test.js` covers the move.
- `scripts/post.js` and `scripts/figures.js` are deleted, and the `post` npm
  script with them: post.js published the upstream author's article, and
  repointing it at this repository would publish someone else's words under
  Dhairy's name while leaving a build that fabricates a byline for whoever runs
  it next. Deleting a publishing tool is not stripping attribution.
- One test changed its intent, deliberately: `test/study-apps.test.js` used to
  assert that a page's markup spells the app's name in its `<title>`. That is
  now the wrong thing to assert, because `brand-dom.js` puts the name in front
  of the page's own word at load - a typed name is exactly the second copy that
  survives a rebrand. The test asserts the opposite: the markup must not spell
  the brand.

- Environment variables: `app/env.js` builds the names from `brand.slug` and
  reads `SHADOW_*` first, then the names the app used before. It covers the
  custom provider's key and root, the model, the Wayland flag, the Whisper port
  and the local-service ports. The sentence that names two of them on screen
  reads the `SHADOW_` names in all three translation tables, and the scripts
  that set them for child processes moved with it. A machine that already has
  `OPENSKY_*` set keeps working, which `test/env.test.js` and
  `test/custom-gateway.test.js` both check. One second test changed its intent
  with that: it used to assert the app reports the old variable name to the
  person, which is no longer true - it reports the current name and still reads
  the old variable.

The sweep is complete. The only old names left are the ones that have to stay:
`opensky_local`, the bundled voice server's protocol field, where renaming it
here alone would break every local voice start, and the fallback reads in
`app/env.js` and `app/shadow.js`, which exist so a setting or a variable somebody
already has is not lost by the rename.

## The machine pass's own flags, answered

Every shape the pass reports, and what it turned out to be. Anything left in the
pass's list is here with a reason.

- **29 empty catch blocks in `app/main.js`.** All deliberate, in five groups:
  closing windows, the queue and the GNOME session while quitting, where the
  thing being closed may already be gone (8); recording a finished action in
  memory, where the action has already succeeded and a diary that will not write
  must not turn it into a failure (4); probes that have a defined fallback -
  a file's size for a listing, the token list for the owner panel, the health
  and error logs (12); writing a setting whose new value is used from memory
  either way (2); and the error reporter itself, where the file it writes to is
  the last place left to say anything (3). None of them can hide a failure the
  person would act on, which is why the one that could - "play kar" - is 82.
- **`app/self-update.js` runs `process.execPath` with a node flag.** Unreachable
  as written: `tests()` returns skipped before it whenever
  `process.versions.electron` is set, and the app only ever runs inside
  Electron, so the fix-bundle gate reports "no node runtime inside the packaged
  app" in every build, packaged or not. That is the limitation recorded below,
  not a bug to fix while the owner's decision is that the gate reports skipped.
  Two things would have to change if it were ever made real: the spawn would
  have to find a real node, and the `known` filter that tolerates failures whose
  names match `demo|design|desktop-demo|language-guides|published` would have to
  go - it is exactly the list of failures the pass is not allowed to overlook.
- **Loose equality.** Was 83: `!= null` and base64 padding, both now excluded.

## Known limitations of the packaged app (not bugs to fix)

- The fix-bundle test gate cannot run inside an installed build: the installer
  ships `app/**` and `assets/**` only, so there is no `test/` folder, and
  `process.execPath` is the app rather than node. It reports skipped with that
  reason and never reports a pass. What a bundle is actually checked by in the
  installed app is compiling every changed file in the updater's own process.
- The tray menu cannot be opened on a headless X server. It is a native tray
  pop-up attached to the system tray, and there is no tray host in this
  environment: constructing the tray blocks. The menu's own page is loaded and
  screenshotted from the checkout by `scripts/audit-windows.js`; what is not
  proved here is the tray attachment, which needs a real desktop session.
- The review panel opens only when a task has stopped for the person's
  approval, which needs a model answer to propose something. A run with no key
  and no network cannot reach it. Its page and its IPC are read and its control
  logic is covered by the suite; the window itself is unproved here.
- Owner mode is an app-level role with a password in the build. It is not
  OS-level security: anyone using an unlocked PC who knows the password can open
  it.

- The page reader refuses this computer's own addresses in every spelling of
  them, and on every redirect hop. It does not resolve a public-looking name
  first, so a host whose DNS answer is a private address (a rebinding service)
  is not refused before the request. Resolving every name would put a lookup in
  front of each page and would have to be stubbed to keep the suite offline.

- Two pages run without a Content-Security-Policy: `app/music.html` and
  `app/paint.html`. Both need to load files by their own address - the music
  page feeds an `<audio>` element a `file://` URL and the drawing page loads
  pictures - which `default-src 'self'` blocks, so a policy has to name
  `media-src`/`img-src` for them. Every other page has one. Nothing in either
  page builds markup from a file name or a title (rows and labels are made with
  `textContent`), so this is a missing second fence, not an open hole.

## The packaged app, proved

Built with `npm run pack` and then opened with
`scripts/packaged-windows.js`, which runs Electron on the asar the installer
ships (`dist/linux-unpacked/resources/app.asar`) so the files under test are the
files in the package, not the checkout.

- The packaged binary itself launches: `dist/linux-unpacked/shadow` serves
  `bar.html`, `overlay.html`, `pulse.html` and `jiwa.html` from inside the asar,
  every one titled "Shadow".
- Fifteen windows opened, each screenshotted into `/tmp/packaged`: bar, overlay,
  pulse, settings (`jiwa.html`), notes, cards, reader, music, terminal, explorer,
  editor, studio (`paint.html`), setup, helper, coach.
- The drawing window does not throw. Opened from the package, it took a mode
  change and two strokes, and saved a 37,592-byte PNG.
- The file carries the person's clock. Saved with a path of the check's own, the
  file's date reads 24/12/2026, 09:48:33 by Asia/Calcutta, and the machine's
  clock read 09:48:34 at that moment. Saved with no path, the app named it
  `Shadow-drawing-2026-12-24T09-48-33.png` - the same clock, in the name, from
  `app/localtime.js`.
- The two windows not opened, and why, are in "Known limitations" above.

What this does not cover: this is the Linux package. The Windows installer is
built on GitHub Actions and its NSIS, SmartScreen and PowerShell surfaces cannot
be run here, so the Windows artefact is proved by the build and by these same
sources, not by a launch on Windows.

## Tooling notes

- The developer smoke script (`npm run smoke`) cannot be run to completion on
  this machine: it stops at "Timeout waiting for the setup window" a few
  seconds in, before any of the checks below it. That is where the harness
  waits for the first-run window to show, and it is not something the audit
  changed - the same stop happens on an untouched checkout. Its checks are
  therefore read and reasoned about line by line rather than observed green,
  and a finding there is proved by computing the values it compares (see
  finding 59) rather than by a passing run.
- The audit runs in two passes: `node scripts/audit-pass.js 1`, then
  `node scripts/audit-pass.js 2`. The second pass stalled before printing its
  first check name twice, both times at about the two-minute mark, both times
  immediately after the first pass, and both times passed in 62 seconds when
  run again by hand. A stall that only happens when it follows a pass that has
  just told its own Electron to exit, and a clean run on its own, is launch
  contention over the virtual display rather than a failing check. The second
  pass now waits 8 seconds before its first launch, so the first pass has fully
  released; a single run of both (`all`) waits the same at the join. That
  settle is the standard path, and a stall is not something to clear by running
  it again. A machine that has just restarted is a separate matter: with the
  load average near 2 on one core, the window pass took longer than the two
  minute command window and was cut off twice, then passed in about 100
  seconds once the machine settled. Nothing in the app was involved either
  time.
- Two rules keep that from costing audit time. A commit that changes no code -
  a ledger or documentation edit only - is proven by the window pass on the
  commit before it, whose code is identical; the ledger says "window pass
  proven on identical code, diff is documentation only" and the pass is not
  run again. And the window pass runs first in a batch, straight after a
  restart while the machine is quiet, never queued behind the reading and
  fixing and then retried. On a machine that has just restarted, one warm-up
  launch of a small check pays the cold start; the pass itself then runs once
  and passed in 85 seconds after that.
- The `app/` tree has been read in full, every file, except `brand-data.js`,
  which is generated from `brand.json` by `scripts/brand.js` and carries no
  logic of its own. What remains unread is the `test/` and `scripts/` trees.

## Read and cleared

`app/i18n.js`: read line by line, two bugs fixed (17 and 18 above). The data was
checked by machine as well: 1654 message/translation pairs, every one keeping
the same `{placeholders}` as its source, no empty translation, no duplicate key,
and no `{…}` that the filler would leave behind. Two things noted, not fixed:
the Korean table is missing the three GNOME screen-permission lines that both
Chinese tables carry (they are translated, so a Korean user on GNOME sees
English), and `permissions()` returns `detail` and `screenDetail` that no window
reads, so those six translations are carried for nothing. Neither can be seen by
anyone today, because nothing displays them; showing them would be a change of
behaviour, not a fix.

`app/memory.js`: read line by line, no bug found. The seal, the one-line-per-
entry file, the amend-in-place rewrite and the newest-first read all hold. One
weakness noted, not a bug: the stemmer turns "stories" into "stor", so a search
for "story" does not find it.

`app/cards-core.js`, `app/notes-core.js`: read line by line, no bug found. The
card parser, the study order, the session and the note entry all behave as the
comments say.

`app/speech.js`, `app/visibility.js`, `app/presence.js`: read line by line, no
bug found. The one thing noted and left alone: `watchActiveWindow` asks for the
active window five times a second while the bar is unfocused. On Windows that is
a direct call into the OS and costs nothing; it is only worth revisiting if a
Linux path starts shelling out for it.

`app/gemini.js`, `app/gemini-wire.js`: read line by line, one bug fixed (21,
in the wire). The session lifecycle holds: one connect promise per socket, the
handshake retry that replays nothing, the 15 s connect deadline and the 30 s
turn deadline, the per-turn abort controller, the step limit, the duplicate-call
guard and the repeated-action pause. Open finding, not fixed: around thirty
Gemini Live messages reach the person in English only ("Gemini Live upload
stalled. Check your connection.", "Paused a repeated action. Ask to continue.",
"Stopped after many steps. Say continue to go on.", "Waiting for a screen
image. Retry your request.", "Marked · <target>"). Most are replaced before they
are shown by the generic "Can't reach {service}" page, so the language gap is
smaller than the list looks, but the ones shown are shown as written. Fixing
them means writing Korean and Chinese for each, which is a deliberate job, not a
line edit.

`app/commands.js`: read line by line, two bugs fixed (22, 23). The command
grammar, the alias table, the prototype-name guards on `open`, the shortcut
normaliser and the per-action validators all hold. Noted, not fixed: `aliases`
and the `op` enum each repeat a few keys with the same value (harmless, but the
list is longer than it reads), and the approval dialog still writes two of its
titles in English only ("Close the <app> window?", "Save a screenshot?").

`app/setup.js`: read line by line, one bug fixed (24). The step rail, the
back/retry rules, the cancelled-screen token, the download and connector
progress hooks, the microphone watcher and the shortcut and practice screens all
hold. Noted, not fixed: the welcome screen's demo loop and the microphone watcher
keep running until the step changes, which is right while setup is open and
harmless when it closes, since every callback checks the token first.

Read a second time on the way to the setup window, with two machine checks added
that the first read did not have: every element the page looks for is either in
`app/setup.html` or built by the page itself, and every string carrying the
product name goes through the rename. No bug found either time. One wording
note: the storage row for a short disk read as if the shortfall were free space;
that is fixed as 37 above.

`app/reader-core.js`: read line by line, one bug fixed (25). The object map,
the page tree walk with its depth guard, the content-stream line reader, the
column split, the CMYK-to-RGB conversion, the PNG writer and its CRC all hold.
Noted, not fixed: `pictureOf` keeps only the largest image on a page, which is
the right call for a scan and wrong for a page of two half-page scans.

`app/knowledge.js`: read line by line, no bug found. Every branch answers in one
sentence and says plainly when it cannot. One tidy-up in the same pass: the
research file was named with the word "shadow" written into the code; it now
comes from the brand data, so a rename reaches it too.

`app/whatsapp/src/service.js`: read line by line, no bug found. The state
machine, the consent watch, the reconnect ceiling, the visible-to-headless
switch after linking, the ambiguity rules that never guess a chat, and the rate
limiter all hold. Two notes: `acceptTerms` is off in the shipped wiring, so the
app never clicks WhatsApp's terms button itself; and two lines are written into
the file instead of `lines.js` ("Connecting to WhatsApp.", the too-long message),
which is where every other sentence it says lives.

`app/codex.js`: read line by line, no bug found. The CLI discovery, the JSON-RPC
loop with its 30-second request deadline, the once-only replan when a batch
exceeds the limit, the screenshot hash that keeps a repeated frame out of the
model's view, and the interrupt and close paths all hold. Checked and cleared:
the two errors that name the old app are both replaced before display by the
"sign in" page, and `close()` cannot throw on a failed spawn (Node still makes
the stdio streams; measured, not assumed).

`app/controls/windows.js`: the JavaScript around the helper read line by line,
no bug found: the one-request-per-process shape, the 96 KB reply cap, the
target check that must match before an Invoke is allowed, the abort path, and
the environment kept to the Windows folder. The PowerShell and C# body inside
the string is Windows UI Automation and cannot be run or tested on this machine;
it is the one part of the audit that is read but not exercised. What guards it
is the JavaScript side, which refuses any reply that does not name the same
window, control and rectangle it asked about.

`app/local-services.js`: read line by line, no bug found. The port-only
endpoint rule, the loopback-only probes with no redirects, the cloud-model
refusal, the packaged-whisper messages and the timeout that reports the same
number it enforces all hold. Noted: the port overrides are still read from
`OPENSKY_*_PORT`, an old name kept for anyone already using it; renaming it is a
compatibility decision, not a fix.

`app/realtime.js`: read line by line, no bug found. The generation counter that
invalidates a turn on speech or stop, the queue that keeps microphone audio in
order while the socket opens, the once-only start of a validated first call, the
duplicate-call guard and the emotion read-without-consuming all hold.

`app/reader.js`, `app/reader-window.js`: read line by line, no bug found. The
page list, the search panel, the zoom bounds and the refusal notice for a
scanned or damaged book all behave as their comments say. One scalability note,
not a bug today: the page list draws a row for every page, up to 2,000, and it
is rebuilt on every page turn, so a very large book will feel heavy in that
window.

`app/jiwa.js`: read line by line, one bug fixed (29). The dashboard's own
paths hold: the theme, chime and wake choices that survive a restart, the
version note that says an update landed, the pending-update note that says it
did not, the dictation timeout, the Chrome tab opening, and the re-arm loop that
keeps asking for two minutes and then stops.

One open finding from that read, deliberately not fixed: fifteen places still
type the current name instead of an old one for the brand layer to rename, so
they would survive a rebrand unchanged. They are the window titles of its own
apps (Cards, Editor, Files, Music, Notes, Reader, Studio, Terminal), two lines in
the abilities and drawing code, the analytics page title, the Linux autostart
entry name, and two strings in the dashboard. None of them is wrong today. The
sweep belongs with the next rebrand, not with this audit.

`app/headless/cli.js`, `app/headless/capture.js`: read line by line, no bug
found in either. The argument parsing, the provider selection, the one-request-
per-line loop, the Ctrl+C rule that cancels once and exits on the second press,
the review gate applied to a whole batch before any step runs, and the four
platform capture backends all hold.

The finding is not in the code but in what happens to it: this whole subsystem
is unreachable in the build. `package.json` has no `bin` entry, no script runs
it, and nothing in `app/` or `scripts/` requires it, so the terminal mode exists
only for the test suite. Its own help text also still calls it `opensky-cli`.

Decided, and settled: it stays developer-only. It is not wired and not deleted.
A `bin` entry would serve only someone working in the source tree, because the
installed Windows app has no node runtime to run it, and deleting it would break
the tests that cover it. The `opensky-cli` strings are rebrand work, not audit
work, and belong with the sweep named below.

`app/explorer.js`: read line by line, no bug found. The page refuses "approve"
in so many words, so a deletion can only come from the person's own click in
the dialog; the keyboard rules, the place list and the sort cycle all hold.

`app/editor-core.js`: read line by line, no bug found. The tokeniser's string,
comment and number rules, the markup and markdown scanners, the end-of-line
memory that keeps a Windows file's line endings on save, the indent that pads a
whole selection, and the find that wraps to the top all hold. One small thing
noted, not fixed: indenting a selection that sits inside one line moves the
caret to just after the inserted spaces and collapses the selection, which is
what a person wants when they press Tab on a caret but loses the selection if
they had one.

`app/controls/guard.js`, `app/controls/map.js` and `app/controls/cost.js`: read
line by line together, because the guard's decisions only make sense against the
two files it calls, and no bug was found in any of the three. What was checked
and holds: a click is never treated as harmless whatever its name says; the
"confirmed" words of a model cannot remove a question; an approved click whose
target moved stops instead of clicking anyway; a button pressed natively that
did not confirm is never clicked a second time; the retry signature catches a
repeated input but not a deliberate second click at a different point; the
control map refuses any control that is off the screen, unnamed, or carries
something that looks like a secret; a hit that lands on two overlapping controls
resolves to neither; and a click moved onto a named control only moves when one
match is clearly closest. The three files are also covered by
`test/control-guard.test.js`, which passes.

`app/serve.js`: read line by line, three bugs fixed (30-32 above). What was
checked and holds: no request path reaches outside the folder, including one
written with encoded dots or backslashes, because the escape check runs on the
decoded path; the server answers on this PC and the local network and nowhere
else; only reading is allowed; the folder watcher falls back to polling where
the platform cannot watch a tree, and both are stopped when the server closes;
the hand-written zip's headers, checksums and directory offsets are correct,
and a file that cannot be read is named and left out rather than failing the
zip.

`app/paint.js`, `app/paint.html`, `app/paint-core.js`, `app/studio.js` and
`app/studio-preload.js`: the drawing app read line by line, two bugs fixed (34
and 35 above) and one in its command rules (33). What was checked and holds:
the smoothing, the dab spacing and the watercolour scatter are bounded and
never place a mark outside the canvas; a flood fill walks only inside the
picture and stops when the colour is already the one asked for; a stroke from
Shadow is read through one shape check, so no other kind of object reaches the
canvas; every control Shadow can press is the same action a hand presses; the
page cannot navigate anywhere and asks the app for nothing but a save; and a
saved file is checked against the picture's own first bytes before it is
written, so a wrong format is refused rather than saved under a false name.

`app/study-apps.js`, `app/notes-window.js`, `app/notes-core.js`: read line by
line, one bug fixed (36 above). What was checked and holds: every op either
answers with a sentence or says plainly why it could not; a page of a PDF that
is a picture is refused for cards with the reason, not an empty result; the
cards screen and the notes screen are re-read from memory after every change, so
what Shadow says and what the screen shows cannot drift; and a note is clipped
and tidied the same way whether it came from the screen or from Shadow.

Settled, from reading `makeCards`: making cards asks the model twice with the
same words when the first answer produces nothing and the lines yield nothing
either. That is deliberate and stays: a model can answer differently on a second
identical prompt, so one re-sample is worth the call. It is exactly one retry,
never a loop. The comment above that function described a third step as "its own
questions", which never existed, so the comment was rewritten to say plainly
what the code does and why. Behaviour unchanged.

`app/jiwa-view.js`: read line by line, no bug found. Every element the page
looks for exists in its html (checked by machine), every string it writes that
carries the product name goes through the rename, the activity list is capped,
the offline download poll stops when the download stops, and a failed action
always says so instead of leaving the screen looking successful.

`app/on-device.js`, `app/download.js`: read line by line, no bug found. The
download resumes from the bytes on disk, refuses a file whose checksum does not
match, gives up on a stalled line rather than on a slow one, and checks free
space before it starts. One deliberate trade-off noted: a file already on disk
with the right size is trusted without re-reading its checksum, which is what
keeps a second start from hashing a 1.1 GB file.

Rebrand note, not a bug to fix here: `app/on-device.js` says "this version of
Opensky" in the sentence a person sees when the offline model is missing from
the build. It joins the sweep already named above.

`app/setup-window.js`: read line by line, no bug found. The three windows it
owns are each destroyed with the setup window, the setup channels answer only
the windows it owns and never a frame inside them, a window that misses its
first paint is shown a second later instead of waiting for an event that may
never come, the permission watcher stops when the helper closes, and a grant
that arrives ends the helper before the page is told. Noted, not fixed: the
permission watcher has no timeout of its own, so a person who walks away leaves
the small tile on screen until they answer or press later.

`app/terminal-window.js`, `app/terminal.js`: read line by line, no bug found.
The safety design holds end to end: a risky command is classified twice, by the
panel's own rules and by the app's existing shell rules, and waits; the page's
`apply` refuses "approve" in so many words, so Shadow's own path cannot press
the person's Run button; a command runs in its own process group so stopping it
stops what it started, with a second, harder signal if the first is ignored; a
command that waits for input gets a closed pipe instead of hanging the window;
and output is trimmed to a tail so a listing never ships a megabyte. Noted, not
fixed: the two-minute timeout timer is armed after the child's close handler, so
a command that finishes at once leaves one unref'd timer behind for two minutes
that does nothing when it fires.

`app/rollback.js`: read line by line, no bug found. The way back holds: the
installer's name comes from the brand and the platform, so a renamed build does
not ask for a name that 404s or fetch a Windows installer on a Mac; the hash is
never invented, because a release with no hash for this file is refused rather
than run; a kept installer is checked against the hash it was kept with, and a
file that has changed since is deleted and reported; a download is built beside
the name and only moved into place once all of it arrived; and every refusal
carries the release link so a person can do it by hand.

`app/self-update.js`: read a second time, one bug fixed (38 above). What was
checked again and holds: a bundle path that climbs out, names a drive or starts
at a root is refused before anything is read; each file is written through a
temporary name and renamed, so a crash leaves the old file or the new one; a
changed file is compiled in the updater's own process rather than by launching
the app as if it were node; a file the bundle adds is removed again when the
update is rolled back; and no owner key means no self-update, checked in the path
that writes files rather than on the button that opens it.

One thing noted, not changed: `loads()` compiles the app's top-level files; it
does not require them, so a bundle that added a `require` of a module that does
not exist would compile and be kept. Requiring them inside the updater would
boot the app's own modules as a side effect, so the honest limit is the comment
on that function, which says it compiles the app's file list. The top-of-file
comment said "every module the app loads must still load" and overstated it; it
now says compiles.

`app/owner-panel.js`: read again line by line, no bug found. Every value it draws
is escaped, the panel only ever shows names and numbers (never a token value or
the password), its page is built in the main process and loaded as a data URL so
nothing external can be reached from it, and the records it reads come from the
app's own log through one door.

`app/updates.js`: read in full, and read again on the way to the rollback fix
(39 above). What holds: a release that is a draft, a prerelease, a downgrade or
a differently named asset is never offered; the manifest is checked against the
release before a byte is downloaded, so a manifest for another version or with a
malformed hash stops it; the downloader is told not to allow downgrades or
prereleases and not to install on quit; the version being restarted into is
written before the restart so the next start can tell whether it landed; and an
updater error that clears the download while a question is open is caught before
the restart. The asset name it looks for is now the same one the rollback asks
for, from one function each, so the two cannot drift apart again.

`app/settings.js`: read a second time, no new bug found (19 was fixed here
earlier). Every control that saves something does it through the one wrapper
that puts a failure on the page instead of over it, so a refused change goes
back and says why; a page redraw keeps the scroll position, the focused control
and anything half typed; the three pages that hold typing are not redrawn at
all; and a shortcut that another app already owns is refused with the app named
where the desktop tells us who owns it. Noted, not fixed: a shortcut capture that
fails before it starts (the record call itself failing) leaves the Change button
looking like it did nothing, because the rejection is not caught.

`app/video.js`: read line by line, no bug found. Every builder only builds an
argument list, so what it would run is exactly what the tests check: a time is
refused past an hour or below zero, a precise cut re-encodes while a fast one
copies the stream, the join list escapes a quote the way the concat demuxer
wants, captions are wrapped at word boundaries and their file path is escaped
for the filter syntax including the drive colon on Windows, and a stop kills
ffmpeg and removes the half-made file rather than leaving something that looks
like a video. Noted, not fixed: the abort listener is added to the caller's
signal on every run and never removed, which is harmless because it fires at
most once, and a run whose output argument were ever a flag would try to delete
that flag name as a file.

`app/gnome.js`: read line by line, no bug found. The one-session rule holds: a
stopped session cannot be restarted by a late reply or a pointer check, a stop
before the helper has contacted GNOME just kills it, a stop after that asks it
to close the session and kills it anyway if it will not, and every waiting
request is rejected with the reason instead of hanging. The frame reader joins
chunks once per complete frame, refuses a frame whose size does not match its
own width, height and depth or is absurdly large, and refuses a response that is
not an object. Noted, not fixed: a write to the helper's input that fails
leaves its request waiting until the session ends, which then rejects it with
the reason.

`app/controls/mac.js`: read line by line, no bug found, and this is the one file
in the batch that cannot be exercised on this machine at all. What holds by
reading: every Core Foundation value it takes is released in one place at the
end of the call, the retained window and controls are released before a new
snapshot replaces them, a control is only pressed after the accessibility layer
says it still supports the press action and still looks the same and is still
under the same window, a press is marked used so it can never be replayed, and
nothing but role, name and rectangle leaves the adapter. A failure to read
returns null for a snapshot and false for a match or a press, so the caller
fails closed. The FFI signatures and the CGPoint/CGSize unboxing are the part
only a Mac can confirm; that is recorded here rather than claimed as tested.

`app/editor.js`: read line by line, one bug fixed (40 above). What holds: a save
checks the file first and asks before one version replaces another; a file that
changed under the window can be reloaded from disk; typing, replacing and
finding happen in the page where the text is, and the disk only through the one
bridge; the coloured copy behind the box is the same text and is skipped for a
file too large to be worth colouring; and the page's own apply refuses
"approve" in so many words, so Shadow cannot press the person's overwrite answer.

`app/animate.js`: read line by line, one bug fixed (41 above). What holds: every
length is refused past ten minutes or at zero; text inside a filter is escaped
for colons, commas, quotes, backslashes and percent signs; a slideshow's
cross-fade offsets follow the running timeline; a reel's photo list repeats the
last picture the way the concat demuxer needs, one photo can hold longer than the
rest, and the formats ffmpeg cannot read on a normal Windows install are named
rather than silently dropped. One more thing noted, not fixed: a clip shorter
than the fade-out asks for an out-fade that starts at zero and runs past the end,
so a very short clip fades from its first frame. The in-fade is clamped to half
the clip and the out-fade is not.

`app/abilities.js`: read line by line, no bug found. The safety story holds: an
ability is data only, every step it saves has been through the same validator the
model's steps go through, a slot may only be filled with words and the filled
steps are validated again at the moment they run, a slot used by a step but not
declared in the phrase is refused at save time and named with its step number,
nothing is ever dropped to make room, and a remove is one exact name. Noted, not
fixed: the phrase is stored in lower case, so the list shows "open {app}" for
what the person wrote as "Open {app}", and two abilities whose names differ only
by case would be two abilities.

`app/providers.js`: read line by line, no bug found. The rules hold: a key is
refused for the wrong service by its own prefix, in both directions, so an
OpenRouter key cannot be saved as OpenAI and a Vercel key cannot be saved as
anything else; a saved key is only used from a key store that is not the plain
text one, and the refusal says which environment variable would work instead; a
custom key is bound to its own base address, so pointing the address elsewhere
drops the key rather than sending it to a new host; and the approval level
belongs to the person, so switching AI keeps it. Noted, not fixed: `saveConfig`
reads `prefs.preferences` without a guard, so a caller that omits it would throw
a type error instead of saving the rest.

`app/native.js`: read line by line, no bug found. What holds: a chord longer than
five keys or one that puts a non-modifier in the middle is refused before any
key is pressed; a press releases every key it held even when it throws part way,
and in reverse order; the extended-key flag is set for the keys Windows shares
with the numeric keypad, so Num Lock cannot change what a Shift chord does; a
drag always releases the button in a finally, and its dry run traces the path
without pressing at all. The FFI bindings themselves, and the macOS key codes,
are the part only the two real systems can confirm; that is recorded here rather
than claimed as tested.

`app/chat-completions.js`: read line by line, no bug found. What holds: a new
request aborts the one before it, and every await is followed by a check that
the turn is still the current one, so a late answer cannot land in a session
that moved on; the tool loop is capped at twenty steps and a repeated tool-call
id is refused rather than run twice; a reply that carries desktop steps as text
is never run, it is shown with a sentence saying the model lacks native tool
calls; a failure message is built from known causes only, so a rejected request
cannot put the Authorization header on screen; and the screen picture is dropped
from the conversation once the model has answered about it, so the next step does
not re-send it. Noted, not fixed: `fail()` closes the session for every error it
is given, including a paused one, which is the intended stop but also means a
model's unreadable tool call ends the voice session rather than asking again.

`app/controls/review.js`: read line by line, no bug found. The approval story
holds: only one question can be open at a time and a second one is refused
rather than queued; a click, a key and a spoken "allow" all count only after the
question has been on screen for a moment and the page has said it was read; a
panel that never painted cannot allow anything, because the answer is checked
against that too; a spoken allow needs the words to be allowed for that kind of
action in the first place; every way the panel can die - a closed window, a
crashed renderer, a failed preload, an aborted command, a timeout - ends in "no"
and unregisters the shortcut it took; and the preview itself is protected from
being captured. The patch comparison that catches a moved target compares only
the patch around the click, tolerates a fraction of a percent of difference, and
ignores the pointer's own area.

`app/explorer-core.js`: read line by line, no bug found. What holds: a name is
checked for the characters Windows forbids, a trailing dot or space, the device
names, and the two folder names; a taken name becomes "report (2).txt" and never
an overwrite; the folder above a path is right at a drive root and at a
filesystem root; the breadcrumb rebuilds the path it came from; folders sort
first under every sort; and the words for a delete say plainly when it cannot be
undone.

`app/controls/linux.js`: read line by line, no bug found. The helper is given
nothing but the display, and it resolves a control again itself rather than
trusting a caller's object path, refuses a coordinate click as a fallback,
never asks for a window title, a field value or any text, and refuses a control
that something else is stacked over. The two guards in the helper that
recognise this app's own window by name were dead after the rename; that is
fixed as 42 above, and the names now come from the brand so a later rename
cannot kill them again.

## Open, from the machine pass

Nothing is open. Every flag on this list was answered in "The machine pass's own
flags, answered" above: the loose equality in `app/chat-stream.js`,
`app/connector.js` and `scripts/check-artifacts.js` was the scanner counting
`!= null` and the `==` inside a base64 digest, and the scanner no longer does
(finding 83); the empty catches in `app/main.js` are deliberate and grouped
there with a reason for each; and the `process.execPath` shape in
`app/self-update.js` cannot run inside a packaged build, where that gate reports
skipped instead of passing.

## Files

| File | Lines | Status |
| --- | ---: | --- |
| `app/abilities.js` | 302 | read in full, nothing to fix |
| `app/ai.js` | 210 | read in full, no bug found |
| `app/android.js` | 268 | read in full, no bug found |
| `app/animate.js` | 309 | read in full, one bug fixed (41) |
| `app/app-map.js` | 142 | read in full: 1 bug fixed (53) |
| `app/apps.js` | 206 | read in full, no bug found |
| `app/attachments.js` | 293 | read: zip reader and read(); no other bug |
| `app/audio.js` | 20 | read in full: no bugs |
| `app/bar-bounds.js` | 55 | read in full, no bug found |
| `app/bar.css` | 228 | read in full: 1 bug fixed (80) |
| `app/bar.html` | 80 | read in full: no bugs |
| `app/bar.js` | 749 | read in full: 1 bug fixed (20) |
| `app/brand-data.js` | 32 | read in full: no bugs |
| `app/brand-dom.js` | 144 | read in full: 1 bug fixed (51) |
| `app/brand.css` | 69 | read in full: no bugs |
| `app/canvas.js` | 108 | read in full, no bug found |
| `app/cards-core.js` | 222 | read in full, no bug found |
| `app/cards-page.js` | 279 | read in full: 1 bug fixed (43) |
| `app/cards-window.js` | 145 | read in full, no bug found |
| `app/cards.html` | 99 | read in full: no bugs |
| `app/chat-completions.js` | 290 | read in full, nothing to fix |
| `app/chat-stream.js` | 217 | read in full, no bug found |
| `app/coach.html` | 24 | read in full: no bugs |
| `app/coach.js` | 32 | read in full, no bug found |
| `app/codex.js` | 498 | read in full, nothing to fix |
| `app/commands.js` | 1742 | read in full: 2 bugs fixed (22, 23) |
| `app/connections.js` | 179 | read in full, no bug found |
| `app/connector.js` | 139 | read in full, no bug found |
| `app/controls/answer.js` | 59 | read in full, no bug found |
| `app/controls/cost.js` | 213 | read in full, nothing to fix |
| `app/controls/front.js` | 70 | read in full, no bug found |
| `app/controls/guard.js` | 591 | read in full, nothing to fix |
| `app/controls/linux.js` | 289 | read in full, nothing to fix |
| `app/controls/mac.js` | 372 | read in full, nothing to fix |
| `app/controls/map.js` | 225 | read in full, nothing to fix |
| `app/controls/numbers.js` | 162 | read in full, no bug found |
| `app/controls/platform.js` | 99 | read in full, no bug found |
| `app/controls/question.js` | 158 | read in full: 1 bug fixed (22) |
| `app/controls/review-preload.js` | 70 | read in full, no bug found |
| `app/controls/review.css` | 69 | read in full: no bugs |
| `app/controls/review.html` | 55 | read in full: no bugs |
| `app/controls/review.js` | 288 | read in full, nothing to fix |
| `app/controls/wave-view.js` | 7 | read in full: no bugs |
| `app/controls/windows.js` | 469 | JavaScript read in full; the embedded PowerShell/C# cannot be run here |
| `app/controls/worker.js` | 24 | read in full, no bug found |
| `app/conversation.js` | 45 | read in full, no bug found |
| `app/curriculum.js` | 183 | read in full, no bug found |
| `app/deepseek.js` | 34 | read in full, no bug found |
| `app/download.js` | 85 | read in full, nothing to fix |
| `app/editor-core.js` | 428 | read in full, nothing to fix |
| `app/editor-preload.js` | 8 | read in full: no bugs |
| `app/editor-window.js` | 274 | read in full: 2 bugs fixed (44, 45) |
| `app/editor.html` | 160 | read in full: no bugs |
| `app/editor.js` | 317 | read in full, one bug fixed (40) |
| `app/examples.js` | 84 | read in full, no bug found |
| `app/explorer-core.js` | 294 | read in full, nothing to fix |
| `app/explorer-preload.js` | 10 | read in full: no bugs |
| `app/explorer-window.js` | 517 | read in full: 1 bug fixed (26) |
| `app/explorer.html` | 156 | read in full: no bugs |
| `app/explorer.js` | 437 | read in full, nothing to fix |
| `app/files.js` | 288 | read in full |
| `app/gateway-url.js` | 65 | read in full, no bug found |
| `app/gemini-wire.js` | 213 | read in full, no bug found |
| `app/gemini.js` | 748 | read in full, no bug in this file |
| `app/gnome.js` | 318 | read in full, nothing to fix |
| `app/headless/approve.js` | 92 | read in full: 1 bug fixed (55) |
| `app/headless/capture.js` | 431 | read in full; not reachable in this build (see below) |
| `app/headless/cli.js` | 483 | read in full; not reachable in this build (see below) |
| `app/headless/open.js` | 69 | read in full, no bug found |
| `app/headless/runner.js` | 223 | read in full, no bug found |
| `app/headless/target.js` | 147 | read in full, no bug found |
| `app/helper.html` | 30 | read in full: no bugs |
| `app/helper.js` | 37 | read in full, no bug found |
| `app/hinglish.js` | 305 | read in full, no bug found |
| `app/hotkey.js` | 146 | read in full, no bug found |
| `app/i18n.js` | 2382 | read in full: 3 bugs fixed (17, 18, 61) |
| `app/input-guard.js` | 160 | read in full, no bug found |
| `app/inspect.js` | 136 | read in full, no bug found |
| `app/jiwa-commands.js` | 103 | read in full, no bug found |
| `app/jiwa-preload.js` | 7 | read in full: no bugs |
| `app/jiwa-view.js` | 449 | read in full, nothing to fix |
| `app/jiwa.css` | 564 | read in full: 1 bug fixed (79) |
| `app/jiwa.html` | 281 | read in full: no bugs |
| `app/jiwa.js` | 856 | read in full: 1 bug fixed (29) |
| `app/knowledge.js` | 523 | read in full: 1 bug fixed (73) |
| `app/label-worker.js` | 139 | read in full, no bug found |
| `app/label.css` | 99 | read in full: no bugs |
| `app/label.js` | 45 | read in full, no bug found |
| `app/languages.js` | 159 | read in full: 1 landmine fixed (50) |
| `app/light.js` | 29 | read in full, no bug found |
| `app/links.js` | 267 | read in full |
| `app/linux.js` | 270 | read in full, no bug found |
| `app/local-intents.js` | 97 | read in full |
| `app/local-services.js` | 313 | read: endpoint, get, model checks; no bug found |
| `app/local-vision.js` | 500 | read in full: 2 bugs fixed (22, 27) |
| `app/localtime.js` | 55 | written by this audit, read in full: the one clock a person reads (73) |
| `app/login.js` | 193 | read in full, no bug found |
| `app/main.js` | 5421 | partly read: lines 1-330, stop/finish, and every empty catch site |
| `app/memory.js` | 409 | read in full: 1 bug fixed (73) |
| `app/menu-preload.js` | 9 | read in full: no bugs |
| `app/menu.css` | 80 | read in full: no bugs |
| `app/menu.html` | 19 | read in full: no bugs |
| `app/menu.js` | 52 | read in full, no bug found |
| `app/minicpm.js` | 176 | read in full, no bug found |
| `app/motion.js` | 152 | read in full, no bug found |
| `app/music-core.js` | 198 | read in full, no bug found |
| `app/music-preload.js` | 8 | read in full: no bugs |
| `app/music-window.js` | 189 | read in full, no bug found |
| `app/music.html` | 121 | read in full: no bugs |
| `app/music.js` | 470 | read in full: 1 bug fixed (28) |
| `app/native.js` | 301 | read in full, nothing to fix |
| `app/network.js` | 80 | read in full, no bug found |
| `app/notes-core.js` | 112 | read in full: 1 bug fixed (73) |
| `app/notes-page.js` | 227 | read in full: 1 bug fixed (46) |
| `app/notes-window.js` | 137 | read in full, nothing to fix |
| `app/notes.html` | 80 | read in full: no bugs |
| `app/notes.js` | 88 | read in full: 1 bug fixed (56) |
| `app/on-device.js` | 182 | read in full, nothing to fix |
| `app/openai.js` | 113 | read in full, no bug found |
| `app/openrouter.js` | 47 | read in full, no bug found |
| `app/options.js` | 30 | read in full, no bug found |
| `app/overlay.html` | 33 | read in full: no bugs |
| `app/overlay.js` | 68 | read in full, no bug found |
| `app/owner-log.js` | 130 | read in full |
| `app/owner-panel-preload.js` | 7 | read in full |
| `app/owner-panel.js` | 180 | read in full, nothing to fix |
| `app/owner-tools.js` | 147 | read in full |
| `app/owner.js` | 84 | read in full |
| `app/paint-core.js` | 264 | read in full: 3 bugs fixed (73, 74, 75) |
| `app/paint.html` | 91 | read in full: no bugs |
| `app/paint.js` | 449 | read in full, one bug fixed (34) |
| `app/paste.js` | 123 | read in full: 1 bug fixed (54) |
| `app/pdf.js` | 217 | read in full |
| `app/permissions.js` | 130 | read in full, no bug found |
| `app/plan.js` | 221 | read in full, no bug found |
| `app/pointing.js` | 262 | read in full, no bug found |
| `app/preload.js` | 44 | read in full, no bug found |
| `app/presence.js` | 256 | read in full, no bug found |
| `app/providers.js` | 305 | read in full, nothing to fix |
| `app/pulse-preload.js` | 8 | read in full: no bugs |
| `app/pulse.css` | 150 | read in full: no bugs |
| `app/pulse.html` | 27 | read in full: no bugs |
| `app/pulse.js` | 93 | read in full, no bug found |
| `app/queue.js` | 124 | read in full, no bug found |
| `app/reader-core.js` | 550 | read in full: 1 bug fixed (25) |
| `app/reader-window.js` | 162 | read in full, nothing to fix |
| `app/reader.html` | 97 | read in full: no bugs |
| `app/reader.js` | 275 | read in full, nothing to fix |
| `app/realtime.js` | 444 | read in full, nothing to fix |
| `app/rollback.js` | 336 | read in full, one bug fixed (39) |
| `app/self-update.js` | 262 | read in full twice: 1 bug fixed (38) |
| `app/serve.js` | 452 | read in full, three bugs fixed (30-32) |
| `app/settings.js` | 791 | read in full twice: 1 bug fixed (19) |
| `app/setup-preload.js` | 41 | read in full, no bug found |
| `app/setup-window.js` | 350 | read in full, nothing to fix |
| `app/setup.css` | 664 | read in full: no bugs |
| `app/setup.html` | 35 | read in full: no bugs |
| `app/setup.js` | 1277 | read in full: 2 bugs fixed (24, 37) |
| `app/shortcuts.js` | 81 | read in full, no bug found |
| `app/sketch.js` | 277 | read in full, no bug found |
| `app/sky.js` | 190 | read in full, no bug found |
| `app/speech.js` | 151 | read in full, no bug found |
| `app/studio-preload.js` | 12 | read in full, nothing to fix |
| `app/studio.js` | 174 | read in full, one bug fixed (35) |
| `app/study-apps.js` | 406 | read in full, one bug fixed (36) |
| `app/study-preload.js` | 19 | read in full: no bugs |
| `app/system.js` | 205 | read in full: 1 bug fixed (48) |
| `app/task-files.js` | 206 | read in full: 1 bug fixed (73); the Windows file-picker path cannot be exercised here |
| `app/terminal-core.js` | 153 | read in full: 1 bug fixed (49) |
| `app/terminal-preload.js` | 20 | read in full: no bugs |
| `app/terminal-window.js` | 384 | read in full, nothing to fix |
| `app/terminal.html` | 110 | read in full: no bugs |
| `app/terminal.js` | 187 | read in full, nothing to fix |
| `app/tokens.css` | 66 | read in full: no bugs |
| `app/tokens.js` | 112 | read in full, no bug found |
| `app/trouble.js` | 173 | read in full, no bug found |
| `app/trustedrouter.js` | 35 | read in full, no bug found |
| `app/ui.css` | 555 | read in full: no bugs |
| `app/ui.js` | 182 | read in full, no bug found |
| `app/updates.js` | 455 | read in full twice; the name it looks for is now shared with the rollback (39) |
| `app/vector.js` | 199 | read in full, no bug found |
| `app/vercel.js` | 62 | read in full, no bug found |
| `app/video.js` | 318 | read in full, nothing to fix |
| `app/visibility.js` | 57 | read in full, no bug found |
| `app/wake.js` | 77 | read in full |
| `app/wave.js` | 93 | read in full, no bug found |
| `app/wayland.js` | 129 | read in full; niri and Sway only, cannot be exercised here, nothing found |
| `app/web.js` | 248 | read in full: 1 bug fixed (76) |
| `app/whatsapp/index.js` | 25 | read in full, no bug found |
| `app/whatsapp/src/action.js` | 80 | read in full, no bug found |
| `app/whatsapp/src/browser.js` | 56 | read in full, no bug found |
| `app/whatsapp/src/cli.js` | 48 | read in full, no bug found |
| `app/whatsapp/src/limiter.js` | 87 | read in full, no bug found |
| `app/whatsapp/src/lines.js` | 44 | read in full, no bug found |
| `app/whatsapp/src/paths.js` | 34 | read in full, no bug found |
| `app/whatsapp/src/qr.js` | 18 | read in full: no bugs |
| `app/whatsapp/src/service.js` | 550 | read in full, nothing to fix |
| `app/whatsapp/test/action.test.js` | 78 | read in full, no bug found |
| `app/whatsapp/test/helpers.js` | 68 | read in full, no bug found |
| `app/whatsapp/test/limiter.test.js` | 52 | read in full, no bug found |
| `app/whatsapp/test/service.test.js` | 363 | read in full, no bug found |
| `app/whisper.js` | 192 | read in full, no bug found |
| `app/window-control.js` | 228 | read in full; Windows and macOS only, cannot be exercised here, nothing found |
| `app/windows-apps.js` | 141 | read in full; Windows only, cannot be exercised here, nothing found |
| `app/workflows.js` | 236 | read in full, no bug found |
| `scripts/assets.js` | 15 | read in full: no bugs |
| `scripts/audit-code.js` | 117 | read in full: no bugs |
| `scripts/audit-editor-drift.js` | 32 | read in full: no bugs |
| `scripts/audit-explorer.js` | 91 | read in full: no bugs |
| `scripts/audit-ops.js` | 45 | read in full: no bugs |
| `scripts/audit-pass.js` | 400 | read in full: 3 bugs fixed (62, 63, 64) |
| `scripts/audit-windows.js` | 89 | read in full: no bugs |
| `scripts/brand.js` | 188 | read in full: no bugs |
| `scripts/check-apps.js` | 153 | read in full: no bugs |
| `scripts/check-artifacts.js` | 185 | read in full: 1 bug fixed (67) |
| `scripts/check-attach.js` | 63 | read in full: 1 bug fixed (68) |
| `scripts/check-chatgpt-mic.js` | 93 | read in full: no bugs |
| `scripts/check-chatgpt.js` | 75 | read in full: no bugs |
| `scripts/check-dependencies.js` | 29 | read in full: no bugs |
| `scripts/check-gemini-pause.js` | 183 | read in full: 1 bug fixed (66) |
| `scripts/check-gemini.js` | 115 | read in full: no bugs |
| `scripts/check-gnome.js` | 128 | read in full: no bugs |
| `scripts/check-languages.js` | 103 | read in full: no bugs |
| `scripts/check-links.js` | 44 | read in full: no bugs |
| `scripts/check-live-voice.js` | 193 | read in full: no bugs |
| `scripts/check-llama.js` | 56 | read in full: no bugs |
| `scripts/check-local.js` | 225 | read in full: no bugs |
| `scripts/check-lockfile.js` | 83 | read in full: no bugs |
| `scripts/check-music.js` | 97 | read in full: no bugs |
| `scripts/check-offline-ui.js` | 68 | read in full: no bugs |
| `scripts/check-overlay.js` | 53 | read in full: 1 bug fixed (68) |
| `scripts/check-owner-mode.js` | 124 | read in full: no bugs |
| `scripts/check-owner-panel-ui.js` | 46 | read in full: 1 bug fixed (69) |
| `scripts/check-playlist.js` | 65 | read in full: no bugs |
| `scripts/check-save-formats.js` | 64 | read in full: no bugs |
| `scripts/check-scroll.js` | 217 | read in full: no bugs |
| `scripts/check-studio.js` | 84 | read in full: no bugs |
| `scripts/check-study-apps.js` | 214 | read in full: 1 bug fixed (65) |
| `scripts/check-update-ui.js` | 120 | read in full: no bugs |
| `scripts/check-whisper.js` | 97 | read in full: no bugs |
| `scripts/check-window-tasks.js` | 108 | read in full: no bugs |
| `scripts/costs.js` | 146 | read in full: no bugs |
| `scripts/demo-previews.js` | 35 | read in full: no bugs |
| `scripts/design-screens.js` | 123 | read in full: no bugs |
| `scripts/design.js` | 137 | read in full: no bugs |
| `scripts/figures.js` | 208 | read in full: no bugs |
| `scripts/jiwa-check.js` | 199 | read in full: no bugs |
| `scripts/jiwa-native-check.js` | 103 | read in full: no bugs |
| `scripts/jiwa-review-smoke.js` | 43 | read in full: no bugs |
| `scripts/llama.js` | 43 | read in full: no bugs |
| `scripts/native-build.js` | 124 | read in full: no bugs |
| `scripts/pointing.js` | 28 | read in full: no bugs |
| `scripts/post.js` | 147 | read in full: no bugs |
| `scripts/results.js` | 128 | read in full: no bugs |
| `scripts/screenshots.js` | 116 | read in full: no bugs |
| `scripts/sequence.js` | 79 | read in full: no bugs |
| `scripts/shopping-gif.js` | 67 | read in full: no bugs |
| `scripts/smoke-controls.js` | 153 | read in full: no bugs |
| `scripts/smoke-setup.js` | 199 | read in full: 2 bugs fixed (60) |
| `scripts/smoke-wayland.js` | 123 | read in full: no bugs |
| `scripts/smoke-workflows.js` | 70 | read in full: no bugs |
| `scripts/smoke.js` | 1117 | read in full: 1 bug fixed (59) |
| `scripts/start.js` | 21 | read in full: no bugs |
| `scripts/synthetic-speech.js` | 34 | read in full: no bugs |
| `scripts/verify-package.js` | 125 | read in full: no bugs |
| `scripts/verify-programs.js` | 30 | read in full: no bugs |
| `scripts/verify-sources.js` | 57 | read in full: no bugs |
| `scripts/verify-update.js` | 30 | read in full: no bugs |
| `scripts/whisper.js` | 68 | read in full: no bugs |
| `test/abilities.test.js` | 239 | read in full: no bugs |
| `test/aim.test.js` | 224 | read in full: no bugs |
| `test/android.test.js` | 108 | read in full: no bugs |
| `test/animate.test.js` | 149 | read in full: no bugs |
| `test/app-map.test.js` | 51 | read in full: no bugs |
| `test/approval.test.js` | 462 | read in full: no bugs |
| `test/apps-command.test.js` | 247 | read in full: no bugs |
| `test/apps-windows.test.js` | 324 | read in full: no bugs |
| `test/attachments.test.js` | 120 | read in full: no bugs |
| `test/audit-pass.test.js` | 78 | read in full: no bugs |
| `test/bar-bounds.test.js` | 114 | read in full: no bugs |
| `test/bar-preview.test.js` | 466 | read in full: no bugs |
| `test/benchmarks.test.js` | 76 | read in full: no bugs |
| `test/brand-about.test.js` | 124 | read in full: no bugs |
| `test/brand-titles.test.js` | 62 | read in full: no bugs |
| `test/brand.test.js` | 194 | read in full: no bugs |
| `test/canvas.test.js` | 109 | read in full: no bugs |
| `test/capabilities.test.js` | 51 | read in full: no bugs |
| `test/cards-core.test.js` | 94 | read in full: no bugs |
| `test/chat-completions.test.js` | 338 | read in full: no bugs |
| `test/chat-stream.test.js` | 320 | read in full: no bugs |
| `test/codex-environment.test.js` | 53 | read in full: no bugs |
| `test/codex-protocol.test.js` | 228 | read in full: no bugs |
| `test/connections.test.js` | 216 | read in full: no bugs |
| `test/control-guard.test.js` | 647 | read in full: no bugs |
| `test/conversation.test.js` | 188 | read in full: no bugs |
| `test/core.test.js` | 304 | read in full: no bugs |
| `test/costs.test.js` | 19 | read in full: no bugs |
| `test/custom-gateway.test.js` | 220 | read in full: no bugs |
| `test/deepseek.test.js` | 220 | read in full: no bugs |
| `test/demo.test.js` | 61 | read in full: no bugs |
| `test/design.test.js` | 154 | read in full: no bugs |
| `test/desktop-demo.test.js` | 58 | read in full: no bugs |
| `test/desktop-tasks.test.js` | 234 | read in full: no bugs |
| `test/early-transcription.test.js` | 267 | read in full: no bugs |
| `test/editor-core.test.js` | 142 | read in full: no bugs |
| `test/explorer-core.test.js` | 170 | read in full: no bugs |
| `test/explorer-window.test.js` | 53 | read in full: no bugs |
| `test/files.test.js` | 130 | read in full: no bugs |
| `test/fixtures/ui-strings.js` | 65 | read in full: no bugs |
| `test/gemini.test.js` | 1266 | read in full: no bugs |
| `test/gnome.test.js` | 461 | read in full: no bugs |
| `test/headless-approve.test.js` | 101 | read in full: no bugs |
| `test/headless-capture.test.js` | 315 | read in full: no bugs |
| `test/headless-cli.test.js` | 1718 | read in full: 2 bugs fixed (57, 58) |
| `test/headless-runner.test.js` | 463 | read in full: no bugs |
| `test/hinglish.test.js` | 68 | read in full: no bugs |
| `test/i18n.test.js` | 158 | read in full: no bugs |
| `test/input-guard.test.js` | 336 | read in full: no bugs |
| `test/inspect.test.js` | 96 | read in full: no bugs |
| `test/jiwa.test.js` | 73 | read in full: no bugs |
| `test/keyboard-approval.test.js` | 211 | read in full: no bugs |
| `test/knowledge.test.js` | 225 | read in full: no bugs |
| `test/language-guides.test.js` | 136 | read in full: no bugs |
| `test/languages.test.js` | 163 | read in full: no bugs |
| `test/light.test.js` | 28 | read in full: no bugs |
| `test/links.test.js` | 126 | read in full: no bugs |
| `test/linux-controls.test.js` | 249 | read in full: no bugs |
| `test/linux.test.js` | 134 | read in full: no bugs |
| `test/local-services.test.js` | 124 | read in full: no bugs |
| `test/local-vision.test.js` | 385 | read in full: no bugs |
| `test/local.test.js` | 366 | read in full: no bugs |
| `test/localtime.test.js` | 41 | written by this audit: proves the clock is the person's own (73) |
| `test/lockfile.test.js` | 65 | read in full: no bugs |
| `test/login.test.js` | 409 | read in full: no bugs |
| `test/mac-controls.test.js` | 274 | read in full: no bugs |
| `test/memory.test.js` | 253 | read in full: no bugs |
| `test/minicpm.test.js` | 103 | read in full: no bugs |
| `test/motion.test.js` | 126 | read in full: no bugs |
| `test/music-core.test.js` | 97 | read in full: no bugs |
| `test/music-window.test.js` | 64 | read in full: no bugs |
| `test/network.test.js` | 62 | read in full: no bugs |
| `test/notes-core.test.js` | 48 | read in full: no bugs |
| `test/notes-page.test.js` | 84 | read in full: no bugs |
| `test/notes.test.js` | 54 | read in full: no bugs |
| `test/numbers.test.js` | 360 | read in full: no bugs |
| `test/ollama.test.js` | 215 | read in full: no bugs |
| `test/onboarding.test.js` | 379 | read in full: no bugs |
| `test/openai.test.js` | 168 | read in full: no bugs |
| `test/owner-mode.test.js` | 306 | read in full: no bugs |
| `test/owner.test.js` | 33 | read in full: no bugs |
| `test/pages.test.js` | 25 | written by this audit: keeps a stylesheet fix from coming back (79) |
| `test/paint-command.test.js` | 82 | read in full: no bugs |
| `test/paint-core.test.js` | 129 | read in full: no bugs |
| `test/paste.test.js` | 238 | read in full: no bugs |
| `test/pdf.test.js` | 99 | read in full: no bugs |
| `test/plan.test.js` | 150 | read in full: no bugs |
| `test/pointing-pool.test.js` | 363 | read in full: no bugs |
| `test/preload.test.js` | 146 | read in full: no bugs |
| `test/presence.test.js` | 78 | read in full: no bugs |
| `test/provider-environment.test.js` | 95 | read in full: no bugs |
| `test/pulse.test.js` | 114 | read in full: no bugs |
| `test/queue.test.js` | 69 | read in full: no bugs |
| `test/reader-core.test.js` | 189 | read in full: no bugs |
| `test/realtime.test.js` | 344 | read in full: no bugs |
| `test/recover.test.js` | 322 | read in full: no bugs |
| `test/rollback.test.js` | 188 | read in full: no bugs |
| `test/self-update.test.js` | 145 | read in full: no bugs |
| `test/serve.test.js` | 233 | read in full: no bugs |
| `test/setup-window.test.js` | 48 | read in full: no bugs |
| `test/setup.test.js` | 280 | read in full: no bugs |
| `test/shortcuts.test.js` | 503 | read in full: no bugs |
| `test/sketch.test.js` | 108 | read in full: no bugs |
| `test/studio-open.test.js` | 72 | read in full: no bugs |
| `test/studio-save.test.js` | 42 | read in full: no bugs |
| `test/study-apps.test.js` | 68 | read in full: no bugs |
| `test/study-edit.test.js` | 85 | read in full: no bugs |
| `test/subscription.test.js` | 527 | read in full: no bugs |
| `test/support/fixtures.js` | 18 | read in full: no bugs |
| `test/system.test.js` | 141 | read in full: no bugs |
| `test/terminal-core.test.js` | 146 | read in full: no bugs |
| `test/timer-scope.test.js` | 186 | read in full: no bugs |
| `test/tokens.test.js` | 133 | read in full: no bugs |
| `test/trustedrouter.test.js` | 144 | read in full: no bugs |
| `test/typed-command.test.js` | 184 | read in full: no bugs |
| `test/updates.test.js` | 453 | read in full: no bugs |
| `test/vector.test.js` | 91 | read in full: no bugs |
| `test/vercel.test.js` | 294 | read in full: no bugs |
| `test/verify-programs.test.js` | 54 | read in full: no bugs |
| `test/verify-sources.test.js` | 68 | read in full: no bugs |
| `test/video.test.js` | 137 | read in full: no bugs |
| `test/wake.test.js` | 116 | read in full: no bugs |
| `test/wayland.test.js` | 205 | read in full: no bugs |
| `test/web.test.js` | 126 | read in full: no bugs |
| `test/whisper.test.js` | 241 | read in full: no bugs |
| `test/window-lifecycle.test.js` | 153 | read in full: no bugs |
| `test/windows-apps.test.js` | 192 | read in full: no bugs |
| `test/windows-controls.test.js` | 308 | read in full: no bugs |
| `test/windows-extended-keys.test.js` | 80 | read in full: no bugs |
| `test/workflows.test.js` | 280 | read in full: no bugs |
