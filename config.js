// Site settings. This is the only file you need to touch to go live.
window.BASECAMP = {
  // Paste the Web app URL from Apps Script here (Deploy → Manage deployments).
  // While it's empty the site runs in preview mode: the form works but nothing is saved.
  scriptUrl: "https://script.google.com/macros/s/AKfycbyOJoG_4vmwYaqGJYd-olDNO0lKBHFDwhtpc6POZPOxHFqUrq77yXPR9ycnDfs4_glwDA/exec",

  // First and last day of the trip (YYYY-MM-DD). Keep in sync with Code.gs.
  tripStart: "2027-07-01",
  tripEnd: "2027-07-06",

  // Choices parents see under "What would help?" when they add kids to their RSVP.
  kidHelp: [
    "Pack ’n play or crib",
    "High chair or booster",
    "Kid-friendly meals",
    "Tent spot near the toilets",
    "Quiet spot for early bedtimes",
    "A break (kid swap)",
  ],
};
