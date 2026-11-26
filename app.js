/* Niebsfronanza, Second Edition: page logic for the RSVP page. */
(function () {
  "use strict";

  var C = window.BASECAMP || {};
  var LIVE = !!(C.scriptUrl && /^https?:\/\//.test(C.scriptUrl));
  var STORE_KEY = "basecamp-rsvp-v3";

  // ---------- small helpers ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    if (text != null) n.textContent = text;
    return n;
  }
  function load(key) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* storage unavailable */ }
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); }

  function buildDays(start, end) {
    var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var a = String(start || "2027-07-01").split("-").map(Number);
    var b = String(end || "2027-07-06").split("-").map(Number);
    var t = Date.UTC(a[0], a[1] - 1, a[2]);
    var stop = Date.UTC(b[0], b[1] - 1, b[2]);
    var out = [];
    while (t <= stop && out.length < 31) {
      var d = new Date(t);
      out.push({
        key: d.toISOString().slice(0, 10),
        wd: WD[d.getUTCDay()],
        md: MO[d.getUTCMonth()] + " " + d.getUTCDate(),
        label: WD[d.getUTCDay()] + " " + MO[d.getUTCMonth()] + " " + d.getUTCDate(),
      });
      t += 86400000;
    }
    return out;
  }

  // Each night is named by the date it starts on. The last day of the trip is the day everyone heads home.
  var DAYS = buildDays(C.tripStart, C.tripEnd);
  var NIGHTS = DAYS.length > 1 ? DAYS.slice(0, -1) : DAYS;
  var KID_HELP = Array.isArray(C.kidHelp) ? C.kidHelp : [];
  document.documentElement.style.setProperty("--nights", NIGHTS.length);

  // =====================================================================
  // RSVP form
  // =====================================================================
  var form = $("rsvp-form");
  var chosen = []; // indexes into NIGHTS

  function initForm() {
    if (!form) return;
    if (!LIVE) $("preview-notice").hidden = false;

    // Night picker
    var pickEl = $("pick");
    NIGHTS.forEach(function (d, i) {
      var b = el("button", { type: "button", "aria-label": "Night of " + d.label, "aria-pressed": "false" });
      b.appendChild(el("span", { class: "wd" }, d.wd));
      b.appendChild(el("span", { class: "dt" }, d.md));
      b.addEventListener("click", function () { toggleNight(i); });
      pickEl.appendChild(b);
    });

    // "What would help?" chips for parents
    var helpBox = $("kid-help");
    KID_HELP.forEach(function (h, i) {
      var lab = el("label", { class: "tile" });
      lab.appendChild(el("input", { type: "checkbox", value: h, id: "kidhelp-" + i, name: "kidHelp" }));
      lab.appendChild(el("span", { class: "tile-body" }, h));
      helpBox.appendChild(lab);
    });

    // Steppers
    form.addEventListener("click", function (e) {
      var b = e.target.closest("[data-step]");
      if (!b) return;
      var input = $(b.getAttribute("data-for"));
      var v = (parseInt(input.value, 10) || 0) + Number(b.getAttribute("data-step"));
      v = Math.max(Number(input.min || 0), Math.min(Number(input.max || 99), v));
      input.value = v;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    form.addEventListener("change", function (e) { onFormChange(e); refreshErrors(); });
    form.addEventListener("input", function (e) {
      if (e.target.getAttribute("aria-invalid") === "true") e.target.removeAttribute("aria-invalid");
      if (e.target.id === "adults" || e.target.id === "kids") { seatsDefault(); onFormChange(); }
      refreshErrors();
    });
    form.addEventListener("submit", onSubmit);
    $("edit").addEventListener("click", function () {
      $("done").hidden = true;
      form.hidden = false;
      $("register").scrollIntoView({ block: "start" });
      $("name").focus({ preventScroll: true });
    });

    var prior = load(STORE_KEY);
    if (prior) {
      fillForm(prior);
      showDone(prior, { returning: true });
    }
    syncNights();
    onFormChange();
  }

  function toggleNight(i) {
    var at = chosen.indexOf(i);
    if (at >= 0) chosen.splice(at, 1); else chosen.push(i);
    chosen.sort(function (a, b) { return a - b; });
    syncNights();
    refreshErrors();
  }

  // "3 nights: arrive Fri Jul 2, head home Mon Jul 5" when the nights are in a row; otherwise a list.
  function nightsSummary(idx) {
    if (!idx.length) return "";
    var inRow = idx[idx.length - 1] - idx[0] === idx.length - 1;
    if (inRow) {
      return plural(idx.length, "night") + ": arrive " + NIGHTS[idx[0]].label + ", head home " + DAYS[idx[idx.length - 1] + 1].label;
    }
    return plural(idx.length, "night") + ": " + idx.map(function (i) { return NIGHTS[i].label; }).join(", ");
  }

  function syncNights() {
    var buttons = $("pick").children;
    for (var i = 0; i < buttons.length; i++) {
      var on = chosen.indexOf(i) >= 0;
      buttons[i].classList.toggle("is-on", on);
      buttons[i].setAttribute("aria-pressed", String(on));
    }
    var note = $("range-note");
    note.textContent = "";
    if (!chosen.length) note.appendChild(el("span", { class: "hint" }, "No nights picked yet."));
    else note.textContent = nightsSummary(chosen);
  }

  var seatsTouched = false;
  function seatsDefault() {
    if (seatsTouched) return;
    var n = (parseInt($("adults").value, 10) || 0) + (parseInt($("kids").value, 10) || 0);
    $("seatsNeeded").value = Math.max(1, Math.min(12, n));
  }

  function radioValue(name) {
    var r = form.querySelector('input[name="' + name + '"]:checked');
    return r ? r.value : "";
  }

  function onFormChange(e) {
    if (e && e.target && e.target.id === "seatsNeeded") seatsTouched = true;
    var no = radioValue("status") === "no";
    $("coming-only").hidden = no;
    $("notes-legend").textContent = no ? "Leave a note" : "Anything else";
    var travel = radioValue("travel");
    $("panel-room").hidden = travel !== "driving-room";
    $("panel-need").hidden = travel !== "need-ride";
    $("panel-kids").hidden = !(parseInt($("kids").value, 10) > 0);
    var other = radioValue("from") === "other";
    $("from-other-field").hidden = !other;
    if (e && e.target && e.target.id === "from-other" && other) $("fromOther").focus();
    if (radioValue("status")) $("fs-status").querySelectorAll("input").forEach(function (i) { i.removeAttribute("aria-invalid"); });
    if (radioValue("from")) $("fs-from").querySelectorAll('input[type="radio"]').forEach(function (i) { i.removeAttribute("aria-invalid"); });
  }

  function leavingFrom() {
    var v = radioValue("from");
    return v === "other" ? $("fromOther").value.trim() : v;
  }

  function collect() {
    var checked = function (name) {
      return Array.prototype.map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), function (i) { return i.value; });
    };
    var kids = parseInt($("kids").value, 10) || 0;
    return {
      name: $("name").value.trim(),
      email: $("email").value.trim(),
      phone: $("phone").value.trim(),
      status: radioValue("status"),
      nights: chosen.map(function (i) { return NIGHTS[i].key; }),
      adults: parseInt($("adults").value, 10) || 0,
      kids: kids,
      groupNames: $("groupNames").value.trim(),
      kidAges: kids ? $("kidAges").value.trim() : "",
      kidHelp: kids ? checked("kidHelp") : [],
      kidNotes: kids ? $("kidNotes").value.trim() : "",
      fromChoice: radioValue("from"),
      leavingFrom: leavingFrom(),
      travel: radioValue("travel") || "unsure",
      seatsOffered: parseInt($("seatsOffered").value, 10) || 0,
      seatsNeeded: parseInt($("seatsNeeded").value, 10) || 0,
      notes: $("notes").value.trim(),
      website: $("website").value,
    };
  }

  function validate(d) {
    var problems = [];
    function bad(id, msg) { problems.push({ id: id, msg: msg }); var f = $(id); if (f) f.setAttribute("aria-invalid", "true"); }
    if (!d.name) bad("name", "Add your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) bad("email", "Add an email address, like sam@example.com.");
    if (!d.status) bad("status-yes", "Choose whether you can make it.");
    if (d.status && d.status !== "no") {
      if (!d.nights.length) problems.push({ id: "pick", msg: "Tap at least one night you’ll be staying." });
      if (d.adults + d.kids < 1) bad("adults", "Add at least one person to your group.");
      if (!d.fromChoice) bad("from-portland", "Choose where you’re leaving from.");
      else if (d.fromChoice === "other" && !d.leavingFrom) bad("fromOther", "Type the city or town you’re leaving from.");
    }
    return problems;
  }

  function showError(problems, message) {
    var box = $("form-error");
    box.textContent = "";
    if (message) box.textContent = message;
    if (problems && problems.length) {
      box.appendChild(document.createTextNode("A few things to fix:"));
      var ul = el("ul");
      problems.forEach(function (p) { ul.appendChild(el("li", null, p.msg)); });
      box.appendChild(ul);
    }
    box.hidden = false;
  }

  // Once errors are showing, keep the list current as people fix things.
  var showingProblems = false;
  function refreshErrors() {
    if (!showingProblems) return;
    var problems = validate(collect());
    if (problems.length) showError(problems);
    else { $("form-error").hidden = true; showingProblems = false; }
  }

  function onSubmit(e) {
    e.preventDefault();
    $("form-error").hidden = true;
    var data = collect();
    var problems = validate(data);
    if (problems.length) {
      showError(problems);
      showingProblems = true;
      var first = $(problems[0].id);
      if (first) {
        if (problems[0].id === "pick") first.querySelector("button").focus();
        else first.focus();
      }
      return;
    }
    if (data.status === "no") {
      data.nights = []; data.travel = ""; data.leavingFrom = ""; data.fromChoice = "";
      data.kidAges = ""; data.kidHelp = []; data.kidNotes = "";
    }
    var btn = $("submit");
    btn.disabled = true;
    btn.textContent = "Saving…";

    var payload = Object.assign({}, data);
    delete payload.fromChoice;
    var send = LIVE
      ? fetch(C.scriptUrl, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload),
        }).then(function (r) { return r.json(); })
      : new Promise(function (res) { setTimeout(function () { res({ ok: true, preview: true }); }, 500); });

    send.then(function (res) {
      if (!res || !res.ok) {
        showError(null, (res && res.message) || "That didn’t save. Please try again.");
        return;
      }
      delete data.website;
      save(STORE_KEY, data);
      showDone(data, { updated: res.updated, preview: res.preview });
    }).catch(function () {
      showError(null, "Couldn’t reach the RSVP sheet. Check your connection and try again. If it keeps happening, text the host.");
    }).then(function () {
      btn.disabled = false;
      btn.textContent = "Complete RSVP";
    });
  }

  function fillForm(d) {
    ["name", "email", "phone", "groupNames", "kidAges", "kidNotes", "notes"].forEach(function (k) {
      if (d[k] != null && $(k)) $(k).value = d[k];
    });
    ["adults", "kids", "seatsOffered", "seatsNeeded"].forEach(function (k) {
      if (d[k] != null && (k === "adults" || k === "kids" || d[k] > 0)) $(k).value = d[k];
    });
    if (d.seatsNeeded) seatsTouched = true;
    ["status", "travel", "from"].forEach(function (name) {
      var val = name === "from" ? d.fromChoice : d[name];
      var r = val && form.querySelector('input[name="' + name + '"][value="' + val + '"]');
      if (r) r.checked = true;
    });
    if (d.fromChoice === "other") $("fromOther").value = d.leavingFrom || "";
    chosen = (d.nights || []).map(function (k) {
      return NIGHTS.findIndex(function (n) { return n.key === k; });
    }).filter(function (i) { return i >= 0; }).sort(function (a, b) { return a - b; });
    (d.kidHelp || []).forEach(function (h) { var i = KID_HELP.indexOf(h); if (i >= 0) $("kidhelp-" + i).checked = true; });
  }

  function showDone(d, opts) {
    opts = opts || {};
    var first = d.name.split(/\s+/)[0];
    var list = $("done-list");
    list.textContent = "";
    function row(k, v) {
      if (!v) return;
      var li = el("li");
      li.appendChild(el("span", { class: "k" }, k));
      li.appendChild(el("span", null, v));
      list.appendChild(li);
    }
    if (d.status === "no") {
      $("done-kicker").textContent = "Reply sent";
      $("done-title").textContent = "Sorry you can’t make it, " + first + ". You’ll be missed.";
    } else {
      $("done-kicker").textContent = opts.returning ? "You’ve already RSVP’d" : (opts.updated ? "RSVP updated" : "RSVP received");
      $("done-title").textContent = (d.status === "maybe" ? "Penciled in as a maybe, " : "See you at camp, ") + first + ".";
      var idx = (d.nights || []).map(function (k) { return NIGHTS.findIndex(function (n) { return n.key === k; }); })
        .filter(function (i) { return i >= 0; }).sort(function (a, b) { return a - b; });
      row("Nights", nightsSummary(idx));
      var group = plural(d.adults, "adult") + (d.kids ? ", " + plural(d.kids, "kid") + (d.kidAges ? " (ages " + d.kidAges + ")" : "") : "");
      row("Group", group);
      row("For the kids", (d.kidHelp || []).join(", "));
      row("Leaving from", d.leavingFrom);
      var travel = {
        "driving-room": "Driving, " + plural(d.seatsOffered, "open seat"),
        "driving-full": "Driving, car is full",
        "need-ride": "Needs a ride for " + d.seatsNeeded,
        unsure: "Still figuring it out",
      }[d.travel];
      row("Getting there", travel);
    }
    $("done-note").textContent = opts.preview
      ? "Preview mode: this RSVP wasn’t saved. Connect the Google Sheet to go live."
      : opts.returning ? "This is what you sent last time from this device." : "";
    form.hidden = true;
    $("done").hidden = false;
    if (!opts.returning) $("done").focus();
  }

  initForm();
})();
