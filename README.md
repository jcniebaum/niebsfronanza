# Niebsfronanza, Second Edition

An RSVP site for a multi-day trip to Cascade Meadows Camp (July 1–6, 2027). Guests pick the nights they're staying, say who's coming, where they're leaving from, and whether they need a ride or can give one. Parents also share their kids' ages and what would help. Responses go to a Google Sheet that only you can see. The site itself is hosted for free on GitHub Pages.

```
index.html          RSVP page
info.html           Info page (the site, accommodations, meals, getting there, rides, bringing kiddos, questions)
images/             Photos for the RSVP page
styles.css          Look and feel
app.js              Page behavior
config.js           Settings: your Google Sheet link, trip dates, the "What would help?" choices for parents
apps-script/Code.gs The Google Sheet side (pasted into Apps Script, not used by GitHub)
```

Setup takes about 20 minutes. Until step 1 is done, the site runs in **preview mode**: the form works, but nothing is saved.

---

## 1. Connect a Google Sheet

1. Go to [sheets.new](https://sheets.new) and name the sheet something like **Niebsfronanza RSVPs**.
2. Open **Extensions → Apps Script**. Delete the starter code, paste in everything from `apps-script/Code.gs`, and click **Save**.
3. In the toolbar's function menu, pick **setup** and click **Run**. Google will ask for permission:
   **Review permissions** → choose your account → **Advanced** → **Go to (your project)** → **Allow**.
   The "Google hasn't verified this app" warning appears for every personal script. This one only touches this one spreadsheet.
4. Click **Deploy → New deployment**. Click the gear next to "Select type" and choose **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone** (not "Anyone with a Google account")

   Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.
5. Paste that URL into `config.js`:
   ```js
   scriptUrl: "https://script.google.com/macros/s/XXXXXXXX/exec",
   ```

To check that it works, open the URL in your browser. You should see `{"ok":true,"message":"Niebsfronanza RSVPs are being collected."}`.

Back in the sheet you'll now have four tabs:

| Tab | What's in it |
|---|---|
| **RSVPs** | One row per reply. Columns at the end show headcount for each night, so you can total them. |
| **Nights** | How many people are staying each night (coming, maybe, and how many are kids), with names. |
| **Rides** | Everyone grouped by where they're leaving from (Portland, Seattle, or other), then drivers with open seats and people who need a ride, with their nights and phone numbers. |
| **Kids** | Every family bringing kids: nights, ages, what would help and notes. Below that, a count of each request (how many families want a pack 'n play, and so on). |

Nights, Rides and Kids are rebuilt after every RSVP, so don't edit them by hand. You *can* edit rows on the RSVPs tab. The other tabs catch up on the next RSVP, or right away if you run `setup` again.

## 2. Put the site on GitHub Pages

1. Create a new **public** repository on GitHub, for example `basecamp`. (Pages is free for public repos. Private repos need a paid plan.)
2. Click **Add file → Upload files**, drag in all the files plus the `images` and `apps-script` folders, and commit.
3. Go to **Settings → Pages**. Under "Build and deployment", set Source to **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute or two the site is live at `https://YOUR-USERNAME.github.io/basecamp/`. That's the link to email out.

When you change a file later (edit it on github.com or upload a new copy), the site updates within a minute or two.

## 3. Fill in your details

Placeholders are highlighted with a yellow dashed underline on the page. In the HTML they look like this:

```html
<span class="tbd">Campground name</span>
```

Replace the whole `<span …>…</span>` with your text. Search both `index.html` and `info.html` for `class="tbd"` to find any that are left.

Contact info appears in two places: the two lines at the bottom of the RSVP page, and the "Have More Questions?" section at the end of `info.html`.

### Photos

The photo under the header is `images/niebs-crew.jpg`. To add more:

1. Put the photos in the `images` folder. Photos straight off a phone are large, so shrink them to about 1600 pixels wide first so the page loads quickly.
2. In `index.html`, find the line that starts `<img src="images/niebs-crew.jpg"` and add a line like this under it for each new photo:
   ```html
   <img src="images/your-photo.jpg" alt="Short description of the photo">
   ```
3. One photo fills the width. Two or three sit side by side on a computer and stack on phones.

If the trip dates change, update them in three places: `config.js` (`tripStart`, `tripEnd`), `Code.gs` (`TRIP_START`, `TRIP_END`), and the date line on the sign in `index.html`.

To change the choices parents see under "What would help?", edit the `kidHelp` list in `config.js`.

## Changing the Google script later

If you edit the code in Apps Script, you have to publish a new version:
**Deploy → Manage deployments → pencil icon → Version: New version → Deploy.**
The URL stays the same. Don't use "New deployment" for this. That creates a new URL, and you'd have to update `config.js`.

## Privacy

- Guests never see each other's answers. The site only sends RSVPs to the sheet and never reads anything back.
- Anyone with the link can RSVP. Because RSVPs are matched by email, someone who knows a guest's email could overwrite that guest's reply. That's normal for a party RSVP. The sheet records when each reply was first sent and last updated.
- A hidden field stops most spam bots.

## Troubleshooting

**"Couldn't reach the RSVP sheet" when submitting.**
Check that the URL in `config.js` ends in `/exec` and that the deployment's access is set to **Anyone**.

**I changed Code.gs but nothing changed.**
Publish a new version (see above).

**The Nights, Rides or Kids tab looks out of date after I edited the RSVPs tab by hand.**
Run `setup` again from the Apps Script editor. It rebuilds those tabs without touching your RSVPs.
