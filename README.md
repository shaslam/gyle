# Gyle

A personal homebrew app: recipe design, brew tracking and brewing calculators.
It is a static web app with no build step and no server. Recipes live in this
repo as BeerJSON files, and every save is a git commit.

## Set up

1. Push this folder to a GitHub repo.
2. In the repo: **Settings → Pages → Deploy from a branch → `main` / root**.
   The app appears at `https://<you>.github.io/<repo>/`.
3. Create a token so the app can commit: GitHub **Settings → Developer settings →
   Fine-grained tokens → Generate new token**. Limit it to this one repo and give it
   **Contents: Read and write**. Nothing else.
4. Open the app, go to **Settings**, paste the token and press **Connect and sync**.
   On GitHub Pages the repo name is filled in for you.

The token is kept in that browser's local storage only. Repeat step 4 on each
device (phone, laptop). A public repo can be read without a token; a private repo
needs the token for reading too (and GitHub Pages on private repos needs a paid plan).

To run it locally instead: `python3 -m http.server` in this folder, then open
`http://localhost:8000`. It must be served over http; opening `index.html` as a
file does not work because the code uses JavaScript modules.

## Where your data lives

Settings → Storage offers three choices. Settings has four pages: Equipment, Water, Devices and Storage. The first three are lists of names. Press a name to see that entry and to change it. In all of them the browser keeps a working copy,
so the app works offline and nothing is lost mid-brew.

- **This device**: the browser only.
- **GitHub repo**: BeerJSON files in a repo, one commit per save (the steps above). The app
  code and the data can be different repos: host the app from a public repo and point
  Settings at a private one.
- **Gyle account**: a Supabase project with sign-in. Changes save by themselves a moment
  after you stop typing.

Switching from one to another copies what is on the device into the new place. Signing out
of a Gyle account clears the device copy.

### Setting up a Gyle account (Supabase)

1. Create a project at supabase.com.
2. In the project's **SQL Editor**, paste and run `supabase/setup.sql`. It creates one
   `documents` table with row-level security, so each person sees only their own rows.
3. Under **Authentication → URL Configuration**, set the Site URL to the address the app is
   served from (for example `https://<you>.github.io/<repo>/`). Sign-in links and
   GitHub/Google sign-in return there.
4. Optional: under **Authentication → Sign In / Providers**, switch on GitHub or Google. Each one
   needs a client ID and a secret from an OAuth app that you create at GitHub or in the
   Google Cloud console. Supabase shows the steps and the callback address beside each
   provider. The sign-in form shows a "Continue with" button only for a provider that is
   switched on. Email and password works without this.
5. Copy the project's URL and its publishable (or legacy "anon") key into `js/config.js`,
   or leave that file empty and type them into Settings on each device. Both are public
   values. Never use the secret or service-role key.
6. Open Gyle → Settings → Storage → Gyle account, and create your account.

On Supabase's free plan a project is paused after about a week without database activity.
`.github/workflows/supabase-keepalive.yml` writes a heartbeat every three days: add the
repository secrets `SUPABASE_URL` and `SUPABASE_KEY` to switch it on. If the project does
get paused, restore it from the Supabase dashboard; Gyle keeps working from the device copy
in the meantime.

## How saving works (GitHub repo)

- Edits are written to the browser straight away, so nothing is lost mid-brew.
- **Commit to repo** on a recipe or brew writes that one file as a commit.
  The chip in the header shows how many documents are waiting, and commits them all when tapped.
- On load the app pulls anything that changed in the repo. If the same recipe was edited
  on two devices, the later commit wins; the earlier version is still in git history.

## The sync light

The round light at the top right shows the state of your data:

- Green: everything is in sync.
- Flashing gold: Gyle is syncing.
- Steady gold: a change waits to be saved. A Gyle account saves it by itself a moment later.
- Red: the last sync failed. Press the light to read the reason and to try again.

Press the light at any time to sync now. A small popup says how it went. With a GitHub repo,
the light shows words when there are changes to commit, for example "2 to commit", and a
press makes the commit.

## What is in the repo

```
recipes/<id>.json   one BeerJSON 1.0 document per recipe
brews/<id>.json     one brew log each, with a snapshot of the recipe as brewed
photos/<id>.jpg     brew photos (timeline and pump clips)
settings.json       your equipment profiles (created the first time you commit them)
js/calc.js          all the brewing maths
js/data.js          styles, malts, hops and yeasts offered in the editor
js/beerjson.js      BeerJSON <-> the app's model
js/beerxml.js       BeerXML import and export
js/brewfather.js    Brewfather complete backup import
js/unzip.js         reads zip files (for the Brewfather backup)
js/store.js         local working copy and syncing
js/photos.js        brew photos: kept in the browser, saved to the repo or account
js/backend-git.js   storage backend: GitHub repo
js/backend-supabase.js  storage backend: Supabase account (sign-in + documents table)
js/config.js        Supabase project URL and public key
supabase/setup.sql  database setup for the Supabase backend
js/timer.js         brew-day timer, alerts and notifications
js/timer-sync.js    keeps the timer the same on every device of a Gyle account
js/sources.js       reading sources for automatic gravity readings (ThingSpeak)
js/library.js       the Library: reference recipes, read-only. The first, hand-made set
js/library-more.js  the larger second set, which loads when the Library opens
js/brewsheet.js     the brew sheet, as a web page and as a PDF
js/pdf.js           a small PDF writer for the brew sheet
fonts/              the web fonts, served from this site
js/app.js           the screens
sw.js               service worker, only so Android can show timer notifications
js/native.js        what the Android and iOS apps add to the page (nothing in a browser)
js/demo.js          the demo recipes and brew logs of the two apps
js/picker.js        Gyle's own popup for dropdown lists, used in the two apps
android/            the Android app: a small shell around these same web files
ios/                the iOS app: the same idea for iPhone and iPad
```

A few things BeerJSON has no field for are stored under `x_` keys in the recipe
files: first-wort / whirlpool hop use (`x_use`), whirlpool temperature (`x_temp`),
mash ratio (`x_mash_ratio`), the equipment profile id (`x_equipment`), and the version
fields (`x_family`, `x_version`, `x_version_note`, `x_based_on`). Other software ignores them.

## Brew queue

The recipe list is ordered as a brew queue by default: the top recipe is the one you plan
to brew next. Drag a row by its numbered handle (or focus the handle and use the arrow
keys) to reorder. The order is stored as `brewOrder` in `settings.json`.

Three icon buttons under the heading control the list. The magnifying glass opens a search
field. The funnel chooses which recipes to show. The two arrows choose the order: brew
queue, recently edited or name. A button turns gold when it is not at its usual setting.

Press and hold a recipe, or click it with the right mouse button, for a short menu: brew
it, open it, open its brew sheet, change its status or archive it.

Each recipe is **In planning**, **Ready to brew** or **Archived**. The stamp under the
recipe's name shows which. Press the stamp to change it. The file stores this as `x_status`. The queue lists ready recipes first,
then recipes in planning. You can drag rows only inside their own group. The first ready
recipe is the next brew. When a recipe changes status, it goes to the bottom of
its new group.

Archived recipes are not in the queue or in the brew picker. To see them, set Show to
Archived. To bring one back, press Restore on its row, or press the Archived stamp on the
recipe and choose another status. To archive many recipes at once, set Show to a status or type a
search, then press "Archive these".

On a touch screen, hold the handle for a moment before you drag. A finger that starts on a
handle and moves at once scrolls the page, so a scroll does not move a recipe by accident.

## Versions and new recipes

To change a recipe and keep its name, press **New version** under the recipe's name. The new version
starts as a copy and gets the next number. The old version stays as it was, so brews made
from it still show what you brewed. You can say what will change, and the note shows under
**Packaging & notes**.

The recipe list and the brew picker show only the newest version of each recipe. The
links under the recipe name (v1, v2, v3) open the other versions. An older version says
so at the top. If you delete the newest version, the one before it takes its place in
the brew queue.

To start a different beer from an existing one, press **Copy** under the recipe, or
**New recipe** on the recipe list and choose a recipe under "Start from". The new recipe
must have a name of its own: no two recipes can share a name, except the versions of one
recipe. Renaming a version renames all its versions, and an imported recipe whose name is
already in use gets a number added ("Best Bitter 2"). It starts as a copy at version 1 and links back to the
recipe it was based on.

## Library

The **Library** tab holds 228 reference recipes that breweries, maltsters, a homebrew shop and
brewing bodies published for brewers. You cannot change a library recipe. To brew one, open it and press
**Copy to my recipes**. The copy is an ordinary recipe: scale it to your equipment with
**Scale recipe to fit**, change it, and brew from it. The copy says which library recipe it
came from, and its notes hold the source, the figures of the source, and what Gyle filled in.

The list shows one heading for each brewery or source. Press a heading to open it. The search
looks through all of them.

| Source | Recipes |
|---|---|
| BrewDog, DIY Dog | 17, for example Punk IPA, Dead Pony Club, 5am Saint, Hazy Jane, Jet Black Heart |
| Avery Brewing, the beer pages of averybrewing.com | 7, for example White Rascal, Avery IPA, Ellie's Brown Ale, Maharaja |
| Sierra Nevada, sierranevada.com | Pale Ale |
| Crisp Malt, crispmalt.com | 29, most of them British styles: bitters, milds, porters, stouts, and some lagers |
| Castle Malting, castlemalting.com | 43, most of them Belgian styles |
| The Malt Miller, kit pages of themaltmiller.co.uk | 12: Russian River Blind Pig IPA, Elusive Oregon Trail and Endor, Fyne Ales Jarl, Oakham Green Devil IPA, Thornbridge Jaipur, Verdant Lightbulb and Sundialer, Sureshot Milson, Northern Monk Faith, a Hoegaarden clone, and a wheat beer by The Oyster Boys |
| American Homebrewers Association, free recipe pages | 119: four brewery recipes (Fuller's Chiswick Bitter, Ruddles Best Bitter, Bell's Two Hearted Ale, Left Hand Milk Stout) and 115 recipes by homebrewers, competition winners and clone recipes |

Everything is metric. Each library page shows two columns of numbers: what the source states
for the beer, and what Gyle works out from the ingredients. Bitterness and colour differ most.
Gyle counts no bitterness for hops added at 0 minutes, and its colour estimate reads pale.

No source gives everything that Gyle needs. **What Gyle filled in** on each page lists the
gaps: for example the alpha acid of the hops in DIY Dog, or grain weights where a brewery
gives percentages. Malt colours and potentials are typical values. Check them when you brew.

Crisp Malt and Castle Malting write their recipes for a brewery, for 1,630 and 100 litres.
Gyle scaled them to 20 litres at 72 % efficiency. A brewery gets more bitterness from its
hops than a homebrewer does, so add hops to the copy if you want the bitterness of the source.

The Malt Miller sells its recipes as kits. Its pages name the malts of a recipe but give no
weight for each one. In those twelve recipes the split between the malts is a guess by Gyle,
with typical shares for the style. It is not the malt bill of the brewery. The hop weights,
the mash, the yeast and the gravities are from the page. If you have the kit or the book
The Modern Homebrewer, put the true malt weights into your copy. Jaipur has one malt, so its
malt bill is the one on the page, but the weights of its four whole hops are a guess.

A script read the 115 association recipes from the pages. It kept a recipe only when it
understood every malt, hop and yeast line. It did not copy the descriptions and the brewing
directions of the pages, so open the link on the recipe before you brew. The association has
about 1,340 more recipes for members only. Those are not in Gyle.

A clone recipe is somebody's attempt to copy a beer. The Left Hand recipe and the clone
recipes of the association do not say that the brewery supplied them. DIY Dog is free to use
and share, but not for commercial use.

To add a recipe, add an entry to `js/library.js`. The comment at the top of that file gives
the rules.

## Starting a brew

Open a recipe and press **Brew this recipe**. The brew log keeps a snapshot of the recipe
as it is at that moment. To brew the same beer again, open an earlier brew log and press
**Brew again**. The new log uses the newest version of the recipe as it is now. If the
recipe was deleted, the new log uses the snapshot in the earlier log.

Under a recipe, **Export** asks for the format (BeerJSON or BeerXML) and saves the file.

## Brew days

The Brews page has a Brew days card with one row per year and one dot per brew, in the colour
of the beer. Gaps in brewing show as empty stretches. Above the chart are the number of brews,
the brews in the last 12 months, the longest gap and the time since the last brew. To read a
dot, hover over it or select it with the keyboard. Tap a dot to open its brew log.

## Brew sheets

**Brew sheet** on a recipe or a brew log opens a sheet for brew day: the targets,
every ingredient, the water, the steps for brew day and for after brew day with tick boxes, a plan-and-actual
table and space for notes. A recipe's sheet has blanks to fill in by hand. A brew log's
sheet fills in what you measured and ticked.

**Print** uses the browser's print dialog, which can also save a PDF. **Download PDF**
makes an A4 PDF file in the app itself. The PDF uses the standard Helvetica font, so
characters outside Western European text show as "?".

## Equipment profiles

**Settings → Equipment profiles** holds one profile per setup: batch size, efficiency,
boil-off, kettle and mash tun losses, grain absorption, mash ratio. Each recipe picks a
profile; new recipes start from the default. If a recipe's batch size or efficiency
differs from its profile, **Scale recipe to fit** rescales the ingredients to keep OG
and IBU. A brew log keeps a copy of the profile it was brewed on.

The page of a profile has a card **From your brews**. It compares the efficiency and the boil-off
of the profile with the last five brews on that equipment that measured them. If three or more
brews show a different number, press **Use** to put it in the profile. The number is the middle
value, so one odd brew does not change it. The brew log shows the same suggestion under
**Measurements**. Gyle never changes a profile by itself. Efficiency needs the OG and the litres into
the fermenter. Boil-off needs the pre-boil litres and the litres into the fermenter.

## Brew-day timer

Each brew log has a timer with one segment per mash step, one for the boil (with an
alert for every hop and kettle addition) and one per whirlpool stand. An alert beeps,
vibrates the phone, shows a banner in the app and, if you allow it, sends a browser
notification. The countdown survives a reload and keeps running while you use other
parts of the app. While the timer runs, the browser tab title shows the time left and the step.

If you use a Gyle account, the timer is the same on every device that is signed in. Start,
pause, or change the step on one device, and the others follow in about 5 seconds while Gyle
is open on them. The apps then set their own alerts. An app that is closed does not know about a
timer that you start, pause or change on another device until you open the app. Without an
account, the timer stays in one browser.

The steps of a brew log are in two cards: **Brew day**, which ends with the yeast pitch, and
**Fermentation**, which holds the fermentation steps and the dry hops. Press the
heading of the Timer card or of a step card to fold it away or to open it. A card folds by itself
when the status says its part of the brew is over, or when every step in it is ticked. A timer
that you started stays open.

Browsers stop web pages when the phone is locked, so alerts only fire while the app is
open: leave "Keep the screen on" ticked on brew day. On iPhone, notifications need the
app added to the Home Screen first (Share → Add to Home Screen).

The Android app and the iOS app do not have this limit. They show each alert as a
notification at the exact time, also when the app is closed or the phone is locked.

## Photos, timeline and pump clip

Each brew log has a Timeline card for photos and notes, grouped by brew day, day 1, day 2
and so on. Press **Add photos** to add pictures, several at once. On a phone, you can take
a picture or choose one from the gallery. A photo gets the time of its file, and you can
change the time. Press **Add note** for a note without a photo. Tap a photo to see it
full size.

A note, a caption or a time is saved when you press **Save**. Press **Edit** to change it later.
Brew notes, tasting notes and the notes of a recipe work the same way. If you leave the page
before you press **Save**, the text stays on that device as a draft and the editor is open when
you come back. A draft does not go to your account or repo. If you sign out, Gyle deletes the drafts.

A pump clip is the badge for the beer. It shows at the top of the page and in the lists, in
place of the pint. A recipe and a brew log can each have one.

- **On a recipe**: press **Add pump clip** under the recipe status. Every version of the
  recipe gets the same clip. Each brew of the recipe shows it, unless the brew has its own.
- **On a brew log**: press **Add pump clip** in the Timeline card, or press **Pin as the pump
  clip** under a timeline photo. Press **Use this pump clip for the recipe too** to give the
  recipe the same clip.

A recipe file that you export does not contain the picture.

Gyle makes each photo smaller before it keeps it, to at most 1600 pixels on the long side.
A photo is usually 150 to 400 kB. The photos are kept in the browser and saved with the brew:

- **This device**: in the browser only.
- **GitHub repo**: as `photos/<id>.jpg` in the repo. Each photo is one commit, made with the
  commit of its brew. A public repo makes the photos public. Keep your data in a private repo.
- **Gyle account**: in Supabase Storage, in a private `photos` bucket. Run
  `supabase/setup.sql` again to create the bucket. Until you do, the sync light is red and
  its popup says "Photos not saved yet".

Notes from a Brewfather backup arrive in the timeline. Some brews came in before the timeline
existed. If you open one of them, Gyle moves its dated notes into the timeline.

## Hop aroma

Every built-in hop has scores on eight aroma axes (in `js/data.js`), drawn as a spider
chart: a small one beside each hop in a recipe, a labelled one in the hop popup, and a
combined chart for the recipe that weights late, whirlpool and dry hop additions by weight.

## Water

**Settings → Water profiles** holds the mineral content of the water you brew with. Each
recipe has a Water card: pick your water and a target profile, enter salt additions or let
**Suggest salts** work them out, and compare source, treated and target ppm for each ion.
Salts are treated as dissolved in all the brewing water (mash plus sparge). The card also
estimates mash pH from the treated water and the grist, and suggests an acid dose (lactic or
phosphoric) for your target pH. It is a simple charge-balance estimate, good to about ±0.1. The water choice and salts are stored as `x_water`.

## Wireless hydrometer (iSpindel)

Gyle reads gravity from an iSpindel that posts to a ThingSpeak channel.

1. Go to **Settings → Devices** and press **Add device**. The page of the new device opens.
2. Enter a name, the channel ID and, for a private channel, the Read API key.
3. Press **Test**. Gyle shows the latest reading and which fields hold gravity and temperature.
4. On a brew log, choose the device on the Hydrometer card.

Gyle then fetches the readings from the brew date to the packaged date and keeps one per hour
in the brew log. While a brew is fermenting or conditioning, Gyle fetches new readings each
time you open it. It also says when gravity has held steady for two days. Plato readings are
converted to SG. `js/sources.js` is where other reading sources can be added.

The read key is kept in the browser and never saved to the repo or your account. Enter it
again on each phone or computer that you use. Gyle leaves out a reading that is more than
10 points above the lowest reading before it. That reading comes from after the iSpindel
left the beer.

The Hydrometer card draws the readings as two charts on one time scale: gravity, and
temperature below it. Your own readings show as dots. To read one hour, touch or hover
over a chart, or focus it and use the arrow keys.

## Importing

**Recipes → Import** takes BeerXML (`.xml`) and BeerJSON (`.json`), several files at once.

- BeerSmith: File → Export → BeerXML.
- Brewfather: open a recipe → Export → BeerXML.
- Brewfather, everything at once: in Brewfather, make a complete backup, then import the zip file.

A Brewfather complete backup brings in these items:

- every recipe, with hopstands as whirlpool additions at the hopstand temperature
- the water salts and acid from Brewfather's water calculator, in each recipe's Water card
- every batch as a brew log, with its notes, OG, volume, rating and iSpindel or Tilt readings
- your equipment profiles, and the water profiles that you made or that a recipe uses

The recipes from a backup arrive archived, so they do not fill the brew queue. Restore
the ones that you plan to brew. Gyle leaves out the inventory, the device settings, the calendar and Brewfather's recipe
version history. Brewfather's version copies are the same as the recipe in every backup
checked so far. If you import a newer backup later, Gyle adds only what is new. It does
not change a recipe or a brew log that came from an earlier import.

Brewfather gives IBU to hops added at 0 minutes, because they stay in hot wort after
the boil. Gyle gives them none, so those recipes show fewer IBU in Gyle. To count them,
change those hops to whirlpool.

## Calculations

- OG: points per pound per gallon with brewhouse efficiency into the fermenter. Sugars and extracts are not scaled by efficiency.
- FG: OG × average yeast attenuation. ABV: (OG − FG) × 131.25.
- IBU: Tinseth on post-boil volume and average boil gravity. Pellets +10%, first wort +10%,
  mash hops 20%, whirlpool scaled by temperature (Malowicki), dry hops 0.
- Colour: Morey, over the wort volume at the end of the boil. Gyle uses the SRM number of
  each malt as its Lovibond value, as Brewfather and BeerSmith do. Gyle stores and shows colour in EBC.
- Water: mash water = grain × ratio; sparge makes up the pre-boil volume after grain absorption.

Everything is metric (litres, kg, g, °C, EBC). Style ranges are BJCP 2021 and the
ingredient values in `js/data.js` are typical figures: edit that file to match what you buy.

## Android app

The folder `android/` holds an Android app with the same screens as the website. The app
packs the web files into itself and shows them in a WebView. A WebView is the Android
part that draws web pages inside an app. The app has every feature of the website, with
these differences:

- The app keeps your data in a Gyle account (Supabase) only. It has no GitHub repo choice.
  It uses the project in `js/config.js`.
- When you are not signed in, the app opens on a welcome screen with two choices: sign in
  (or create an account), or open the demo.
- The demo has four example recipes and four brew logs. A gold strip under the header marks
  every screen of the demo. The demo stays on the phone. When you sign in, the app removes
  the demo, so the examples never get into your account.
- Timer alerts are Android notifications. They arrive when the app is closed or the phone is locked.
- Exports and the brew sheet PDF go to the Downloads folder of the phone.
- **Add photos** offers the camera and the photo picker.
- The app looks for changes in your account each time you come back to it.
- A dropdown list opens a Gyle popup, not Android's own list. The Back button closes a popup.

The app needs Android 10 or later.

### Build and install

You need a JDK (version 17 or later) and the Android SDK with platform 36.

1. Create the file `android/local.properties` with one line: `sdk.dir=/path/to/your/Android/Sdk`.
2. Connect the phone by USB, with USB debugging on.
3. In `android/`, run `./gradlew installDebug`.

Without a USB connection, run `./gradlew assembleDebug` instead. Then copy
`android/app/build/outputs/apk/debug/app-debug.apk` to the phone and open it there.

The build copies `index.html`, `css/`, `js/`, `fonts/` and the example recipe into the app.
The app does not change when the website changes. After a change to the web files, build
and install the app again.

Android installs an update only over an app that has the same signing key. A debug build
uses the key that the Android tools made on your computer (`~/.android/debug.keystore`). If
you build on a second computer, copy that file to it, or uninstall the app before you
install the new build.

For a release build with your own key, create `android/keystore.properties` with the lines
`storeFile=`, `storePassword=`, `keyAlias=` and `keyPassword=`. Then run
`./gradlew assembleRelease`. Git ignores this file and all key files. Never commit a key to
a public repo.

### Sign-in links

In Supabase, open **Authentication → URL Configuration** and add `gyle://auth` to the
Redirect URLs. Then the links in confirmation and password-reset emails open the app, and
GitHub or Google sign-in returns to the app.

Without this entry, Supabase sends those links to the Site URL, which is the website. You
can then confirm the address or set the new password on the website, and sign in to the
app with your email and password. Sign-in with email and password does not need this entry.

### What is in `android/`

```
app/build.gradle                 the build, and the list of web files that go into the app
app/src/main/AndroidManifest.xml permissions, the gyle://auth link, backups off
.../gyle/MainActivity.java       the one screen: serves the web files to the page, file chooser and camera, sign-in links, Back
.../gyle/Bridge.java             what the page can ask the app to do (the page calls it GyleNative)
.../gyle/Alarms.java             timer alerts while the app is closed
.../gyle/AlarmReceiver.java      runs when an alarm is due, and after a restart of the phone
.../gyle/CameraFiles.java        gives the camera app a file to write a photo into
```

The app has no libraries. `js/native.js` is the page's side of the same list of functions.

## iOS app

The folder `ios/` holds an app for iPhone and iPad with the same screens as the website.
It works like the Android app: it packs the web files into itself and shows them in a web
view. It has every feature of the website, with these differences:

- The app keeps your data in a Gyle account (Supabase) only. It has no GitHub repo choice.
  It uses the project in `js/config.js`.
- It has the same welcome screen and demo as the Android app.
- Timer alerts are iOS notifications. They arrive when the app is closed or the phone is locked.
- iOS has no shared Downloads folder. An export opens the share sheet, where **Save to Files**
  keeps the file. The brew sheet PDF opens in a viewer that can also print and share it.
- **Add photos** offers the camera, the photo library and the Files app.
- The app looks for changes in your account each time you come back to it.
- A dropdown list opens a Gyle popup, not the iOS list. A swipe from the left edge of the
  screen goes back.

The app needs iOS 16.4 or later.

This app was written on a computer that cannot build iOS apps. The Swift code compiles on
GitHub (Xcode 26.6), and the page's side passes its tests in WebKit, the engine that iOS
uses. Nobody ran the app on a simulator or a phone yet, so expect some faults on the first run.

### Build and install

You need a Mac with Xcode 16 or later, and an Apple ID.

1. Open `ios/Gyle.xcodeproj` in Xcode.
2. Select the target **Gyle**, open **Signing & Capabilities** and choose your team.
3. Connect the iPhone and choose it as the place to run the app.
4. Press **Run**.

The first time, the iPhone asks you to turn on Developer Mode (**Settings → Privacy &
Security**) and to trust your developer certificate (**Settings → General → VPN & Device
Management**).

With a free Apple ID, the app stops after 7 days. Then press **Run** again. Your data is
safe, because it is in your Gyle account. With the paid Apple Developer Program, the app
works for a year and you can send it to a phone through TestFlight.

Xcode writes your team ID into `project.pbxproj`. You do not need to commit that change.

The build runs `ios/copy-web-files.sh`, which copies `index.html`, `css/`, `js/`, `fonts/`
and the example recipe into the app. The app does not change when the website changes.
After a change to the web files, build and install the app again.

Without a Mac, you can still find out if the Swift code compiles. The workflow
`.github/workflows/ios-build.yml` builds the app on GitHub for the iPhone simulator after
each push that changes a file under `ios/`. It cannot put the app on a phone.

### Sign-in links

The iOS app uses the same link as the Android app. Add `gyle://auth` to the Redirect URLs
in Supabase one time, as the Android section describes. That entry serves the two apps.

### Timer alerts

An alert is a normal iOS notification with the standard sound. iOS plays no sound when the
phone is in silent mode, and a Focus can hide the notification. To let alerts through a
Focus, add the capability **Time Sensitive Notifications** to the target in Xcode. The code
already marks each alert as time sensitive.

### What is in `ios/`

```
Gyle.xcodeproj/        the Xcode project. It takes in every file in Gyle/ by itself
Info.plist             the gyle://auth link, the camera question, screen directions
copy-web-files.sh      copies the web files into the app on every build
bridge.js              gives the page its GyleNative object, and sends each call to the app
Gyle/App.swift         the start of the app and its one window
Gyle/WebScreen.swift   the one screen: the web view, sign-in links, links to Safari
Gyle/WebFiles.swift    serves the packed web files to the page
Gyle/Bridge.swift      what the page can ask the app to do: files, print, screen on
Gyle/Alerts.swift      timer alerts while the app is closed
Gyle/Assets.xcassets/  the app icon and the colour of the start screen
```

The app has no libraries.

## Tests

```
node tests/calc.test.mjs           # brewing maths, BeerJSON round trip, water and mash pH
python3 tests/browser/native.py    # the web files as the Android app runs them, with a stand-in for the app
python3 tests/browser/ios.py       # the web files as the iOS app runs them, in WebKit, with a stand-in for the app
node tests/android/device.mjs      # the Android app on an emulator, against a simulated Supabase
```

The header of each file in `tests/browser/` and `tests/android/` lists what it needs.
