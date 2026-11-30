/* ============================================================
   downloads.js - the Downloads engine and its composer: the catalog's
   manifest, the card and the product page made from it, the reader's
   side of a product page, and the composer the owner edits with.

   A site turns it on with downloads: true in its site.config.js. The
   catalog is downloads.html at the site root, and each product has a
   page of its own, downloads/<product id>.html. A site without the
   setting does not load this file.

   What it reads:
     AMH.config     the site's facts, from site.config.js
     the manifest   script#downloadsManifest on downloads.html: every
                    product, release and file, as JSON text
     AMH.images     the image engine, for the markup an image carries
                    and for every banner and screenshot the owner adds
     AMH.markdown   the Markdown renderer, for an information section
     AMH.tool       the editor kit: the chrome a product page lifts, the
                    first comment it opens with, and the editor's boxes
     AMH.work       the lightbox, for the screenshot strip
     AMH.search     the blog's post table, for the Development Log

   It loads after tool.js on downloads.html, on every product page, and
   on blog.html when the site has a blog. The engine's README.md lists
   each set.

   Rule: the renderers are pure. Each one takes records and returns
   text, and none reads the page or touches the DOM. The composer's
   preview, its publish, and the blog's publish all call the same two,
   so a product reads the same wherever it is drawn.

   THE COMPOSER works on the catalog page only, in edit mode, because
   the catalog holds the manifest. A product page is generated and
   cannot save, so its edit links open the catalog page. The composer
   keeps a draft of the catalog in a database of its own. Publish
   writes the draft into the site in one bundle, and Rebuild writes
   every Downloads page again from the saved catalog.

   Rule: only this file makes the bytes of a Downloads file. The blog's
   publish asks it for the product pages it writes, through the
   editor's slot, and never renders one itself.

   THE HOME PAGE can show a sample of the catalog, in the generated
   region downloads-highlights on index.html. Each publish and rebuild
   writes it, and so does each blog write, which asks this file for it.

   Seven sections:
     1. HEADER AND SETUP          5. CORE LOGIC
     2. CONSTANTS AND CONFIG      6. CLEANUP
     3. HELPER FUNCTIONS          7. ENTRY POINT AND EXPORTS
     4. INITIALIZATION: THE MANIFEST

   Section 4 is where the file starts its work: the manifest is read
   and checked there, and everything after it reads the checked record.
   Section 5 holds the renderers, the reader's side, and the composer,
   in that order.
   ============================================================ */
(function () {
  "use strict";
  /* ==========================================================
     1. HEADER AND SETUP
     ----------------------------------------------------------
     One Downloads engine per page. A second load keeps the first.
     ========================================================== */
  var AMH = window.AMH = window.AMH || {};
  if (AMH.downloads) return;
  var doc = document;

  /* The setting turns the feature on. A page that loads this file on a
     site without the setting gets nothing, so a stray script tag costs
     nothing. */
  if (!AMH.config || AMH.config.downloads !== true) {
    console.info("[downloads] this site does not turn Downloads on, so downloads.js does nothing.");
    return;
  }
  /* The image engine writes every image's markup. Without it a product's
     images cannot be written, so this file stops. The pages still read. */
  if (!AMH.images || !AMH.images.attrs) {
    console.warn("[downloads] downloads.js needs imagesengine.js, which did not load before it.");
    return;
  }

  /* ==========================================================
     2. CONSTANTS AND CONFIG
     ========================================================== */

  /* THE FIXED NAMES. A site with Downloads keeps its catalog and its
     product pages at these names, as a site with a blog keeps blog.html
     and blog/. Every address a visitor keeps starts with them, so they
     are permanent. */
  var CATALOG_PAGE = "downloads.html";
  var PRODUCT_DIR = "downloads/";
  var MANIFEST_ID = "downloadsManifest";

  /* The shared region that holds the menu label, and the label that a
     blank region stands for. */
  var LABEL_SLUG = "nav-downloads";
  var DEFAULT_LABEL = "Downloads";

  /* The home page's sample of the catalog: the page, the generated region
     that holds it, and how many cards it shows. The region is optional:
     a home page without it keeps its bytes. */
  var HOME_PAGE = "index.html";
  var HOME_SLUG = "downloads-highlights";
  var HOME_COUNT = 3;

  /* The manifest's format. A new number is a major release, because an
     older engine cannot read the newer record. */
  var MANIFEST_V = 1;

  /* The writer's name in the first comment of every file it generates. */
  var GENERATED_BY = "downloads.html publish engine";

  /* AN ID. A product's id names its page and its folder, and a release's
     id names its folder, so both are written the way a path is safe on
     every disk: lower-case letters and digits, with a hyphen between
     words. A release id may hold dots too, because a version is written
     with them. Ids are compared without case, because some disks do not
     tell Setup.zip from setup.zip. */
  var PRODUCT_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  var RELEASE_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
  var ID_MAX = 48;

  /* A file's name in its release folder: letters, digits, dots, hyphens
     and underscores, starting with a letter or a digit. */
  var FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

  /* The platforms most releases offer, each with the short mark a file
     row shows. Any other platform name is allowed, and its mark is its
     first three letters. Windows is first in a file list. */
  var PLATFORM_MARKS = { windows: "WIN", macos: "MAC", linux: "LNX" };

  /* How wide each image is drawn, which srcset needs: the sizes string,
     and the most CSS pixels it gives. See attrs() in imagesengine.js. */
  var CARD_SLOT = { sizes: "(max-width: 700px) 92vw, 540px", widest: 540 };
  var HERO_SLOT = { sizes: "(max-width: 1180px) 100vw, 1180px", widest: 1180 };
  var SHOT_SLOT = { sizes: "(max-width: 700px) 82vw, 480px", widest: 480 };

  /* How long a section takes to open or to close, in milliseconds. A
     reader who asks for less motion gets none. */
  var DISCLOSURE_MS = 280;

  var MONTHS = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

  /* The marks the pages draw. Each one takes currentColor and costs no
     request. */
  var SVG = '<svg class="dl-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICON = {
    down: SVG + '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg>',
    out: SVG + '<path d="M7 17 17 7M9 7h8v8"/></svg>',
    back: SVG + '<path d="M19 12H5m0 0 6-6m-6 6 6 6"/></svg>',
    more: SVG + '<path d="M5 12h14m0 0-6-6m6 6-6 6"/></svg>',
    prev: SVG + '<path d="m15 18-6-6 6-6"/></svg>',
    next: SVG + '<path d="m9 18 6-6-6-6"/></svg>',
    chev: '<svg class="dl-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="m6 9 6 6 6-6"/></svg>'
  };

  /* ---------------- the composer's constants ---------------- */

  /* THE DRAFT'S DATABASE. One site has one draft in one browser, so the
     name is the site's, from AMH.site.key. The word is permanent: a new
     word loses a draft someone has already made. Two stores: "state"
     holds the draft catalog, and "files" holds each download file the
     draft holds, under the path it will have. */
  var DRAFT_DB = AMH.site ? AMH.site.key("downloads-draft") : "site-downloads-draft";
  var DRAFT_DB_V = 1;
  /* An open of the database that has no answer by then has failed.
     A browser can freeze a page while it makes the database, for its
     back-forward cache, and every later open then waits for no answer. */
  var DRAFT_DB_WAIT_MS = 10000;

  /* The name the composer's photos go under on the editor's keep list. */
  var KEEP_OWNER = "downloads";

  /* The largest local file a release can hold. GitHub refuses a larger
     file in a push, so a larger one goes on a host and the release links
     to it. */
  var FILE_LIMIT_MB = AMH.images.GIT_FILE_LIMIT_MB || 100;

  /* The platforms the release form offers. Windows is the first, and
     "Other" asks for the platform's name. */
  var PLATFORMS = ["Windows", "macOS", "Linux"];

  /* The product form's tabs, in the order the owner works through them.
     A site with no blog has no Development Log tab. */
  var FORM_TABS = [
    ["details", "Details"], ["images", "Images"], ["releases", "Releases"],
    ["info", "More information"], ["log", "Development Log"], ["preview", "Preview"]
  ];

  /* The two preview sizes, in CSS pixels. The page inside each frame
     lays itself out at that width, so every phone rule applies there as
     it does on a phone. */
  var PREVIEW_SIZES = { desktop: { w: 1280, h: 860 }, phone: { w: 390, h: 844 } };

  /* The address a product page's edit links use: ?edit=<product id> or
     ?edit=new, with tab=<tab> and add=release. The catalog page answers
     it once, and then takes the three out of the address. */
  var ASK_EDIT = "edit", ASK_TAB = "tab", ASK_ADD = "add";

  /* The longest label the menu item takes. A long label wraps the menu
     on a phone. */
  var LABEL_MAX = 32;

  /* ==========================================================
     3. HELPER FUNCTIONS
     ========================================================== */

  /* Text for HTML. Every word an author wrote goes through this before
     it is written into a page or into an attribute. */
  function esc(text) {
    return String(text === null || text === undefined ? "" : text)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* [name, value] pairs, as the attributes of a tag. */
  function attrText(pairs) {
    return pairs.map(function (pair) { return " " + pair[0] + '="' + esc(pair[1]) + '"'; }).join("");
  }

  /* A field as text. A missing field is "", so a record from a hand edit
     never writes "undefined" into a page. */
  function textOf(value) { return typeof value === "string" ? value : ""; }

  /* A size in bytes as a whole number, or 0. */
  function countOf(value) {
    var n = Math.floor(Number(value));
    return isFinite(n) && n > 0 ? n : 0;
  }

  /* A date as the manifest keeps it: 2026-11-26. */
  function isDate(text) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ""));
    if (!m) return false;
    var month = +m[2], day = +m[3];
    return month >= 1 && month <= 12 && day >= 1 && day <= new Date(+m[1], month, 0).getDate();
  }

  /* "2026-11-26" as a reader says it: "November 26, 2026". A date that
     is not one comes back as it was written. */
  function dateLabel(text) {
    if (!isDate(text)) return textOf(text);
    var parts = text.split("-");
    return MONTHS[+parts[1] - 1] + " " + (+parts[2]) + ", " + parts[0];
  }

  /* A version with no "v" in front: "v0.8.0" and "0.8.0" are both 0.8.0. */
  function bareVersion(version) { return textOf(version).replace(/^v(?=\d)/i, ""); }

  /* A size the way the rest of the site says it: "48 MB". */
  function sizeText(bytes) {
    if (!bytes) return "";
    return AMH.work && AMH.work.sizeText ? AMH.work.sizeText(bytes) : Math.round(bytes / 1024) + " KB";
  }

  /* A platform's short mark: WIN, MAC, LNX, or the first three letters. */
  function platformMark(platform) {
    var name = textOf(platform).trim();
    return PLATFORM_MARKS[name.toLowerCase()] || name.slice(0, 3).toUpperCase() || "FILE";
  }

  /* What a file row names: the owner's label, or else the last part of
     the file's path or of its link. */
  function fileName(file) {
    if (file.label) return file.label;
    var where = file.url || file.path || "";
    var last = where.split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop() || where;
    try { return decodeURIComponent(last); } catch (err) { return last; }
  }

  /* The words for one file: "Windows" or "Windows · x64". */
  function platformWords(file) {
    return textOf(file.platform) + (file.arch ? " · " + file.arch : "");
  }

  /* An image record's base path as the fields the image engine writes
     markup from. The image index holds the original's format, size and
     bytes, and every path and every copy's size follow from those, as
     the blog's images do. A base the index does not know gets the one
     path a hand-written image has: base.jpg.

     withOriginal adds the original, for an image the lightbox opens.

     An entry with a preview field is a photo no publish has written
     yet. Its fields are the image engine's, on temporary blob: URLs,
     and the composer's preview draws it from them. */
  function imageEntry(base, images, withOriginal) {
    var e = images && images[base];
    if (e && e.preview) {
      var p = e.preview;
      var shown = { src: p.src, sd: p.sd, sdw: p.sdw, w: p.w, h: p.h, ow: p.ow, oh: p.oh };
      if (withOriginal) { shown.original = p.original; shown.bytes = p.bytes || 0; }
      return shown;
    }
    if (!e || !e.ow || !e.oh || !e.type) return { src: base + ".jpg" };
    var files = AMH.images.filesOf({ base: base, kind: "image", type: e.type });
    var hd = AMH.images.copySize(e.ow, e.oh, "hd");
    var sd = AMH.images.copySize(e.ow, e.oh, "sd");
    var out = { src: files.hd, sd: files.sd, sdw: sd.w, w: hd.w, h: hd.h, ow: e.ow, oh: e.oh };
    if (withOriginal) {
      out.original = files.original;
      out.bytes = e.bytes || 0;
      out.uhd = !!e.uhd;
      out.truesize = !!e.truesize;
    }
    return out;
  }

  /* One <img>, from the image engine's own markup contract, with the
     attributes the caller adds. prefix is the way from the page to the
     site root. */
  function imgTag(entry, slot, prefix, more) {
    return "<img" + attrText(AMH.images.attrs(entry, slot, { prefix: prefix }).concat(more || [])) + ">";
  }

  /* An id from words: a product's title or a release's version.
     "SNES Game Maker" -> "snes-game-maker", and "0.8.0" -> "v0.8.0". */
  function idFrom(words, kind) {
    var text = String(words || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (kind === "release") {
      text = text.replace(/[^a-z0-9.]+/g, "-").replace(/-*\.+-*/g, ".").replace(/^[.-]+|[.-]+$/g, "");
      if (/^\d/.test(text)) text = "v" + text;
    } else {
      text = text.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    }
    text = text.slice(0, ID_MAX).replace(/[.-]+$/, "");
    return text || (kind === "release" ? "release" : "product");
  }

  /* The wanted id when nothing has it, or else the wanted id with the
     first free number after it: snes-game-maker-2. taken holds ids, and
     they are compared without case. */
  function idFree(wanted, taken) {
    var used = {};
    (taken || []).forEach(function (id) { used[String(id).toLowerCase()] = true; });
    if (!used[wanted.toLowerCase()]) return wanted;
    for (var n = 2; ; n++) {
      var tail = "-" + n;
      var candidate = wanted.slice(0, ID_MAX - tail.length).replace(/[.-]+$/, "") + tail;
      if (!used[candidate.toLowerCase()]) return candidate;
    }
  }

  /* A path the site holds, as a path from its root: no scheme, no
     leading slash, no step up and no empty step. */
  function isSitePath(path) {
    var text = String(path || "");
    return !!text && !/^[a-z][a-z0-9+.-]*:/i.test(text) && text.charAt(0) !== "/" &&
      text.split("/").every(function (step) { return step && step !== "." && step !== ".."; });
  }

  /* A copy of a record, for a form to change. Cancel drops the copy, so
     the draft changes only at Apply. */
  function copyOf(record) { return JSON.parse(JSON.stringify(record)); }

  /* Today in this browser's time zone, as the manifest writes a date. */
  function todayDate() {
    var now = new Date();
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    return now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate());
  }

  /* A file's name as a release folder keeps it: letters, digits, dots,
     hyphens and underscores, with a hyphen for each run of anything
     else. "My Game (Setup).exe" -> "My-Game-Setup.exe". The case is
     kept, because the name is what a visitor's download is called. */
  function safeFileName(name) {
    var text = String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    var dot = text.lastIndexOf(".");
    var stem = dot > 0 ? text.slice(0, dot) : text;
    var ext = dot > 0 ? text.slice(dot + 1).replace(/[^A-Za-z0-9]+/g, "") : "";
    stem = stem.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[^A-Za-z0-9]+|[-.]+$/g, "");
    if (!stem) stem = "file";
    return (stem + (ext ? "." + ext : "")).slice(0, 120);
  }

  /* A size for a sentence: "140.2 MB". */
  function megabytes(bytes) { return (bytes / 1048576).toFixed(1) + " MB"; }

  /* "2026-09-23" from a post's date as the blog keeps it, "260923". */
  function postDate(yymmdd) {
    var m = /^(\d{2})(\d{2})(\d{2})$/.exec(String(yymmdd || ""));
    return m ? "20" + m[1] + "-" + m[2] + "-" + m[3] : "";
  }

  /* One element, with a class and text. The composer builds its boxes
     from these, so no authored word is ever written as HTML. */
  function make(tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /* ==========================================================
     4. INITIALIZATION: THE MANIFEST
     ----------------------------------------------------------
     The manifest is the one source of the catalog and of every
     product page. It is JSON text inside script#downloadsManifest,
     a text/plain script that the browser never runs, so the page
     carries it as data.

     The shape, with every field in the order it is written:

       { v, stamp, retired: [product id],
         products: [ { id, title, tagline, description,
                       banner: { image, alt } or null,
                       screenshots: [ { image, alt, caption } ],
                       sections: [ { heading, body } ],
                       tags: [tag], heroButton, current,
                       releases: [ { id, version, date, notes,
                                     files: [ file ] } ] } ] }

       file   { platform, arch, label, path, bytes } for a file the
              site holds, or { platform, arch, label, url } for a
              file another host holds

     image is a base path in img/work/, as the image index names it.
     date is 2026-11-26. current is a release id, or "" for the
     newest release. retired holds the id of every product that was
     removed, so a new product cannot take an old address.
     ========================================================== */

  function manifestEmpty() { return { v: MANIFEST_V, stamp: "", retired: [], products: [] }; }

  /* The tags as a product keeps them: no #, one copy of each, compared
     without case. The blog stores a post's tags the same way. */
  function tagsNormal(tags) {
    var list = Array.isArray(tags) ? tags : String(tags || "").split(/[\s,]+/);
    var seen = {}, out = [];
    list.forEach(function (tag) {
      var word = String(tag || "").replace(/^#+/, "").replace(/[|<>"]/g, "").trim();
      if (word && !seen[word.toLowerCase()]) { seen[word.toLowerCase()] = true; out.push(word); }
    });
    return out;
  }

  function imageNormal(image) {
    if (!image || typeof image !== "object" || !textOf(image.image)) return null;
    return { image: image.image, alt: textOf(image.alt) };
  }

  function fileNormal(file) {
    var f = file || {};
    var out = { platform: textOf(f.platform), arch: textOf(f.arch), label: textOf(f.label) };
    if (textOf(f.url)) out.url = f.url;
    else { out.path = textOf(f.path); out.bytes = countOf(f.bytes); }
    return out;
  }

  function releaseNormal(release) {
    var r = release || {};
    return { id: textOf(r.id).trim(), version: textOf(r.version), date: textOf(r.date),
             notes: textOf(r.notes), files: (Array.isArray(r.files) ? r.files : []).map(fileNormal) };
  }

  function productNormal(product) {
    var p = product || {};
    var shots = (Array.isArray(p.screenshots) ? p.screenshots : []).map(function (s) {
      var image = imageNormal(s);
      return image ? { image: image.image, alt: image.alt, caption: textOf(s.caption) } : null;
    }).filter(Boolean);
    var sections = (Array.isArray(p.sections) ? p.sections : []).map(function (s) {
      return { heading: textOf(s && s.heading), body: textOf(s && s.body) };
    });
    return { id: textOf(p.id).trim(), title: textOf(p.title), tagline: textOf(p.tagline),
             description: textOf(p.description), banner: imageNormal(p.banner),
             screenshots: shots, sections: sections, tags: tagsNormal(p.tags),
             heroButton: p.heroButton !== false, current: textOf(p.current),
             releases: (Array.isArray(p.releases) ? p.releases : []).map(releaseNormal) };
  }

  /* A record in the manifest's own shape. Every field is typed, and a
     field this engine does not know is left out, so a manifest is always
     written the same way. */
  function manifestNormal(rec) {
    var r = rec || {};
    return { v: MANIFEST_V, stamp: textOf(r.stamp),
             retired: (Array.isArray(r.retired) ? r.retired : []).map(textOf).filter(Boolean),
             products: (Array.isArray(r.products) ? r.products : []).map(productNormal) };
  }

  /* WHAT IS WRONG WITH A RECORD, as one sentence, or "" when nothing is.
     A record with a problem still reads: the pages are static HTML. The
     composer refuses to write one, because a publish would spread the
     fault to every page. */
  function manifestProblem(rec) {
    rec = rec || {};
    var products = rec.products || [];
    var taken = {};
    (rec.retired || []).forEach(function (id) { taken[String(id).toLowerCase()] = "retired"; });
    for (var i = 0; i < products.length; i++) {
      var p = products[i];
      var called = p.title ? '"' + p.title + '"' : "Product " + (i + 1);
      if (!PRODUCT_ID.test(p.id) || p.id.length > ID_MAX) {
        return called + ' has the id "' + p.id + '", and a product id is lower-case letters and digits with hyphens.';
      }
      if (taken[p.id]) {
        return called + ' has the id "' + p.id + '", which ' +
          (taken[p.id] === "retired" ? "a removed product had." : "another product has.");
      }
      taken[p.id] = "product";
      if (!p.title.trim()) return "The product " + p.id + " has no title.";
      var releases = {};
      for (var j = 0; j < p.releases.length; j++) {
        var r = p.releases[j];
        var rcalled = p.id + " release " + (r.version || j + 1);
        if (!RELEASE_ID.test(r.id) || r.id.length > ID_MAX) {
          return rcalled + ' has the id "' + r.id + '", and a release id is lower-case letters and digits with dots or hyphens.';
        }
        if (releases[r.id]) return p.id + " has two releases with the id " + r.id + ".";
        releases[r.id] = true;
        if (r.date && !isDate(r.date)) return rcalled + ' has the date "' + r.date + '". Write a date as 2026-11-26.';
        var names = {};
        for (var k = 0; k < r.files.length; k++) {
          var f = r.files[k];
          if (f.url !== undefined) {
            if (!/^https?:\/\/[^\s"<>]+$/i.test(f.url)) return rcalled + " links to " + f.url + ", and a link is an http or https address.";
            continue;
          }
          var folder = PRODUCT_DIR + p.id + "/" + r.id + "/";
          var name = f.path.slice(folder.length);
          if (!isSitePath(f.path) || f.path.indexOf(folder) !== 0 || !FILE_NAME.test(name)) {
            return rcalled + " names the file " + (f.path || "(none)") + ", and its files are in " + folder + ".";
          }
          if (names[name.toLowerCase()]) return rcalled + " has two files named " + name + ", apart from case.";
          names[name.toLowerCase()] = true;
        }
      }
      var images = (p.banner ? [p.banner] : []).concat(p.screenshots);
      for (var m = 0; m < images.length; m++) {
        if (!isSitePath(images[m].image)) return called + " names the image " + images[m].image + ", and an image is a path in the site.";
      }
    }
    return "";
  }

  /* Read a manifest's text: { rec, problem }. A text that cannot be read
     gives an empty record and the sentence that says why. */
  function manifestRead(text) {
    var raw = String(text || "").trim();
    if (!raw) {
      return { rec: manifestEmpty(), problem: CATALOG_PAGE + " has no manifest in script#" + MANIFEST_ID + "." };
    }
    var data;
    try { data = JSON.parse(raw); } catch (err) {
      return { rec: manifestEmpty(), problem: "The manifest is not JSON (" + err.message + ")." };
    }
    if (!data || typeof data !== "object") return { rec: manifestEmpty(), problem: "The manifest is not a record." };
    if (data.v !== MANIFEST_V) {
      return { rec: manifestEmpty(), problem: "The manifest is format " + data.v + ", and this engine reads format " +
        MANIFEST_V + ". Use the engine release that wrote it." };
    }
    var rec = manifestNormal(data);
    return { rec: rec, problem: manifestProblem(rec) };
  }

  /* The text a manifest is written as: JSON, two spaces deep, so a diff
     shows the line that changed. Each < is written as \u003c, so no
     record can close the script, open a comment, or look like an edit
     marker. JSON reads \u003c back as <. */
  function manifestText(rec) {
    return JSON.stringify(manifestNormal(rec), null, 2).replace(/</g, "\\u003c") + "\n";
  }

  /* The manifest on the page that is open, or in a page's source text,
     for a page that is not on screen. */
  function manifestOnPage() {
    var el = doc.getElementById(MANIFEST_ID);
    return manifestRead(el ? el.textContent : "");
  }
  function manifestInSource(src) {
    var m = new RegExp('<script id="' + MANIFEST_ID + '"[^>]*>([\\s\\S]*?)</scr' + 'ipt>').exec(String(src || ""));
    return manifestRead(m ? m[1] : "");
  }

  /* ==========================================================
     5. CORE LOGIC
     ----------------------------------------------------------
     The two renderers, the context they render with, and the
     reader's side of a product page: the screenshot strip and the
     sections that open.
     ========================================================== */

  /* ---------------- the records, read for a page ---------------- */

  function productPath(productId) { return PRODUCT_DIR + productId + ".html"; }
  function filePath(productId, releaseId, name) {
    return PRODUCT_DIR + productId + "/" + releaseId + "/" + name;
  }

  /* Releases newest first: the later date first, and of one date, the
     one the owner added later. */
  function newestFirst(releases) {
    return releases.map(function (release, at) { return { release: release, at: at }; })
      .sort(function (a, b) {
        if (a.release.date !== b.release.date) return a.release.date < b.release.date ? 1 : -1;
        return b.at - a.at;
      })
      .map(function (one) { return one.release; });
  }

  /* The release the owner made current, or else the newest. null when
     the product has no release. */
  function currentRelease(product) {
    var releases = (product && product.releases) || [];
    for (var i = 0; i < releases.length; i++) {
      if (releases[i].id === product.current) return releases[i];
    }
    return newestFirst(releases)[0] || null;
  }

  /* Every release but the current one, newest first. */
  function earlierReleases(product, current) {
    return newestFirst((product && product.releases) || [])
      .filter(function (release) { return release !== current; });
  }

  /* A release's files with Windows first, when it has a Windows file,
     and then in the order the owner gave. */
  function filesInOrder(release) {
    var files = (release && release.files) || [];
    var windows = function (file) { return textOf(file.platform).toLowerCase() === "windows"; };
    return files.filter(windows).concat(files.filter(function (file) { return !windows(file); }));
  }

  /* ---------------- the context a render needs ---------------- */

  /* The menu label: the words inside the nav-downloads region of a
     page's source, or "Downloads" when the region is blank. The label is
     the owner's copy, and every page shows the same one. */
  function labelIn(src) {
    var m = new RegExp("<!--\\[edit:" + LABEL_SLUG + "\\]-->([\\s\\S]*?)<!--\\[/edit:" + LABEL_SLUG + "\\]-->")
      .exec(String(src || ""));
    var words = m ? m[1].replace(/<[^>]*>/g, " ") : "";
    words = words.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
      .replace(/\s+/g, " ").trim();
    return words || DEFAULT_LABEL;
  }

  /* The engine's folder, as a path from the site root, for the script
     tags a product page carries. */
  function libPath() {
    var lib = AMH.site.libraryRoot(), root = AMH.site.root();
    return root && lib.indexOf(root) === 0 ? lib.slice(root.length) : "libraries/harrisxrwebengine/";
  }

  /* The icon links in a page's head, so a product page shows the site's
     tab icon. */
  function iconLinks(src) {
    var head = String(src || "").split(/<\/head>/i)[0];
    return head.match(/<link\b[^>]*\brel="(?:icon|apple-touch-icon)"[^>]*>/g) || [];
  }

  /* EVERYTHING A RENDER READS THAT IS NOT A PRODUCT, from the catalog
     page's source: the menu label, the site's address, the font link,
     the chrome and the icons. Every product page is one folder down, so
     one lift serves all of them.

     opts, all optional:
       stamp    the publish stamp the pages carry
       images   the image index's entries, by base path
       posts    the Development Log, by product id: [{ title, date, url }],
                with date as 2026-09-23 and url a path from the site root */
  function contextFor(src, opts) {
    var o = opts || {};
    var cfg = AMH.config || {};
    var base = textOf(cfg.publicUrl);
    if (base && base.slice(-1) !== "/") base += "/";
    var page = PRODUCT_DIR + "product.html";
    return {
      label: labelIn(src),
      base: base,
      fontHref: (/<link href="(https:\/\/fonts\.googleapis\.com[^"]+)" rel="stylesheet"/.exec(src) || [null, ""])[1],
      chrome: AMH.tool.liftChrome(src, CATALOG_PAGE, page),
      icons: iconLinks(src).map(function (tag) { return AMH.tool.liftPaths(tag, CATALOG_PAGE, page); }),
      lib: libPath(),
      stamp: o.stamp || "",
      images: o.images || {},
      posts: o.posts || {}
    };
  }

  /* An images map from the image index's record: { base: entry }. */
  function imagesFrom(indexRec) {
    var out = {};
    ((indexRec && indexRec.images) || []).forEach(function (e) { if (e && e.base) out[e.base] = e; });
    return out;
  }

  /* ---------------- the catalog ---------------- */

  /* One product's card, for the catalog on downloads.html and for the
     home page's sample. level is the title's heading level: 2 under the
     catalog's h1, which is the default, and 3 under a section's h2.

     Rule: no image here carries data-original. The editor's save reads
     each marked region for that attribute and records a region use. A
     product's images are recorded as the product's own, and one image
     has one kind of use. */
  function renderCard(product, ctx, indent, level) {
    var c = ctx || {};
    var ind = indent === undefined ? "          " : indent;
    var h = "h" + (level === 3 ? 3 : 2);
    var current = currentRelease(product);
    var art = product.banner
      ? '<div class="dl-card__art">' +
        imgTag(imageEntry(product.banner.image, c.images, false), CARD_SLOT, "",
          [["alt", ""], ["loading", "lazy"], ["decoding", "async"]]) + "</div>"
      : '<div class="dl-card__art is-empty" aria-hidden="true"></div>';
    var lines = [
      '<a class="dl-card" href="' + esc(productPath(product.id)) + '">',
      "  " + art,
      '  <div class="dl-card__body">',
      "    <" + h + ' class="dl-card__title">' + esc(product.title) + "</" + h + ">"
    ];
    if (current && current.version) lines.push('    <span class="dl-badge">v' + esc(bareVersion(current.version)) + "</span>");
    if (product.tagline) lines.push('    <p class="dl-card__tagline">' + esc(product.tagline) + "</p>");
    if (product.description) lines.push('    <p class="dl-card__desc">' + esc(product.description) + "</p>");
    lines.push('    <span class="dl-card__more">View details ' + ICON.more + "</span>", "  </div>", "</a>");
    return lines.map(function (line) { return ind + line; }).join("\n");
  }

  /* The catalog: what goes inside div#downloadsCatalog, which is the
     editor's generated region downloads-catalog. indent is the depth of
     the cards, and the closing depth is two spaces less. */
  function renderCatalog(products, ctx, indent) {
    var ind = indent === undefined ? "          " : indent;
    var shut = ind.slice(0, Math.max(0, ind.length - 2));
    if (!products || !products.length) {
      return "\n" + ind + '<p class="dl-empty">Nothing has been published here yet.</p>\n' + shut;
    }
    return "\n" + products.map(function (product) { return renderCard(product, ctx, ind); }).join("\n") + "\n" + shut;
  }

  /* The catalog heading, which is the menu label: what goes inside the
     generated region downloads-h1. */
  function renderHeading(label) { return esc(label || DEFAULT_LABEL); }

  /* THE HOME PAGE'S SAMPLE: what goes inside the generated region
     downloads-highlights. The first HOME_COUNT products, in the
     catalog's order, as cards under the section's h2, and a link to the
     catalog that says its label. The home page is at the root, as the
     catalog page is, so a card's paths are the catalog's. The element
     around it, with its class and its data-ced, belongs to the page. */
  function renderHighlights(products, ctx) {
    var ind = "          ";
    var label = (ctx && ctx.label) || DEFAULT_LABEL;
    var shown = (products || []).slice(0, HOME_COUNT);
    var lines = shown.length
      ? shown.map(function (product) { return renderCard(product, ctx, ind, 3); })
      : [ind + '<p class="dl-empty">Nothing has been published here yet.</p>'];
    lines.push(ind + '<a class="textlink dl-home__all" href="' + CATALOG_PAGE + '">Everything in ' + esc(label) + "</a>");
    return "\n" + lines.join("\n") + "\n" + ind.slice(0, ind.length - 2);
  }

  /* ---------------- the product page ---------------- */

  function renderHero(product, current, ctx, at) {
    var first = current ? filesInOrder(current)[0] : null;
    var art = product.banner
      ? imgTag(imageEntry(product.banner.image, ctx.images, false), HERO_SLOT, at,
          [["class", "dl-hero__art"], ["alt", product.banner.alt], ["decoding", "async"]])
      : '<div class="dl-hero__art is-empty" aria-hidden="true"></div>';
    var lines = [
      '    <section class="dl-hero" aria-labelledby="dl-title">',
      "      " + art,
      '      <div class="dl-hero__copy">',
      '        <h1 class="dl-hero__title" id="dl-title">' + esc(product.title) + "</h1>"
    ];
    if (product.tagline) lines.push('        <p class="dl-hero__tagline">' + esc(product.tagline) + "</p>");
    if (product.description) lines.push('        <p class="dl-hero__desc">' + esc(product.description) + "</p>");
    /* The button starts on for each product, and it shows only when there
       is a file to take the visitor to. */
    var button = product.heroButton && first;
    if (button || current) {
      lines.push('        <div class="dl-hero__actions">');
      if (button) lines.push('          <a class="dl-btn dl-btn--primary" href="#downloads">' + ICON.down + "Download</a>");
      if (current) {
        lines.push('          <span class="dl-hero__meta">v' + esc(bareVersion(current.version)) +
          (first && first.platform ? " · " + esc(first.platform) : "") + "</span>");
      }
      lines.push("        </div>");
    }
    lines.push("      </div>", "    </section>");
    return lines.join("\n");
  }

  /* The screenshot strip. Each picture is a link to its file, so a
     reader with no script still opens it; the script opens the lightbox
     instead. The strip scrolls sideways under the keyboard as well,
     because it takes focus. */
  function renderShots(product, ctx, at) {
    var shots = product.screenshots;
    var lines = [
      '    <section class="dl-section dl-section--shots" id="screenshots" aria-labelledby="dl-screenshots">',
      '      <div class="dl-section__head">',
      '        <h2 id="dl-screenshots">Screenshots</h2>',
      '        <div class="dl-shots__nav" hidden>',
      '          <button type="button" class="dl-btn dl-btn--icon" data-dl-step="-1" aria-label="Earlier screenshots">' + ICON.prev + "</button>",
      '          <button type="button" class="dl-btn dl-btn--icon" data-dl-step="1" aria-label="Later screenshots">' + ICON.next + "</button>",
      "        </div>",
      "      </div>",
      '      <div class="dl-shots" tabindex="0" role="region" aria-label="Screenshots">'
    ];
    shots.forEach(function (shot, i) {
      var entry = imageEntry(shot.image, ctx.images, true);
      /* A link needs a name, and an image's alt text is its name. A
         screenshot with none says which one it is. */
      var alt = shot.alt || shot.caption || "Screenshot " + (i + 1);
      lines.push('        <figure class="dl-shot">',
        '          <a class="dl-shot__open" href="' + esc(at + (entry.original || entry.src)) + '">' +
          imgTag(entry, SHOT_SLOT, at, [["alt", alt], ["data-caption", shot.caption], ["loading", "lazy"],
            ["decoding", "async"]]) + "</a>");
      if (shot.caption) lines.push('          <figcaption class="dl-shot__cap">' + esc(shot.caption) + "</figcaption>");
      lines.push("        </figure>");
    });
    lines.push("      </div>", "    </section>");
    return lines.join("\n");
  }

  /* One file, as a row: its platform's mark, what it is, and the link. */
  function renderFile(product, release, file, at, indent) {
    var words = platformWords(file);
    var version = bareVersion(release.version);
    var name = fileName(file) + (file.bytes ? " · " + sizeText(file.bytes) : "");
    var link = file.url
      ? '<a class="dl-btn dl-btn--small" href="' + esc(file.url) + '" target="_blank" rel="noopener" aria-label="' +
        esc("Download " + words + ", version " + version + ", from another site") + '">' + ICON.out + "Download</a>"
      : '<a class="dl-btn dl-btn--small" href="' + esc(at + file.path) + '" download aria-label="' +
        esc("Download " + words + ", version " + version) + '">' + ICON.down + "Download</a>";
    return [
      '<li class="dl-file">',
      '  <span class="dl-file__mark" aria-hidden="true">' + esc(platformMark(file.platform)) + "</span>",
      '  <span class="dl-file__text">',
      '    <span class="dl-file__platform">' + esc(words) + "</span>",
      '    <span class="dl-file__name">' + esc(name) + "</span>",
      "  </span>",
      "  " + link,
      "</li>"
    ].map(function (line) { return indent + line; }).join("\n");
  }

  /* A release's notes and its files, at one depth. */
  function renderReleaseBody(product, release, at, indent) {
    var lines = [];
    if (release.notes) lines.push(indent + '<p class="dl-release__notes">' + esc(release.notes) + "</p>");
    var files = filesInOrder(release);
    if (files.length) {
      lines.push(indent + '<ul class="dl-files">');
      files.forEach(function (file) { lines.push(renderFile(product, release, file, at, indent + "  ")); });
      lines.push(indent + "</ul>");
    } else {
      lines.push(indent + '<p class="dl-release__none">This release has no files yet.</p>');
    }
    return lines.join("\n");
  }

  function timeTag(date) {
    return isDate(date) ? '<time datetime="' + date + '">' + esc(dateLabel(date)) + "</time>" : "";
  }

  /* The Downloads section: the current release first, and every earlier
     release under Version history. Each earlier release opens on its own. */
  function renderDownloads(product, current, at) {
    var lines = [
      '      <section class="dl-section" id="downloads" aria-labelledby="dl-downloads">',
      '        <div class="dl-section__head"><h2 id="dl-downloads">Downloads</h2></div>'
    ];
    if (!current) {
      lines.push('        <p class="dl-panel dl-empty">No release yet.</p>', "      </section>");
      return lines.join("\n");
    }
    lines.push('        <div class="dl-panel dl-release">',
      '          <div class="dl-release__head">',
      "            <h3>Version " + esc(bareVersion(current.version)) + "</h3>",
      '            <span class="dl-badge">Current</span>' + (current.date ? "\n            " + timeTag(current.date) : ""),
      "          </div>",
      renderReleaseBody(product, current, at, "          "),
      "        </div>");
    var earlier = earlierReleases(product, current);
    if (earlier.length) {
      lines.push('        <details class="dl-panel dl-history">',
        '          <summary class="dl-disclosure"><span>Version history <span class="dl-count">' + earlier.length +
          "</span></span>" + ICON.chev + "</summary>",
        '          <div class="dl-disclosure__body">');
      earlier.forEach(function (release) {
        lines.push('            <details class="dl-prior">',
          '              <summary class="dl-disclosure"><span>Version ' + esc(bareVersion(release.version)) + "</span>" +
            timeTag(release.date) + ICON.chev + "</summary>",
          '              <div class="dl-disclosure__body">',
          renderReleaseBody(product, release, at, "                "),
          "              </div>",
          "            </details>");
      });
      lines.push("          </div>", "        </details>");
    }
    lines.push("      </section>");
    return lines.join("\n");
  }

  /* A section body in HTML. Markdown renders it, with no date, so a blog
     image tag stays text. A path in a body is written as from the site
     root, and it is lifted for the product page, one folder down. */
  function sectionHtml(body, page) {
    var html = AMH.markdown && AMH.markdown.render
      ? AMH.markdown.render(body)
      : body.split(/\n{2,}/).map(function (para) { return "<p>" + esc(para) + "</p>"; }).join("");
    return AMH.tool && AMH.tool.liftPaths ? AMH.tool.liftPaths(html, "index.html", page) : html;
  }

  /* The owner's sections as the panels a visitor opens, in their order.
     The first one starts open. page is the page the panels are written
     into: a product page, or the catalog page for the composer. */
  function renderInfoPanels(sections, page, indent) {
    var lines = [];
    sections.forEach(function (section, i) {
      lines.push(indent + '<details class="dl-info"' + (i === 0 ? " open" : "") + ">",
        indent + '  <summary class="dl-disclosure"><span>' + esc(section.heading || "Section " + (i + 1)) + "</span>" +
          ICON.chev + "</summary>",
        indent + '  <div class="dl-disclosure__body dl-prose">' + sectionHtml(section.body, page) + "</div>",
        indent + "</details>");
    });
    return lines.join("\n");
  }

  /* More information: the owner's sections, under their heading. */
  function renderInfo(product) {
    var lines = [
      '      <section class="dl-section" id="information" aria-labelledby="dl-information">',
      '        <div class="dl-section__head"><h2 id="dl-information">More information</h2></div>',
      '        <div class="dl-panel">',
      renderInfoPanels(product.sections, productPath(product.id), "          "),
      "        </div>",
      "      </section>"
    ];
    return lines.join("\n");
  }

  /* The Development Log: each blog post with one of the product's tags,
     newest first. The caller gives the list; see contextFor. */
  function renderLog(posts, at) {
    var lines = [
      '    <section class="dl-section" id="devlog" aria-labelledby="dl-devlog">',
      '      <div class="dl-section__head"><h2 id="dl-devlog">Development Log</h2></div>',
      '      <ul class="dl-panel dl-log">'
    ];
    posts.forEach(function (post) {
      lines.push('        <li><a class="dl-log__post" href="' + esc(at + post.url) + '"><span class="dl-log__title">' +
        esc(post.title) + "</span>" + timeTag(post.date) + ICON.more + "</a></li>");
    });
    lines.push("      </ul>", "    </section>");
    return lines.join("\n");
  }

  /* The links to the page's own sections, when it has two or more. */
  function renderSectionNav(parts) {
    if (parts.length < 2) return "";
    return '    <nav class="dl-jump" aria-label="On this page">' + parts.map(function (part) {
      return '<a href="#' + part[0] + '">' + part[1] + "</a>";
    }).join("") + "</nav>";
  }

  /* ONE PRODUCT, AS A WHOLE PAGE: downloads/<product id>.html.

     A product page is generated, as a month page is. It holds no source
     and no marked region. The manifest on downloads.html is its source,
     and the next publish writes it again. Do not edit one by hand. */
  function renderProductPage(product, ctx) {
    var c = ctx || {};
    var cfg = AMH.config || {};
    var page = productPath(product.id);
    var at = AMH.site.prefixOf(page);
    var lib = at + (c.lib || "libraries/harrisxrwebengine/");
    var siteName = textOf(cfg.siteName);
    var pageTitle = product.title + (siteName ? " · " + siteName : "");
    var description = product.description || product.tagline || textOf(cfg.description);
    var base = c.base || "";
    var banner = product.banner ? imageEntry(product.banner.image, c.images, false) : null;
    var ogImage = banner && base ? base + banner.src : (textOf(cfg.ogImage) && base ? base + cfg.ogImage : "");
    var ogSize = banner ? (banner.w ? [banner.w, banner.h] : null) : [1200, 630];
    var ogAlt = banner ? product.banner.alt : textOf(cfg.ogImageAlt);
    var current = currentRelease(product);
    var posts = (c.posts && c.posts[product.id]) || [];
    var chrome = c.chrome || { progress: "", header: "", scrim: "", footer: "" };
    var label = c.label || DEFAULT_LABEL;

    var parts = [];
    if (product.screenshots.length) parts.push(["screenshots", "Screenshots"]);
    parts.push(["downloads", "Downloads"]);
    if (product.sections.length) parts.push(["information", "More information"]);
    if (posts.length) parts.push(["devlog", "Development Log"]);

    var head = [
      "<!DOCTYPE html>",
      "<!-- " + AMH.tool.generatedLine(GENERATED_BY, c.stamp || "") + " -->",
      '<html lang="en">',
      "<head>",
      '  <meta charset="UTF-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      "  <title>" + esc(pageTitle) + "</title>",
      '  <meta name="description" content="' + esc(description) + '" />'
    ];
    if (base) head.push('  <link rel="canonical" href="' + esc(base + page) + '" />');
    if (cfg.blog === true) {
      head.push('  <link rel="alternate" type="application/atom+xml" title="' + esc(siteName + " - Blog") +
        '" href="' + at + 'feed.xml" />');
    }
    (c.icons || []).forEach(function (tag) { head.push("  " + tag); });
    head.push('  <meta property="og:type" content="website" />',
      '  <meta property="og:site_name" content="' + esc(siteName) + '" />',
      '  <meta property="og:title" content="' + esc(pageTitle) + '" />',
      '  <meta property="og:description" content="' + esc(description) + '" />');
    if (base) head.push('  <meta property="og:url" content="' + esc(base + page) + '" />');
    if (ogImage) {
      head.push('  <meta property="og:image" content="' + esc(ogImage) + '" />');
      if (ogSize) {
        head.push('  <meta property="og:image:width" content="' + ogSize[0] + '" />',
          '  <meta property="og:image:height" content="' + ogSize[1] + '" />');
      }
      if (ogAlt) head.push('  <meta property="og:image:alt" content="' + esc(ogAlt) + '" />');
    }
    head.push('  <meta name="twitter:card" content="summary_large_image" />',
      '  <meta name="twitter:title" content="' + esc(pageTitle) + '" />',
      '  <meta name="twitter:description" content="' + esc(description) + '" />');
    if (ogImage) head.push('  <meta name="twitter:image" content="' + esc(ogImage) + '" />');
    if (c.fontHref) {
      head.push('  <link rel="preconnect" href="https://fonts.googleapis.com" />',
        '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />',
        '  <link href="' + esc(c.fontHref) + '" rel="stylesheet" />');
    }
    /* the engine's style first, and the host's second, so the host's
       tokens set the theme */
    head.push('  <link rel="stylesheet" href="' + lib + 'engine.css" />',
      '  <link rel="stylesheet" href="' + at + 'site.css" />',
      "</head>",
      '<body class="dl-product">',
      "  " + chrome.progress,
      "  " + chrome.header,
      "  " + chrome.scrim,
      "");

    var main = [
      '  <main class="dl-page dl-page--product" id="top">',
      '    <a class="dl-crumb" href="' + at + CATALOG_PAGE + '">' + ICON.back + esc(label) + "</a>",
      renderHero(product, current, c, at)
    ];
    var jump = renderSectionNav(parts);
    if (jump) main.push(jump);
    if (product.screenshots.length) main.push(renderShots(product, c, at));
    main.push('    <div class="dl-columns' + (product.sections.length ? "" : " dl-columns--one") + '">',
      renderDownloads(product, current, at));
    if (product.sections.length) main.push(renderInfo(product));
    main.push("    </div>");
    if (posts.length) main.push(renderLog(posts, at));
    main.push("  </main>", "");

    var tail = [
      "  " + chrome.footer,
      '  <script defer src="' + lib + 'release.js"></script>',
      '  <script defer src="' + at + 'site.config.js"></script>',
      '  <script defer src="' + lib + 'site.js"></script>',
      '  <script defer src="' + lib + 'work.js"></script>',
      '  <script defer src="' + lib + 'imagesengine.js"></script>',
      /* The editor comes here too, so the corner mark is on every page of
         the site. A product page cannot save: its Edit controls send the
         owner to the catalog page, which holds the manifest. */
      '  <script defer src="' + lib + 'tool.js"></script>',
      '  <script defer src="' + lib + 'downloads.js"></script>',
      "</body>",
      "</html>",
      ""
    ];
    return head.concat(main, tail).join("\n");
  }

  /* ---------------- the reader's side of a product page ---------------- */

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  /* THE SCREENSHOT STRIP. A click on a picture opens the site's one
     lightbox on the strip's pictures, at that picture. A click that asks
     for a new tab is the reader's choice, so it is left to the browser.
     The two arrows step the strip by one picture, and show only when the
     strip holds more than it shows. */
  function wireStrip(section) {
    var strip = section.querySelector(".dl-shots");
    if (!strip || strip.getAttribute("data-dl-wired")) return;
    strip.setAttribute("data-dl-wired", "1");
    var links = Array.prototype.slice.call(strip.querySelectorAll(".dl-shot__open"));
    var imgs = links.map(function (link) { return link.querySelector("img"); }).filter(Boolean);
    links.forEach(function (link, i) {
      link.addEventListener("click", function (e) {
        if (!AMH.work || !AMH.work.lightbox || !AMH.work.itemsFromImgs) return;
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        AMH.work.lightbox.open(AMH.work.itemsFromImgs(imgs), i, { opener: link, label: "Screenshots" });
      });
    });
    var nav = section.querySelector(".dl-shots__nav");
    if (!nav) return;
    var prev = nav.querySelector('[data-dl-step="-1"]');
    var next = nav.querySelector('[data-dl-step="1"]');
    function step(direction) {
      var card = strip.querySelector(".dl-shot");
      var gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
      var by = card ? card.getBoundingClientRect().width + gap : strip.clientWidth * 0.8;
      strip.scrollBy({ left: direction * by, behavior: reducedMotion() ? "auto" : "smooth" });
    }
    function update() {
      var room = strip.scrollWidth - strip.clientWidth;
      nav.hidden = room <= 1;
      prev.disabled = strip.scrollLeft <= 1;
      next.disabled = strip.scrollLeft >= room - 1;
    }
    prev.addEventListener("click", function () { step(-1); });
    next.addEventListener("click", function () { step(1); });
    strip.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    /* a picture that arrives late changes how wide the strip is */
    imgs.forEach(function (img) { if (!img.complete) img.addEventListener("load", update, { once: true }); });
    update();
  }

  /* THE SECTIONS THAT OPEN. Each one is a native details element, so it
     opens with the keyboard and with no script. This adds the motion:
     the height runs from where it is to where it is going.

     A second press during a run turns the run round from the height it
     has reached, so quick presses never jump. The section stays open
     until a closing run ends, so its content does not vanish first, and
     the class is-closing turns the chevron back at the press. */
  var runs = [];   /* { el, anim, opening } for each run that has not ended */

  function runOf(el) {
    for (var i = 0; i < runs.length; i++) if (runs[i].el === el) return runs[i];
    return null;
  }
  function easing() {
    var value = getComputedStyle(doc.documentElement).getPropertyValue("--ease");
    return (value && value.trim()) || "cubic-bezier(.22, 1, .36, 1)";
  }
  /* The height of a closed section: its summary, and its own frame. */
  function closedHeight(details, summary) {
    var cs = getComputedStyle(details);
    return summary.getBoundingClientRect().height +
      parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) +
      parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  }
  function toggle(details, summary) {
    var run = runOf(details);
    var from = details.getBoundingClientRect().height;
    var opening = run ? !run.opening : !details.open;
    if (run) {
      runs.splice(runs.indexOf(run), 1);
      run.anim.cancel();
    }
    details.style.overflow = "hidden";
    details.style.height = "";
    details.classList.toggle("is-closing", !opening);
    if (opening) details.open = true;
    var to = opening ? details.getBoundingClientRect().height : closedHeight(details, summary);
    details.style.height = from + "px";
    var anim = details.animate([{ height: from + "px" }, { height: to + "px" }],
      { duration: DISCLOSURE_MS, easing: easing() });
    var mine = { el: details, anim: anim, opening: opening };
    runs.push(mine);
    anim.onfinish = function () { settle(mine); };
  }
  /* A run's end: a closing section closes, and the section gives its
     height back to the page. */
  function settle(run) {
    var at = runs.indexOf(run);
    if (at === -1) return;
    runs.splice(at, 1);
    if (!run.opening) run.el.open = false;
    run.el.classList.remove("is-closing");
    run.el.style.height = "";
    run.el.style.overflow = "";
  }
  function wireDisclosure(details) {
    var summary = details.firstElementChild;
    if (!summary || summary.tagName !== "SUMMARY" || details.getAttribute("data-dl-wired")) return;
    details.setAttribute("data-dl-wired", "1");
    summary.addEventListener("click", function (e) {
      /* With less motion asked for, or no animation in this browser, the
         browser opens the section itself. */
      if (reducedMotion() || typeof details.animate !== "function") return;
      e.preventDefault();
      toggle(details, summary);
    });
  }

  /* ==============================================================
     THE COMPOSER
     --------------------------------------------------------------
     The owner edits Downloads on the catalog page, with the editor
     on. Follow one release from the Add release pill to the draft:

       1. Add release opens the release form over the product form.
       2. The release form collects the version, the date, the notes
          and the files. Its Apply returns one release record to the
          product form.
       3. Apply on the product form checks the product, and writes
          it into the draft catalog.
       4. The draft goes into the composer's own database, with each
          held file under the path a publish will give it.

     Each form edits a copy. Cancel drops the copy, so the draft
     changes only at Apply.

       5. Publish (K below) takes the draft catalog and each held
          file with its path, and writes them in one bundle: into the
          repo folder, or into a zip.
       6. The publish waits until the catalog page loads with its
          stamp. Then the live check (M) lets the draft's files go.

     The blocks, in order: A the draft, B the catalog page, C a
     product page, D the product form, E its tabs, F the release
     form, G apply and remove, H the menu label, J what the two
     writes share, K publish, L rebuild, M the live check, N the
     Publish and Rebuild box, O what the blog's publish asks, and
     I the address.
     ============================================================== */

  /* ---------------- the composer's state ---------------- */

  var TOOL = null;              /* the editor kit, read at start */
  var onCatalog = false;        /* this page is downloads.html */
  var onProduct = false;        /* this page is a product page */
  var savedCatalog = null;      /* the manifest the page was served with */
  var savedProblem = "";        /* what is wrong with it, or "" */
  /* The draft: { catalog, from, at }, or null when there is none. from is
     the stamp of the saved catalog the draft started from. */
  var draft = null;
  /* THE PUBLISH THAT WAITS: { stamp, page, entries, route, at }, or null.
     A publish keeps it until the catalog page on the site carries its
     stamp: see liveCheck. page is the catalog page the publish wrote, so
     the blog's publish answers from the catalog, the label and the chrome
     of that publish. entries are the image index entries of the photos
     the publish added, which the site's index does not hold yet. */
  var waiting = null;
  var waitingRead = null;       /* the catalog in waiting.page, once read */
  /* Every download file the draft holds, by the path it will have:
     { path, name, type, bytes, blob, at }. */
  var heldFiles = {};
  var storedPaths = {};         /* the paths the database holds now */
  var draftDbOpen = null;       /* the database, as a promise of it or null */
  /* Why the draft lives on this page only, or "". A reload loses a draft
     the browser would not store. */
  var draftMemoryOnly = "";
  var draftReady = Promise.resolve();
  var form = null;              /* the open product form, or null */
  var rform = null;             /* the open release form, or null */
  var labelBox = null;          /* the open Rename menu box, or null */
  var catalogShown = null;      /* the catalog's own markup, while edit mode draws over it */
  var postsTable = null;        /* the blog's posts, as a promise, once asked for */
  var indexAsked = false;       /* the image index was asked for */

  /* THE COMPOSER'S STYLES. They join the editor's own styles, which go
     into the head only when the editor turns on, so a visitor never
     downloads them. The tokens are the theme's, and the boxes are the
     editor's ced-modal boxes. */
  var EDIT_CSS = "" +
    ".dl-ed-bar{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;margin:.6rem 0 1rem;}" +
    ".dl-product .dl-ed-bar{margin:.2rem 0 1rem;}" +
    ".dl-section__head .dl-ed-link{margin-left:auto;}" +
    ".dl-ed-link{text-decoration:none;}" +
    /* the note under the heading, while a draft waits */
    ".dl-ed-note{margin:0 0 1.2rem;padding:.8rem 1rem;border:1px dashed var(--c-yellow);border-radius:12px;" +
    "background:rgba(242,193,78,.06);font-size:.82rem;color:var(--text-soft);}" +
    ".dl-ed-note p{margin:0 0 .4rem;}" +
    ".dl-ed-note__lead{color:var(--text);font-weight:700;}" +
    ".dl-ed-note__list{margin:0 0 .5rem;padding-left:1.1rem;display:grid;gap:.2rem;overflow-wrap:anywhere;}" +
    ".dl-ed-note__warn{color:var(--c-orange);}" +
    ".dl-ed-note__btns{display:flex;gap:.4rem;}" +
    /* a card in edit mode: its Edit pill, and a tag for a draft product */
    ".dl-ed-card{position:relative;display:grid;}" +
    ".dl-ed-card>.dl-card{height:100%;}" +
    ".dl-ed-card>.ced-pill{position:absolute;top:.75rem;right:.75rem;z-index:2;}" +
    ".dl-ed-tag{position:absolute;top:.8rem;left:.8rem;z-index:2;padding:.2rem .55rem;border-radius:999px;" +
    "background:var(--bg-deep);border:1px solid var(--c-yellow);color:var(--c-yellow);font:700 .68rem var(--font);}" +
    /* the boxes */
    ".dl-ed-box{aspect-ratio:auto;}" +
    ".dl-ed-form{width:min(1080px,94vw);height:min(88vh,860px);}" +
    ".dl-ed-release-form{width:min(820px,92vw);height:min(84vh,800px);}" +
    ".dl-ed-label{width:min(520px,92vw);}" +
    ".dl-ed-job{width:min(640px,92vw);}" +
    ".dl-ed-job .dl-ed-body{padding:1rem 1.1rem .2rem;max-height:60vh;overflow:auto;gap:.5rem;}" +
    ".dl-ed-job__line{margin:0 0 .5rem;font-size:.84rem;color:var(--text-soft);line-height:1.5;overflow-wrap:anywhere;}" +
    ".dl-ed-job .dl-ed-note__lead{margin:0 0 .6rem;}" +
    ".dl-ed-job .dl-ed-note__warn{margin:0 0 .6rem;font-size:.84rem;}" +
    ".dl-ed-job .dl-ed-note__list{font-size:.78rem;max-height:12rem;overflow:auto;}" +
    ".dl-ed-sub{color:var(--muted);font-size:.78rem;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
    ".dl-ed-tabs{display:flex;gap:.15rem;padding:.25rem 1.1rem 0;border-bottom:1px solid var(--line);overflow-x:auto;flex:none;}" +
    ".dl-ed-tab{flex:none;padding:.6rem .8rem;border:0;background:none;color:var(--muted);font:600 .8rem var(--font);" +
    "cursor:pointer;border-radius:8px 8px 0 0;transition:color .2s;}" +
    ".dl-ed-tab:hover{color:var(--text);}" +
    ".dl-ed-tab[aria-selected=\"true\"]{color:var(--c-yellow);box-shadow:inset 0 -2px var(--c-yellow);}" +
    ".dl-ed-tab:focus-visible{outline:2px solid var(--c-yellow);outline-offset:-3px;}" +
    ".dl-ed-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;}" +
    ".dl-ed-label .dl-ed-body{padding:1rem 1.1rem .2rem;}" +
    ".dl-ed-pane{flex:1 1 auto;min-height:0;overflow:auto;padding:1rem 1.1rem;display:flex;flex-direction:column;gap:.85rem;}" +
    ".dl-ed-pane:focus{outline:none;}" +
    /* fields */
    ".dl-ed-field{display:flex;flex-direction:column;gap:.3rem;min-width:0;font-size:.8rem;color:var(--text-soft);}" +
    ".dl-ed-field__name{font-weight:700;color:var(--text);}" +
    ".dl-ed-hint{color:var(--muted);font-size:.74rem;line-height:1.5;}" +
    ".dl-ed-input{width:100%;box-sizing:border-box;background:var(--bg-deep);color:var(--text);border:1px solid var(--line);" +
    "border-radius:8px;padding:.5rem .6rem;font:400 .88rem/1.45 var(--font);}" +
    ".dl-ed-input:focus-visible{outline:2px solid var(--accent);outline-offset:1px;}" +
    /* the region editor's textarea rule is for its one big box; these are form fields */
    ".dl-ed-box textarea.dl-ed-input{margin:0;flex:none;min-height:0;resize:vertical;white-space:pre-wrap;}" +
    ".dl-ed-box textarea[data-dl^=\"section-body\"]{min-height:9rem;font:12.5px/1.55 Consolas,'Courier New',monospace;}" +
    ".dl-ed-tools{padding:0;}" +
    ".dl-ed-check{display:flex;align-items:center;gap:.5rem;font-size:.84rem;color:var(--text-soft);cursor:pointer;}" +
    ".dl-ed-check input{accent-color:var(--c-yellow);width:1rem;height:1rem;}" +
    ".dl-ed-pair{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:.8rem;}" +
    ".dl-ed-head{display:flex;align-items:center;justify-content:space-between;gap:.6rem;margin-top:.3rem;}" +
    ".dl-ed-head h3{margin:0;font-size:.95rem;color:var(--text);}" +
    ".dl-ed-note-line{margin:0;font-size:.78rem;color:var(--muted);line-height:1.5;}" +
    ".dl-ed-note-line.is-warn,.dl-ed-picked .is-warn{color:var(--c-orange);}" +
    ".dl-ed-note-line.is-fixed{color:var(--text-soft);overflow-wrap:anywhere;}" +
    /* rows: an image, a section, a release, a file */
    ".dl-ed-list{display:flex;flex-direction:column;gap:.5rem;}" +
    ".dl-ed-card-row{display:flex;flex-direction:column;gap:.65rem;padding:.8rem;border:1px solid var(--line);" +
    "border-radius:10px;background:rgba(255,255,255,.02);}" +
    ".dl-ed-row-head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;color:var(--text);font-size:.85rem;}" +
    ".dl-ed-moves,.dl-ed-acts{display:inline-flex;flex-wrap:wrap;align-items:center;gap:.35rem;}" +
    ".dl-ed-image{display:grid;grid-template-columns:160px minmax(0,1fr);gap:.8rem;align-items:start;}" +
    ".dl-ed-thumb{width:160px;aspect-ratio:16/10;object-fit:cover;border-radius:8px;border:1px solid var(--line);" +
    "background:var(--panel-2);display:block;}" +
    ".dl-ed-thumb.is-missing{display:grid;place-items:center;padding:.5rem;box-sizing:border-box;text-align:center;" +
    "color:var(--c-orange);font-size:.72rem;overflow-wrap:anywhere;}" +
    ".dl-ed-image__fields{display:flex;flex-direction:column;gap:.6rem;min-width:0;}" +
    ".dl-ed-release{flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;}" +
    ".dl-ed-release__words{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;color:var(--text);}" +
    ".dl-ed-source{display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;}" +
    ".dl-ed-picked{font-size:.8rem;color:var(--text-soft);overflow-wrap:anywhere;}" +
    ".dl-ed-file-input{font-size:.8rem;color:var(--text-soft);}" +
    ".dl-ed-file-input[hidden]{display:none;}" +
    ".dl-ed-info-preview{padding:.2rem 1rem;}" +
    /* the Development Log */
    ".dl-ed-chips{display:flex;flex-wrap:wrap;gap:.35rem;}" +
    ".dl-ed-chip{padding:.25rem .6rem;border-radius:999px;border:1px solid var(--line);background:none;" +
    "color:var(--text-soft);font:600 .72rem var(--font);cursor:pointer;}" +
    ".dl-ed-chip:hover{border-color:var(--c-yellow);color:var(--text);}" +
    ".dl-ed-posts{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.4rem;font-size:.85rem;}" +
    ".dl-ed-posts a{color:var(--accent-bright);}" +
    /* the preview */
    ".dl-ed-pvbar{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem;}" +
    ".dl-ed-pvbar [aria-pressed=\"true\"]{border-color:var(--accent);color:var(--text);background:var(--panel-2);}" +
    ".dl-ed-stage{flex:1 0 auto;min-height:340px;display:flex;justify-content:center;align-items:flex-start;" +
    "padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--bg-deep);}" +
    ".dl-ed-frame{flex:none;overflow:hidden;border-radius:8px;box-shadow:0 18px 40px -24px rgba(0,0,0,.9);}" +
    ".dl-ed-frame--phone{border-radius:22px;border:1px solid var(--line);}" +
    ".dl-ed-frame iframe{display:block;border:0;transform-origin:0 0;background:var(--bg);}" +
    "@media (max-width:640px){.dl-ed-pair,.dl-ed-image{grid-template-columns:minmax(0,1fr);}" +
    ".dl-ed-thumb{width:100%;}.dl-ed-form,.dl-ed-release-form{height:92vh;}}";

  /* ---------------- A. the draft and its held files ---------------- */

  var MEMORY_WORDS = "This browser would not store the draft, so it is held on this page only. " +
    "A reload or a visit to another page loses it.";

  /* The database, opened once. Resolves null when the browser refuses
     one: a private window can, and so can a page opened from disk. An
     open with no answer after DRAFT_DB_WAIT_MS counts as refused, and a
     connection that comes after that is closed unused. */
  function draftDb() {
    if (draftDbOpen) return draftDbOpen;
    draftDbOpen = new Promise(function (resolve) {
      var ask;
      try { ask = window.indexedDB.open(DRAFT_DB, DRAFT_DB_V); }
      catch (err) { resolve(null); return; }
      /* The first answer counts. A connection that comes after another
         answer is closed, because nothing holds it. */
      var settled = false;
      var settle = function (db) {
        if (settled) { if (db) db.close(); return; }
        settled = true;
        window.clearTimeout(timer);
        resolve(db);
      };
      var timer = window.setTimeout(function () {
        console.warn("[downloads] the browser's storage did not answer in " + DRAFT_DB_WAIT_MS / 1000 +
          " seconds, so the draft is held on this page only.");
        settle(null);
      }, DRAFT_DB_WAIT_MS);
      ask.onupgradeneeded = function () {
        var db = ask.result;
        if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      };
      ask.onsuccess = function () { settle(ask.result); };
      ask.onerror = function () { settle(null); };
      ask.onblocked = function () { settle(null); };
    });
    return draftDbOpen;
  }

  /* One transaction over both stores. work(stores) makes its requests and
     returns them; the promise resolves with what work returned once every
     request is done, and rejects when the browser refuses the write. */
  function draftRun(mode, work) {
    return draftDb().then(function (db) {
      if (!db) throw new Error("no database");
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(["state", "files"], mode);
        var out = work({ state: tx.objectStore("state"), files: tx.objectStore("files") });
        tx.oncomplete = function () { resolve(out); };
        tx.onerror = function () { reject(tx.error || new Error("the browser refused the write")); };
        tx.onabort = function () { reject(tx.error || new Error("the browser refused the write")); };
      });
    });
  }

  /* Read the draft back after a reload or a visit to another page. The
     image engine's photos come back from its own store at the same time,
     so the draft's banner and screenshots can be found. Never rejects. */
  function draftRestore() {
    var photos = AMH.images.recall ? AMH.images.recall() : Promise.resolve();
    var stored = draftRun("readonly", function (st) {
      return { state: st.state.get("draft"), waits: st.state.get("waiting"), files: st.files.getAll() };
    }).then(function (got) {
      var state = got.state.result;
      if (state && state.catalog) {
        draft = { catalog: manifestNormal(state.catalog), from: textOf(state.from), at: countOf(state.at) };
      }
      var w = got.waits.result;
      if (w && w.stamp && typeof w.page === "string") {
        waiting = { stamp: w.stamp, page: w.page, entries: Array.isArray(w.entries) ? w.entries : [],
                    route: textOf(w.route), at: countOf(w.at) };
      }
      (got.files.result || []).forEach(function (row) {
        if (!row || !row.path || !row.blob) return;
        heldFiles[row.path] = row;
        storedPaths[row.path] = true;
      });
    }, function () {
      draftMemoryOnly = MEMORY_WORDS;
    });
    return Promise.all([photos, stored]).then(function () {
      if (draft) keepSync();
    }, function () {});
  }

  /* Write the draft and its files. Only what changed is written: a held
     file is put once, and taken out when the draft stops naming it.
     Resolves false when the browser refused, and the draft then lives on
     this page only. */
  function draftSave() {
    if (draftMemoryOnly) return Promise.resolve(false);
    var put = Object.keys(heldFiles).filter(function (path) { return !storedPaths[path]; });
    var gone = Object.keys(storedPaths).filter(function (path) { return !heldFiles[path]; });
    return draftRun("readwrite", function (st) {
      if (draft) {
        st.state.put({ catalog: draft.catalog, from: draft.from, at: draft.at }, "draft");
      } else {
        st.state.delete("draft");
      }
      if (waiting) st.state.put(waiting, "waiting");
      else st.state.delete("waiting");
      put.forEach(function (path) { st.files.put(heldFiles[path], path); });
      gone.forEach(function (path) { st.files.delete(path); });
      return null;
    }).then(function () {
      put.forEach(function (path) { storedPaths[path] = true; });
      gone.forEach(function (path) { delete storedPaths[path]; });
      return true;
    }, function (err) {
      draftMemoryOnly = MEMORY_WORDS + " (" + (err && err.message ? err.message : "no storage") + ")";
      console.warn("[downloads] " + draftMemoryOnly);
      return false;
    });
  }

  /* The draft, made from the saved catalog at the first change. */
  function draftBegin() {
    if (!draft) {
      draft = { catalog: copyOf(savedCatalog), from: savedCatalog.stamp, at: Date.now() };
    }
    return draft;
  }

  /* The catalog of the publish that waits, read once from the page it
     wrote. */
  function waitingCatalog() {
    if (!waiting) return null;
    if (!waitingRead || waitingRead.stamp !== waiting.stamp) {
      waitingRead = { stamp: waiting.stamp, rec: manifestInSource(waiting.page).rec };
    }
    return waitingRead.rec;
  }
  /* The catalog stamps this page knows: the saved catalog's, and the one
     of a publish that waits. The editor's folder check reads them. */
  function stampsKnown() {
    var out = [];
    if (savedCatalog) out.push(savedCatalog.stamp);
    if (waiting && out.indexOf(waiting.stamp) === -1) out.push(waiting.stamp);
    return out;
  }

  /* The catalog the owner sees: the draft's, or the saved one. */
  function catalogNow() { return draft ? draft.catalog : savedCatalog; }

  /* Every product with this id, compared without case. */
  function productIn(catalog, id) {
    var want = String(id || "").toLowerCase();
    var hit = null;
    (catalog.products || []).forEach(function (p) { if (p.id.toLowerCase() === want) hit = p; });
    return hit;
  }

  /* Every local file path a catalog names. */
  function filePathsOf(catalog) {
    var out = {};
    (catalog.products || []).forEach(function (p) {
      p.releases.forEach(function (r) {
        r.files.forEach(function (f) { if (f.path) out[f.path] = true; });
      });
    });
    return out;
  }

  /* Every image base path a catalog names: banners, then screenshots. */
  function imagesOf(catalog) {
    var out = [];
    (catalog.products || []).forEach(function (p) {
      if (p.banner) out.push(p.banner.image);
      p.screenshots.forEach(function (s) { out.push(s.image); });
    });
    return out;
  }

  /* A file a publish has written keeps its path and its bytes. Those are
     the files the saved catalog names. */
  function isPublished(path) { return !!(path && filePathsOf(savedCatalog)[path]); }

  /* Take out every held file that the draft does not name, and every held
     file that is published already. */
  function heldTrim() {
    var named = draft ? filePathsOf(draft.catalog) : {};
    Object.keys(heldFiles).forEach(function (path) {
      if (!named[path] || isPublished(path)) delete heldFiles[path];
    });
  }

  /* The files the draft names that the site does not hold and this
     browser does not hold either. Each one has to be selected again. */
  function missingFiles() {
    if (!draft) return [];
    return Object.keys(filePathsOf(draft.catalog)).filter(function (path) {
      return !heldFiles[path] && !isPublished(path);
    }).sort();
  }

  /* A photo is found when the image engine holds it, or when the image
     index says the site holds it. Before the index loads, a photo is not
     called missing. */
  function photoFound(base) {
    if (AMH.images.photo(base)) return true;
    var index = AMH.images.index && AMH.images.index.get ? AMH.images.index.get() : null;
    if (!index) return true;
    return !!imagesFrom(index)[base];
  }
  function missingPhotos() {
    if (!draft) return [];
    return imagesOf(draft.catalog).filter(function (base) { return !photoFound(base); });
  }

  /* The editor's keep list: every photo the draft names, and every photo
     the open form took. The editor lets go of every other photo, on every
     page, so a photo edit on another page cannot take one of these. */
  function keepSync() {
    if (!TOOL || !TOOL.keepPhotos) return;
    var bases = draft ? imagesOf(draft.catalog) : [];
    if (form) Object.keys(form.photos).forEach(function (base) { bases.push(base); });
    var seen = {};
    TOOL.keepPhotos(KEEP_OWNER, bases.filter(function (b) {
      if (seen[b] || !AMH.images.photo(b)) return false;
      seen[b] = true;
      return true;
    }));
  }

  /* After every change to the draft: the keep list, the held files, the
     database, and the catalog page. */
  function draftChanged() {
    if (draft) draft.at = Date.now();
    heldTrim();
    keepSync();
    if (TOOL && TOOL.armGuard) TOOL.armGuard();
    drawCatalogPage();
    return draftSave().then(function (stored) {
      if (!stored) drawCatalogPage();
      return stored;
    });
  }

  /* Discard the draft, its held files, and its photos, after asking. */
  function draftDiscard() {
    if (!draft) return Promise.resolve(false);
    return TOOL.ask({
      tag: "DRAFT", title: "Discard the Downloads draft?", danger: true,
      lines: ["Every change since the last publish goes: products, releases, the files the draft holds, and its images.",
              "The menu label is an edit of its own, and it stays."],
      yes: "Discard draft", no: "Keep it"
    }).then(function (yes) {
      if (!yes) return false;
      if (form) formClose(true);
      draft = null;
      heldFiles = {};
      return draftChanged().then(function () { return true; });
    });
  }

  /* ---------------- B. the catalog page in edit mode ---------------- */

  function editorOn() { return !!(TOOL && TOOL.editorOn && TOOL.editorOn()); }

  /* The menu label as this page shows it now. The shared region
     nav-downloads holds it, and a blank region reads Downloads. */
  function labelOnPage() {
    var walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT, null, false);
    var node;
    while ((node = walk.nextNode())) {
      if (node.nodeValue.trim() !== "[edit:" + LABEL_SLUG + "]") continue;
      var el = node.nextSibling;
      while (el && el.nodeType !== 1) el = el.nextSibling;
      var words = el ? el.textContent.replace(/\s+/g, " ").trim() : "";
      return words || DEFAULT_LABEL;
    }
    return DEFAULT_LABEL;
  }

  /* The catalog heading follows the label. A publish writes it into the
     file; this keeps the screen in step until then. */
  function headingSync() {
    var h1 = doc.getElementById("downloadsTitle");
    var label = labelOnPage();
    if (h1 && h1.textContent !== label) h1.textContent = label;
  }

  /* The images a render reads: the image index's entries, and each photo
     this browser holds, on its temporary URLs. */
  function imagesNow() {
    var index = AMH.images.index && AMH.images.index.get ? AMH.images.index.get() : null;
    var out = imagesFrom(index);
    (AMH.images.list ? AMH.images.list() : []).forEach(function (row) {
      var photo = AMH.images.photo(row.base);
      if (photo && photo.urls && photo.urls.hd) out[row.base] = { preview: AMH.images.preview(photo) };
    });
    return out;
  }

  /* The end of one marked region: its closing comment. */
  function regionEnd(el, slug) {
    var node = el;
    while (node && !(node.nodeType === 8 && node.nodeValue.trim() === "[/edit:" + slug + "]")) node = node.nextSibling;
    return node || el;
  }

  /* The product id a card links to. */
  function cardProductId(card) {
    var m = /(?:^|\/)downloads\/([^\/?#]+)\.html/.exec(card.getAttribute("href") || "");
    return m ? decodeURIComponent(m[1]) : "";
  }

  /* Draw the catalog page for the editor's state. With the editor on:
     the controls beside the heading, the draft's note, and the cards from
     the draft, each with its Edit pill. With the editor off: the page as
     it was served. */
  function drawCatalogPage() {
    if (!onCatalog) return;
    headingSync();
    var catalogEl = doc.getElementById("downloadsCatalog");
    Array.prototype.forEach.call(doc.querySelectorAll(".dl-ed-bar, .dl-ed-note"), function (n) { n.remove(); });
    if (!editorOn()) {
      if (catalogEl && catalogShown !== null) { catalogEl.innerHTML = catalogShown; catalogShown = null; }
      return;
    }
    if (!catalogEl) return;
    /* The image index says which photos the site holds. The note can name
       a missing photo only once the index is here, so the page is drawn
       again when it arrives. It is asked for once. */
    if (!indexAsked && AMH.images.index && AMH.images.index.load && !AMH.images.index.get()) {
      indexAsked = true;
      AMH.images.index.load().then(function () { if (editorOn()) drawCatalogPage(); }, function () {});
    }
    if (catalogShown === null) catalogShown = catalogEl.innerHTML;
    catalogEl.innerHTML = draft
      ? renderCatalog(draft.catalog.products, { images: imagesNow() }, "")
      : catalogShown;
    decorateCards(catalogEl);
    drawControls();
    drawDraftNote();
  }

  /* New product, Rename menu and Rebuild, beside the heading. */
  function drawControls() {
    var h1 = doc.getElementById("downloadsTitle");
    if (!h1) return;
    var bar = make("div", "dl-ed-bar");
    bar.appendChild(TOOL.pill("New product", TOOL.icon.plus, function () { composerOpen(null, ""); }));
    bar.appendChild(TOOL.pill("Rename menu", TOOL.icon.pencil, labelOpen));
    var again = TOOL.pill("Rebuild", TOOL.icon.pencil, function () { jobOpen("rebuild", {}); });
    again.title = "Write the catalog and every product page again from the saved catalog";
    bar.appendChild(again);
    var end = regionEnd(h1, "downloads-h1");
    end.parentNode.insertBefore(bar, end.nextSibling);
  }

  /* Each card gets an Edit pill. A card for a product with no page yet
     opens the composer on that product, because its link leads nowhere
     until the first publish. */
  function decorateCards(catalogEl) {
    Array.prototype.forEach.call(catalogEl.querySelectorAll("a.dl-card"), function (card) {
      var id = cardProductId(card);
      if (!id) return;
      var holder = make("div", "dl-ed-card");
      card.parentNode.insertBefore(holder, card);
      holder.appendChild(card);
      var pill = TOOL.pill("Edit", TOOL.icon.pencil, function () { composerOpen(id, ""); });
      pill.setAttribute("aria-label", "Edit " + (card.querySelector(".dl-card__title") || card).textContent.trim());
      holder.appendChild(pill);
      if (!productIn(savedCatalog, id)) {
        holder.appendChild(make("span", "dl-ed-tag", "Not published"));
        card.addEventListener("click", function (e) { e.preventDefault(); composerOpen(id, ""); });
      }
    });
  }

  /* WHAT A PUBLISH WILL WRITE, for the note. A publish is made from the
     whole draft, so it writes every product page. */
  function publishPlan() {
    var plan = { pages: [CATALOG_PAGE], files: [], photos: [], removed: [], label: false };
    var catalog = draft ? draft.catalog : waiting ? waitingCatalog() : savedCatalog;
    catalog.products.forEach(function (p) { plan.pages.push(productPath(p.id)); });
    if (!draft) return plan;
    savedCatalog.products.forEach(function (p) {
      if (!productIn(draft.catalog, p.id)) plan.removed.push(p.title || p.id);
    });
    plan.files = Object.keys(heldFiles).sort();
    plan.photos = imagesOf(draft.catalog).filter(function (base) { return !!AMH.images.photo(base); });
    return plan;
  }

  /* The note under the heading while a draft, a label or a publish waits:
     what a publish will write, what is missing, Publish and Discard draft. */
  function drawDraftNote() {
    /* The menu label and the heading the page was served with differ when
       a save carried a new label to the pages and no publish has written
       the heading yet. */
    var drift = !labelWaits() && servedHeading && servedHeading !== servedLabel;
    if (!draft && !draftMemoryOnly && !waiting && !drift && !labelWaits()) return;
    var bar = doc.querySelector(".dl-ed-bar");
    if (!bar) return;
    var note = make("div", "dl-ed-note");
    note.setAttribute("role", "status");
    if (waiting) {
      note.appendChild(make("p", "dl-ed-note__lead", "A publish waits: stamp " + waiting.stamp + ", by the " +
        waiting.route + " route. Commit and push it, then reload this page. The draft and its files stay in this " +
        "browser until the page carries that stamp."));
    }
    if (drift) {
      note.appendChild(make("p", "", "The menu says " + servedLabel + " and this heading says " + servedHeading +
        ". Rebuild carries the label to the heading and to every product page."));
    }
    if (!draft && labelWaits()) {
      note.appendChild(make("p", "", "The menu label " + labelOnPage() + " waits as an edit. Publish carries it to " +
        "every page, to the heading and to every product page."));
    }
    if (draft) {
      var plan = publishPlan();
      note.appendChild(make("p", "dl-ed-note__lead", "A Downloads draft waits. Nothing is on the site until a publish writes it."));
      var list = make("ul", "dl-ed-note__list");
      var add = function (words) { list.appendChild(make("li", "", words)); };
      add("Pages: " + plan.pages.join(", ") + ".");
      if (plan.files.length) add("Files: " + plan.files.join(", ") + ".");
      if (plan.photos.length) {
        add("Images: " + plan.photos.length + (plan.photos.length === 1 ? " image" : " images") +
          " in img/work/, three files each.");
      }
      if (plan.removed.length) add("Taken out of the catalog: " + plan.removed.join(", ") + ".");
      var lost = missingFiles().concat(missingPhotos());
      if (lost.length) add("Missing from this browser, so select them again in the product's form: " + lost.join(", ") + ".");
      if (draft.from !== savedCatalog.stamp) {
        add("The catalog on the site changed after this draft started. Check the draft before a publish.");
      }
      note.appendChild(list);
    }
    if (draftMemoryOnly) note.appendChild(make("p", "dl-ed-note__warn", draftMemoryOnly));
    if (draft || labelWaits()) {
      var row = make("div", "dl-ed-note__btns");
      row.appendChild(edButton(waiting ? "Publish again" : "Publish", "ced-btn--accent", function () { jobOpen("publish", {}); }));
      if (draft) row.appendChild(edButton("Discard draft", "ced-btn--danger", draftDiscard));
      note.appendChild(row);
    }
    bar.parentNode.insertBefore(note, bar.nextSibling);
  }

  /* ---------------- C. a product page in edit mode ---------------- */

  /* The product a product page shows, from its address. */
  function productIdHere() {
    var m = /^downloads\/([^\/]+)\.html$/.exec(AMH.site.pagePath());
    return m ? decodeURIComponent(m[1]) : "";
  }

  /* The catalog page, asked to open the composer on this product. */
  function editAddress(id, tab, addRelease) {
    return AMH.site.prefix() + CATALOG_PAGE + "?" + ASK_EDIT + "=" + encodeURIComponent(id) +
      (tab ? "&" + ASK_TAB + "=" + tab : "") + (addRelease ? "&" + ASK_ADD + "=release" : "");
  }
  function editLink(label, icon, href) {
    var a = make("a", "ced-pill dl-ed-link");
    a.href = href;
    a.innerHTML = icon;
    a.appendChild(doc.createTextNode(label));
    return a;
  }

  /* Edit product and Add release under the crumb, and one link for each
     section. Each is a link to the catalog page, which holds the source. */
  function drawProductLinks(on) {
    Array.prototype.forEach.call(doc.querySelectorAll(".dl-ed-link, .dl-ed-bar"), function (n) { n.remove(); });
    if (!on) return;
    var id = productIdHere();
    if (!id) return;
    var crumb = doc.querySelector(".dl-crumb");
    if (crumb) {
      var bar = make("div", "dl-ed-bar");
      bar.appendChild(editLink("Edit product", TOOL.icon.pencil, editAddress(id, "details", false)));
      bar.appendChild(editLink("Add release", TOOL.icon.plus, editAddress(id, "releases", true)));
      crumb.parentNode.insertBefore(bar, crumb.nextSibling);
    }
    [["screenshots", "images", "Edit screenshots"], ["downloads", "releases", "Edit releases"],
     ["information", "info", "Edit sections"], ["devlog", "log", "Edit blog tags"]].forEach(function (one) {
      var head = doc.querySelector("#" + one[0] + " .dl-section__head");
      if (head) head.appendChild(editLink(one[2], TOOL.icon.pencil, editAddress(id, one[1], false)));
    });
  }

  /* ---------------- D. the product form ---------------- */

  /* A new product, as the form starts it. The hero button starts on. */
  function productBlank() {
    return productNormal({ id: "", title: "", heroButton: true });
  }

  /* The tabs this site has. */
  function formTabs() {
    var blog = AMH.config.blog === true && !!AMH.search;
    return FORM_TABS.filter(function (t) { return t[0] !== "log" || blog; });
  }
  function tabKnown(tab) {
    return formTabs().some(function (t) { return t[0] === tab; });
  }

  /* Every id a new product must not take: the products of the draft and
     of the saved catalog, and every retired id. */
  function idsTaken() {
    var out = [];
    [savedCatalog, catalogNow()].forEach(function (c) {
      c.products.forEach(function (p) { out.push(p.id); });
      c.retired.forEach(function (id) { out.push(id); });
    });
    return out;
  }

  /* The id a new product will get at Apply, from its title. */
  function idSuggested(product) {
    return product.id || idFree(idFrom(product.title, "product"), idsTaken());
  }

  /* What the composer opens on. Returns a sentence for the console. */
  function composerOpen(id, tab) {
    if (!onCatalog) return "the Downloads composer lives on " + CATALOG_PAGE;
    if (rform || labelBox) return "close the open box first";
    var wanted = tabKnown(tab) ? tab : "details";
    if (form) {
      if ((id || "") === (form.product.id || "")) { formTab(wanted); return "the product form is open"; }
      say("Apply or cancel this product before you open another.", true);
      return "another product is open";
    }
    var found = id ? productIn(catalogNow(), id) : null;
    if (id && !found) {
      console.warn("[downloads] no product has the id " + id + ".");
      return "no product has the id " + id;
    }
    TOOL.injectStyles();
    formBuild(found ? copyOf(found) : productBlank(), !found, wanted);
    return found ? "editing " + found.id : "new product";
  }

  /* One button in the editor's own shape. */
  function edButton(label, cls, fn) {
    var b = make("button", "ced-btn" + (cls ? " " + cls : ""), label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  /* Everything in a box that takes focus, in order, for its Tab ring. */
  function focusables(box) {
    return Array.prototype.filter.call(
      box.querySelectorAll("a[href], button, input, select, textarea, [tabindex]"),
      function (node) {
        return node.tabIndex !== -1 && !node.disabled && !node.hidden &&
          (node.offsetWidth > 0 || node.offsetHeight > 0);
      });
  }
  /* The box says aria-modal, so Tab stays in it. */
  function trapTab(box, e) {
    if (e.key !== "Tab") return;
    var ring = focusables(box);
    if (!ring.length) return;
    var at = ring.indexOf(doc.activeElement);
    var next = at === -1 ? 0 : (at + (e.shiftKey ? -1 : 1) + ring.length) % ring.length;
    e.preventDefault();
    ring[next].focus();
  }

  /* A box in the editor's frame: the head, the close mark, a body, a
     status line and a button row. The editor's scrim and its Escape
     stack serve it, so a box over a box closes one at a time. */
  function boxBuild(o) {
    var box = make("div", "ced-modal dl-ed-box " + (o.cls || ""));
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    var head = make("div", "ced-modal__head");
    head.appendChild(make("span", "ced-b", o.tag));
    var title = make("span", "ced-slug", o.title);
    title.id = "dlEd" + o.tag.replace(/\W/g, "") + "Title";
    box.setAttribute("aria-labelledby", title.id);
    head.appendChild(title);
    if (o.sub) head.appendChild(make("span", "dl-ed-sub", o.sub));
    box.appendChild(head);
    var x = make("button", "ced-modal__x");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.title = "Close";
    x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/>' +
      '<line x1="18" y1="6" x2="6" y2="18"/></svg>';
    x.addEventListener("click", o.onClose);
    box.appendChild(x);
    var body = make("div", "dl-ed-body");
    var status = make("div", "ced-modal__status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    var btns = make("div", "ced-modal__btns");
    box.addEventListener("keydown", function (e) { trapTab(box, e); });
    return { box: box, head: head, title: title, body: body, status: status, btns: btns,
             show: function () {
               box.appendChild(body);
               box.appendChild(status);
               box.appendChild(btns);
               TOOL.scrimUp();
               doc.body.appendChild(box);
               TOOL.dialogUp(o.onClose);
               if (TOOL.grip) TOOL.grip(box);
             },
             hide: function () {
               TOOL.dialogDown(o.onClose);
               TOOL.scrimDown();
               if (box.parentNode) box.parentNode.removeChild(box);
             } };
  }

  /* A line in the open form's status. warn paints it as a refusal. */
  function say(words, warn) {
    var target = rform ? rform.ui.status : form ? form.ui.status : null;
    if (!target) { if (words) console.info("[downloads] " + words); return; }
    target.textContent = words || "";
    target.classList.toggle("is-warn", !!warn);
  }

  /* Build the product form and put it on screen. */
  function formBuild(product, isNew, tab) {
    var opener = doc.activeElement;
    var ui = boxBuild({
      tag: "DOWNLOADS", cls: "dl-ed-form",
      title: isNew ? "New product" : "Edit product",
      sub: isNew ? "" : product.title,
      onClose: function () { formRequestClose(); }
    });
    form = { ui: ui, product: product, isNew: isNew, tab: tab, changed: false,
             photos: {}, picks: {}, chain: Promise.resolve(), opener: opener, pvView: "desktop",
             pvWatch: null, logTimer: 0, infoTimer: 0 };

    var tabs = make("div", "dl-ed-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Product sections");
    form.tabButtons = formTabs().map(function (t) {
      var b = make("button", "dl-ed-tab", t[1]);
      b.type = "button";
      b.id = "dlEdTab-" + t[0];
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", "dlEdPane");
      b.setAttribute("data-tab", t[0]);
      b.addEventListener("click", function () { formTab(t[0]); });
      tabs.appendChild(b);
      return b;
    });
    /* The arrow keys move along the tabs, as a tab list does. */
    tabs.addEventListener("keydown", function (e) {
      var keys = { ArrowLeft: -1, ArrowRight: 1, Home: "first", End: "last" };
      if (!(e.key in keys)) return;
      e.preventDefault();
      var list = form.tabButtons;
      var at = list.indexOf(doc.activeElement);
      var to = keys[e.key] === "first" ? 0 : keys[e.key] === "last" ? list.length - 1
        : (Math.max(0, at) + keys[e.key] + list.length) % list.length;
      formTab(list[to].getAttribute("data-tab"));
      list[to].focus();
    });
    form.pane = make("div", "dl-ed-pane");
    form.pane.id = "dlEdPane";
    form.pane.setAttribute("role", "tabpanel");
    ui.body.appendChild(form.pane);

    if (!isNew) {
      var remove = edButton("Remove product", "ced-btn--danger", productRemove);
      ui.btns.appendChild(remove);
    }
    ui.btns.appendChild(make("span", "ced-spacer"));
    ui.btns.appendChild(edButton("Cancel", "", function () { formRequestClose(); }));
    ui.btns.appendChild(edButton("Apply", "ced-btn--accent", productApply));
    ui.box.appendChild(tabs);
    ui.show();
    formTab(tab);
    var first = tab === "details" ? form.pane.querySelector("input") : form.tabButtons.filter(function (b) {
      return b.getAttribute("data-tab") === tab;
    })[0];
    if (first) first.focus();
    say(isNew ? "A new product is in the draft at Apply. Its page is written at its first publish." : "");
  }

  /* Show one tab. */
  function formTab(tab) {
    if (!form) return;
    form.tab = tabKnown(tab) ? tab : "details";
    previewStop();
    form.tabButtons.forEach(function (b) {
      var on = b.getAttribute("data-tab") === form.tab;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    });
    form.pane.setAttribute("aria-labelledby", "dlEdTab-" + form.tab);
    formDraw();
  }

  /* Draw the open tab again from the form's copy. focusSel names the
     control that takes focus after the draw. */
  function formDraw(focusSel) {
    if (!form) return;
    var top = form.pane.scrollTop;
    form.pane.innerHTML = "";
    TAB_DRAW[form.tab](form.pane);
    form.pane.scrollTop = top;
    if (focusSel) {
      var target = form.pane.querySelector(focusSel);
      if (target) target.focus();
    }
  }

  function formTouched() { if (form) form.changed = true; }

  /* Close the form. discard is true when the form's changes are dropped.
     The photos the form took and the draft does not name are let go. */
  function formClose(discard) {
    if (!form) return;
    previewStop();
    if (rform) releaseClose();
    var opener = form.opener;
    form.ui.hide();
    form = null;
    keepSync();
    if (discard) drawCatalogPage();
    if (opener && opener.isConnected && opener.focus) opener.focus();
  }

  /* The close mark, Escape and Cancel. A form with changes asks first. */
  function formRequestClose() {
    if (!form) return;
    if (rform) { releaseRequestClose(); return; }
    if (!form.changed) { formClose(true); return; }
    TOOL.ask({
      tag: "CHECK", title: "Close the form and drop its changes?", danger: true,
      lines: ["The draft keeps what it held before this form opened."],
      yes: "Drop changes", no: "Keep editing"
    }).then(function (yes) { if (yes) formClose(true); });
  }

  /* ---------------- E. the tabs ---------------- */

  /* A labelled field. control is the input; hint is a line under it. */
  function field(labelText, control, hint) {
    var wrap = make("label", "dl-ed-field");
    wrap.appendChild(make("span", "dl-ed-field__name", labelText));
    wrap.appendChild(control);
    if (hint) wrap.appendChild(make("span", "dl-ed-hint", hint));
    return wrap;
  }
  function textInput(value, onInput, o) {
    var opts = o || {};
    var input = make(opts.area ? "textarea" : "input", "dl-ed-input");
    if (!opts.area) input.type = opts.type || "text";
    if (opts.rows) input.rows = opts.rows;
    if (opts.max) input.maxLength = opts.max;
    if (opts.placeholder) input.placeholder = opts.placeholder;
    if (opts.data) input.setAttribute("data-dl", opts.data);
    input.value = value || "";
    input.addEventListener("input", function () { onInput(input.value, input); formTouched(); });
    return input;
  }
  function heading(text, more) {
    var row = make("div", "dl-ed-head");
    row.appendChild(make("h3", "", text));
    (more || []).forEach(function (node) { row.appendChild(node); });
    return row;
  }
  function note(text, cls) { return make("p", "dl-ed-note-line" + (cls ? " " + cls : ""), text); }

  /* Up, down and remove, for one row of an ordered list. */
  function rowMoves(list, at, noun, redraw) {
    var row = make("span", "dl-ed-moves");
    function move(by) {
      var to = at + by;
      if (to < 0 || to >= list.length) return;
      var one = list.splice(at, 1)[0];
      list.splice(to, 0, one);
      formTouched();
      redraw('[data-dl-move="' + to + (by < 0 ? "-up" : "-down") + '"]');
    }
    var up = TOOL.pill("Move " + noun + " " + (at + 1) + " up", TOOL.icon.up, function () { move(-1); }, true);
    up.disabled = at === 0;
    up.setAttribute("data-dl-move", at + "-up");
    var down = TOOL.pill("Move " + noun + " " + (at + 1) + " down", TOOL.icon.down, function () { move(1); }, true);
    down.disabled = at === list.length - 1;
    down.setAttribute("data-dl-move", at + "-down");
    row.appendChild(up);
    row.appendChild(down);
    return row;
  }

  /* DETAILS: the words of the hero and the card. */
  function drawDetails(pane) {
    var p = form.product;
    var address = make("p", "dl-ed-hint");
    function addressSay() {
      address.textContent = form.isNew
        ? "Address after Apply: " + productPath(idSuggested(p)) + ". It stays the same when the title changes."
        : "Address: " + productPath(p.id) + ". It is permanent.";
    }
    pane.appendChild(field("Title", textInput(p.title, function (v) { p.title = v; addressSay(); },
      { max: 90, data: "title" })));
    addressSay();
    pane.appendChild(address);
    pane.appendChild(field("Tagline", textInput(p.tagline, function (v) { p.tagline = v; },
      { max: 140, data: "tagline" }), "Optional. One line under the title."));
    pane.appendChild(field("Short description", textInput(p.description, function (v) { p.description = v; },
      { area: true, rows: 3, max: 700, data: "description" }), "The card and the hero show it."));
    var check = make("label", "dl-ed-check");
    var box = make("input");
    box.type = "checkbox";
    box.checked = p.heroButton !== false;
    box.setAttribute("data-dl", "heroButton");
    box.addEventListener("change", function () { p.heroButton = box.checked; formTouched(); });
    check.appendChild(box);
    check.appendChild(doc.createTextNode("Show Download button in the hero"));
    pane.appendChild(check);
    pane.appendChild(note("The button shows when the current release has a file."));
  }

  /* IMAGES: the banner and the screenshots. */

  /* The picture for one image in the form, or null when it is missing. */
  function thumbSrc(base) {
    var photo = AMH.images.photo(base);
    if (photo && photo.urls) return photo.urls.sd || photo.urls.hd;
    var index = AMH.images.index && AMH.images.index.get ? AMH.images.index.get() : null;
    var e = index ? imagesFrom(index)[base] : null;
    if (e && e.type) return AMH.images.filesOf({ base: base, kind: "image", type: e.type }).sd;
    return photoFound(base) ? base + ".jpg" : null;
  }

  /* One image file, made by the image engine and held until a publish.
     The engine makes its three files and names them img/work/<name>-<hash>,
     as it does for every image on the site. */
  function photoTake(file) {
    return AMH.images.intake(file, { keepMeta: false }).then(function (photo) {
      var kept = AMH.images.photo(photo.base);
      if (kept) { AMH.images.letGo(photo); photo = kept; }
      return AMH.images.hold(photo).then(function (stored) {
        if (!form) return null;
        form.photos[photo.base] = photo;
        keepSync();
        if (!stored) say(photo.from + " is held on this page only, because the browser's storage refused a copy.", true);
        else if (photo.overLimit) {
          say("The original of " + photo.from + " is " + megabytes(photo.bytes) + ", over the " + FILE_LIMIT_MB +
            " MB GitHub takes in one file. Its smaller copies are fine.", true);
        }
        return photo;
      });
    });
  }

  /* A hidden file control and the button that opens it. Each chosen file
     goes through take, one at a time, in the order chosen. */
  function photoPicker(label, multiple, take, cls) {
    var wrap = make("span", "dl-ed-pick");
    var input = make("input");
    input.type = "file";
    input.accept = AMH.images.ACCEPT;
    input.multiple = !!multiple;
    input.hidden = true;
    input.setAttribute("data-dl-file", "photo");
    var button = edButton(label, cls || "", function () { input.click(); });
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = "";
      files.forEach(function (file) {
        form.chain = form.chain.then(function () {
          say("Making the copies of " + file.name + "...");
          return take(file).then(function () { say(""); }, function (err) { say(err.message, true); });
        });
      });
    });
    wrap.appendChild(button);
    wrap.appendChild(input);
    return wrap;
  }

  /* One image in the form: its picture, or the words that say it is
     missing with its file control beside them. */
  function imageCard(entry, title, moves, replace, extraFields) {
    var card = make("div", "dl-ed-card-row");
    var head = make("div", "dl-ed-row-head");
    head.appendChild(make("strong", "", title));
    if (moves) head.appendChild(moves);
    card.appendChild(head);
    var row = make("div", "dl-ed-image");
    var src = thumbSrc(entry.image);
    if (src) {
      var img = make("img", "dl-ed-thumb");
      img.alt = "";
      img.src = src;
      row.appendChild(img);
    } else {
      var lost = make("div", "dl-ed-thumb is-missing");
      lost.appendChild(make("span", "", "Missing: " + entry.image.split("/").pop()));
      row.appendChild(lost);
    }
    var fields = make("div", "dl-ed-image__fields");
    extraFields.forEach(function (node) { fields.appendChild(node); });
    var acts = make("div", "dl-ed-acts");
    acts.appendChild(photoPicker(src ? "Replace" : "Choose it again", false, replace, src ? "" : "ced-btn--accent"));
    fields.appendChild(acts);
    row.appendChild(fields);
    card.appendChild(row);
    return { card: card, acts: acts };
  }

  function drawImages(pane) {
    var p = form.product;
    pane.appendChild(heading("Banner"));
    if (p.banner) {
      var banner = imageCard(p.banner, "Hero banner", null, function (file) {
        return photoTake(file).then(function (photo) {
          if (!photo || !form) return;
          p.banner.image = photo.base;
          formTouched();
          formDraw();
        });
      }, [field("Alternative text", textInput(p.banner.alt, function (v) { p.banner.alt = v; },
        { max: 160, data: "banner-alt" }), "What the banner shows, for a reader who cannot see it.")]);
      banner.acts.appendChild(edButton("Remove banner", "", function () {
        p.banner = null;
        formTouched();
        formDraw();
        keepSync();
      }));
      pane.appendChild(banner.card);
    } else {
      pane.appendChild(note("No banner. The hero shows the site's backdrop without one."));
      pane.appendChild(photoPicker("Choose a banner", false, function (file) {
        return photoTake(file).then(function (photo) {
          if (!photo || !form) return;
          p.banner = { image: photo.base, alt: TOOL.imageRegion ? TOOL.imageRegion.humanize(photo.from) : "" };
          formTouched();
          formDraw();
        });
      }, "ced-btn--accent"));
    }

    pane.appendChild(heading("Screenshots"));
    if (!p.screenshots.length) pane.appendChild(note("No screenshots yet. Add them in the order a visitor should see them."));
    p.screenshots.forEach(function (shot, at) {
      var one = imageCard(shot, "Screenshot " + (at + 1), rowMoves(p.screenshots, at, "screenshot", formDraw),
        function (file) {
          return photoTake(file).then(function (photo) {
            if (!photo || !form) return;
            shot.image = photo.base;
            formTouched();
            formDraw();
          });
        }, [
          field("Alternative text", textInput(shot.alt, function (v) { shot.alt = v; },
            { max: 160, data: "shot-alt-" + at })),
          field("Caption", textInput(shot.caption, function (v) { shot.caption = v; },
            { max: 140, data: "shot-caption-" + at }), "Optional. The lightbox shows it.")
        ]);
      one.acts.appendChild(edButton("Remove", "", function () {
        p.screenshots.splice(at, 1);
        formTouched();
        formDraw();
        keepSync();
      }));
      pane.appendChild(one.card);
    });
    pane.appendChild(photoPicker("Add screenshots", true, function (file) {
      return photoTake(file).then(function (photo) {
        if (!photo || !form) return;
        form.product.screenshots.push({ image: photo.base,
          alt: TOOL.imageRegion ? TOOL.imageRegion.humanize(photo.from) : "", caption: "" });
        formTouched();
        formDraw();
      });
    }, "ced-btn--accent"));
    pane.appendChild(note("Each image becomes three files in img/work/, made the same way as every image on the site."));
  }

  /* RELEASES: the list, newest first, and one release form. */
  function drawReleases(pane) {
    var p = form.product;
    var add = TOOL.pill("Add release", TOOL.icon.plus, function () { releaseOpen(null); });
    add.setAttribute("data-dl", "add-release");
    pane.appendChild(heading("Releases", [add]));
    if (!p.releases.length) {
      pane.appendChild(note("No release yet. Add one to show downloads on the product page."));
      return;
    }
    var current = currentRelease(p);
    var list = make("div", "dl-ed-list");
    newestFirst(p.releases).forEach(function (r) {
      var row = make("div", "dl-ed-card-row dl-ed-release");
      var words = make("div", "dl-ed-release__words");
      var top = make("strong", "", "Version " + bareVersion(r.version));
      words.appendChild(top);
      if (r === current) words.appendChild(make("span", "dl-badge", "Current"));
      var count = r.files.length;
      words.appendChild(make("span", "dl-ed-hint",
        (r.date ? dateLabel(r.date) : "No date") + " - " + count + (count === 1 ? " file" : " files")));
      row.appendChild(words);
      var edit = edButton("Edit release", "", function () { releaseOpen(r.id); });
      edit.setAttribute("data-dl-release", r.id);
      row.appendChild(edit);
      list.appendChild(row);
    });
    pane.appendChild(list);
    pane.appendChild(note("The current release shows first. Earlier releases go under Version history."));
  }

  /* MORE INFORMATION: headed sections in Markdown, and the panels they
     make, as a visitor opens them. */
  function drawInfo(pane) {
    var p = form.product;
    var add = TOOL.pill("Add section", TOOL.icon.plus, function () {
      p.sections.push({ heading: "", body: "" });
      formTouched();
      formDraw('[data-dl="section-heading-' + (p.sections.length - 1) + '"]');
    });
    add.setAttribute("data-dl", "add-section");
    pane.appendChild(heading("Sections", [add]));
    if (!p.sections.length) pane.appendChild(note("No sections yet. Add one for requirements, install steps, or anything else."));
    var shown = make("div", "dl-panel dl-ed-info-preview");
    function showPanels() {
      shown.innerHTML = renderInfoPanels(p.sections, CATALOG_PAGE, "");
      Array.prototype.forEach.call(shown.querySelectorAll("details"), wireDisclosure);
    }
    function later() {
      window.clearTimeout(form.infoTimer);
      form.infoTimer = window.setTimeout(showPanels, 250);
    }
    p.sections.forEach(function (section, at) {
      var card = make("div", "dl-ed-card-row");
      var head = make("div", "dl-ed-row-head");
      head.appendChild(make("strong", "", "Section " + (at + 1)));
      var moves = rowMoves(p.sections, at, "section", formDraw);
      moves.appendChild(TOOL.pill("Remove section " + (at + 1), TOOL.icon.trash, function () {
        TOOL.ask({ tag: "CHECK", title: "Remove section " + (at + 1) + "?", danger: true,
          lines: [section.heading ? '"' + section.heading + '" and its text go from this product.' : "Its text goes from this product."],
          yes: "Remove", no: "Keep it" }).then(function (yes) {
          if (!yes || !form) return;
          p.sections.splice(at, 1);
          formTouched();
          formDraw();
        });
      }, true));
      head.appendChild(moves);
      card.appendChild(head);
      card.appendChild(field("Heading", textInput(section.heading, function (v) { section.heading = v; later(); },
        { max: 100, data: "section-heading-" + at })));
      var body = textInput(section.body, function (v) { section.body = v; later(); },
        { area: true, rows: 6, data: "section-body-" + at });
      var tools = make("div", "ced-modal__tools dl-ed-tools");
      TOOL.mdToolbar(tools, body, { surface: "section", tabbable: true, onChange: function () {
        section.body = body.value;
        formTouched();
        later();
      } });
      var wrap = make("div", "dl-ed-field");
      wrap.appendChild(make("span", "dl-ed-field__name", "Text, in Markdown"));
      wrap.appendChild(tools);
      wrap.appendChild(body);
      card.appendChild(wrap);
      pane.appendChild(card);
    });
    if (p.sections.length) {
      pane.appendChild(heading("How a visitor sees it"));
      pane.appendChild(shown);
      showPanels();
    }
  }

  /* DEVELOPMENT LOG: the blog tags, and the posts that have one of them. */

  /* The blog's posts, read once. The staging layer's copy of search.js is
     the newest, when a blog publish is waiting; else the site's own, by a
     script tag, which works from disk too. */
  function postsLoad() {
    if (postsTable) return postsTable;
    var layered = TOOL.layerFile ? TOOL.layerFile("search.js") : null;
    var table = layered !== null ? AMH.search.unpack(layered) : AMH.search.load();
    postsTable = Promise.resolve(table).then(function (t) {
      return (t && Array.isArray(t.posts)) ? t.posts : [];
    }, function () { return []; });
    return postsTable;
  }

  /* The posts with one of these tags, each once, newest first, in the
     shape the log renders: { title, date, url }. */
  function postsFor(tags, posts) {
    var want = {};
    tags.forEach(function (tag) { want[tag.toLowerCase()] = true; });
    var seen = {};
    return posts.filter(function (post) {
      if (!post || seen[post.id]) return false;
      var hit = String(post.tags || "").split(/\s+/).some(function (t) { return t && want[t.toLowerCase()]; });
      if (hit) seen[post.id] = true;
      return hit;
    }).sort(function (a, b) {
      var ka = String(a.date || "") + String(a.time || ""), kb = String(b.date || "") + String(b.time || "");
      if (ka !== kb) return ka < kb ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    }).map(function (post) {
      var words = post.title || String(post.text || "").split(/\s+/).slice(0, 8).join(" ") || "Post " + post.id;
      /* the address opens the month page on this one post */
      return { title: words, date: postDate(post.date), url: AMH.blog.postUrl(post.date, post.id, "root", true) };
    });
  }

  function drawLog(pane) {
    var p = form.product;
    var shown = make("div", "dl-ed-log");
    function showPosts() {
      shown.innerHTML = "";
      shown.appendChild(note("Reading the blog's posts..."));
      postsLoad().then(function (posts) {
        if (!form || !shown.isConnected) return;
        var list = postsFor(p.tags, posts);
        shown.innerHTML = "";
        if (!p.tags.length) { shown.appendChild(note("Add a tag to list its posts.")); return; }
        if (!list.length) { shown.appendChild(note("No published post has one of these tags.")); return; }
        var ul = make("ul", "dl-ed-posts");
        list.forEach(function (post) {
          var li = make("li", "");
          var a = make("a", "", post.title);
          a.href = post.url;
          a.target = "_blank";
          a.rel = "noopener";
          li.appendChild(a);
          li.appendChild(make("span", "dl-ed-hint", " " + dateLabel(post.date)));
          ul.appendChild(li);
        });
        shown.appendChild(ul);
      });
    }
    var tagsField = textInput(p.tags.map(function (t) { return "#" + t; }).join(" "), function (v) {
      p.tags = tagsNormal(v);
      window.clearTimeout(form.logTimer);
      form.logTimer = window.setTimeout(showPosts, 250);
    }, { max: 240, placeholder: "#snes-game-maker #tile-editor", data: "tags" });
    pane.appendChild(field("Blog tags", tagsField,
      "Separate the tags with spaces or commas. The # is optional. A post with any one of the tags is listed."));
    var chips = make("div", "dl-ed-chips");
    pane.appendChild(chips);
    AMH.search.tags().then(function (all) {
      if (!form || !chips.isConnected) return;
      all.slice(0, 16).forEach(function (one) {
        var b = make("button", "dl-ed-chip", "+ #" + one.tag);
        b.type = "button";
        b.title = one.count + (one.count === 1 ? " post" : " posts");
        b.addEventListener("click", function () {
          p.tags = tagsNormal(p.tags.concat([one.tag]));
          tagsField.value = p.tags.map(function (t) { return "#" + t; }).join(" ");
          formTouched();
          showPosts();
        });
        chips.appendChild(b);
      });
    }, function () {});
    pane.appendChild(heading("Matching posts"));
    pane.appendChild(shown);
    showPosts();
  }

  /* PREVIEW: the product page as a visitor sees it after a publish, drawn
     by the same renderer the publish uses, at a desktop width and at a
     phone width. A new product has no page until its first publish, so
     this is where the owner reads it. */

  /* The catalog page's own source, for the chrome the product page lifts.
     The staging layer holds the newest when a bundle waits. Else the page
     on screen is read back, less what the scripts and the editor added to
     it. A publish reads the page's deployed bytes instead. */
  function sourceNow() {
    var layered = TOOL.layerFile ? TOOL.layerFile(CATALOG_PAGE) : null;
    if (layered !== null) return layered;
    var copy = doc.documentElement.cloneNode(true);
    Array.prototype.forEach.call(copy.querySelectorAll('[class*="ced-"], [class*="dl-ed"]'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    Array.prototype.forEach.call(copy.querySelectorAll(".scrolled, .open"), function (n) {
      n.classList.remove("scrolled");
      n.classList.remove("open");
    });
    Array.prototype.forEach.call(copy.querySelectorAll("[aria-current]"), function (n) {
      n.removeAttribute("aria-current");
    });
    return "<!DOCTYPE html>\n" + copy.outerHTML;
  }

  /* The form's product as a publish would write it: the suggested id for
     a new one, and each chosen file at the path it will have. */
  function productForPage(product) {
    var p = productNormal(copyOf(product));
    p.id = idSuggested(product);
    p.releases.forEach(function (r, i) {
      var raw = product.releases[i];
      r.files.forEach(function (f, k) {
        var from = raw.files[k];
        if (!f.url && !f.path && from && from.name) {
          f.path = filePath(p.id, r.id || idFrom(r.version, "release"), from.name);
        }
      });
    });
    return p;
  }

  /* The page, ready for a frame: a base address one folder down, so the
     page's own paths reach the site, and no editor inside it. */
  function previewPage(product, posts) {
    var p = productForPage(product);
    var log = {};
    log[p.id] = posts || [];
    var ctx = contextFor(sourceNow(), { images: imagesNow(), posts: log });
    var html = renderProductPage(p, ctx);
    html = html.replace(/\n\s*<script defer src="[^"]*tool\.js"><\/script>/, "");
    return html.replace("<head>", '<head>\n  <base href="' + esc(AMH.site.root() + PRODUCT_DIR) + '" />');
  }

  /* Fit the frame to the stage: never above its own size. */
  function previewFit(stage, holder, size) {
    var room = stage.clientWidth - 24;
    if (room <= 0) return;
    var scale = Math.min(1, room / size.w);
    holder.firstChild.style.transform = "scale(" + scale + ")";
    holder.style.width = Math.round(size.w * scale) + "px";
    holder.style.height = Math.round(size.h * scale) + "px";
  }

  function previewDraw(stage) {
    previewStop();
    var view = form.pvView;
    var size = PREVIEW_SIZES[view];
    stage.innerHTML = "";
    stage.appendChild(note("Drawing the page..."));
    var posts = formTabs().some(function (t) { return t[0] === "log"; })
      ? postsLoad().then(function (all) { return postsFor(form ? form.product.tags : [], all); })
      : Promise.resolve([]);
    var index = AMH.images.index && AMH.images.index.load ? AMH.images.index.load() : Promise.resolve();
    Promise.all([posts, Promise.resolve(index).then(null, function () {})]).then(function (got) {
      if (!form || form.tab !== "preview" || !stage.isConnected) return;
      var holder = make("div", "dl-ed-frame dl-ed-frame--" + view);
      var frame = make("iframe");
      frame.title = "The product page, " + (view === "phone" ? "on a phone" : "on a desktop");
      frame.width = size.w;
      frame.height = size.h;
      frame.srcdoc = previewPage(form.product, got[0]);
      holder.appendChild(frame);
      stage.innerHTML = "";
      stage.appendChild(holder);
      previewFit(stage, holder, size);
      if (window.ResizeObserver) {
        form.pvWatch = new ResizeObserver(function () { previewFit(stage, holder, size); });
        form.pvWatch.observe(stage);
      }
    });
  }

  /* The preview's frame goes when its view closes. The photos' temporary
     URLs belong to the image engine, which frees each one when it lets
     the photo go. */
  function previewStop() {
    if (!form) return;
    if (form.pvWatch) { form.pvWatch.disconnect(); form.pvWatch = null; }
    var frame = form.pane && form.pane.querySelector(".dl-ed-frame iframe");
    if (frame) {
      frame.srcdoc = "";
      if (frame.parentNode) frame.parentNode.removeChild(frame);
    }
  }

  function drawPreview(pane) {
    var bar = make("div", "dl-ed-pvbar");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Preview size");
    var stage = make("div", "dl-ed-stage");
    [["desktop", "Desktop"], ["phone", "Phone"]].forEach(function (v) {
      var b = edButton(v[1], "", function () {
        form.pvView = v[0];
        Array.prototype.forEach.call(bar.querySelectorAll("[data-view]"), function (other) {
          other.setAttribute("aria-pressed", other.getAttribute("data-view") === v[0] ? "true" : "false");
        });
        previewDraw(stage);
      });
      b.setAttribute("data-view", v[0]);
      b.setAttribute("aria-pressed", form.pvView === v[0] ? "true" : "false");
      bar.appendChild(b);
    });
    bar.appendChild(edButton("Draw again", "", function () { previewDraw(stage); }));
    bar.appendChild(make("span", "dl-ed-hint", "The page as a visitor sees it after a publish. Links open inside the frame."));
    pane.appendChild(bar);
    pane.appendChild(stage);
    previewDraw(stage);
  }

  var TAB_DRAW = { details: drawDetails, images: drawImages, releases: drawReleases,
                   info: drawInfo, log: drawLog, preview: drawPreview };

  /* ---------------- F. the release form ---------------- */

  /* A file row as the release form edits it. source is "file" or "link".
     A chosen file waits in the product form's picks until its Apply,
     under the key in pick. */
  function fileRow(file) {
    var f = file || {};
    var name = f.name || (f.path ? f.path.split("/").pop() : "");
    return { platform: textOf(f.platform) || "Windows", arch: textOf(f.arch), label: textOf(f.label),
             source: f.url ? "link" : "file", url: textOf(f.url), path: textOf(f.path),
             bytes: countOf(f.bytes), name: name, pick: textOf(f.pick), refused: "" };
  }

  /* The next platform a new file row offers: Windows first, then each
     common platform that the release does not offer yet. */
  function platformNext(rows) {
    var used = {};
    rows.forEach(function (r) { used[r.platform.toLowerCase()] = true; });
    for (var i = 0; i < PLATFORMS.length; i++) if (!used[PLATFORMS[i].toLowerCase()]) return PLATFORMS[i];
    return "Windows";
  }

  /* Open the release form over the product form, on a new release when
     id is null. */
  function releaseOpen(id) {
    if (!form || rform) return;
    var p = form.product;
    var found = null;
    p.releases.forEach(function (r) { if (r.id === id) found = r; });
    var current = currentRelease(p);
    var release = found ? copyOf(found) : { id: "", version: "", date: todayDate(), notes: "", files: [] };
    var rows = release.files.map(fileRow);
    if (!found) rows.push(fileRow({ platform: "Windows" }));
    var ui = boxBuild({
      tag: "RELEASE", cls: "dl-ed-release-form",
      title: found ? "Edit release" : "Add release",
      sub: p.title || "New product",
      onClose: function () { releaseRequestClose(); }
    });
    rform = { ui: ui, release: release, rows: rows, isNew: !found, changed: false,
              current: found ? found === current && (p.current === found.id || !p.current) : true,
              picks: {}, opener: doc.activeElement };
    if (found) ui.btns.appendChild(edButton("Remove release", "ced-btn--danger", releaseRemove));
    ui.btns.appendChild(make("span", "ced-spacer"));
    ui.btns.appendChild(edButton("Cancel", "", function () { releaseRequestClose(); }));
    ui.btns.appendChild(edButton("Apply release", "ced-btn--accent", releaseApply));
    rform.pane = make("div", "dl-ed-pane");
    ui.body.appendChild(rform.pane);
    ui.show();
    releaseDraw();
    var first = rform.pane.querySelector('[data-dl="version"]');
    if (first) first.focus();
    say(found ? "Edits to the notes, the date and the labels keep the release's id and every file's address." : "");
  }

  function releaseTouched() { if (rform) rform.changed = true; }

  function releaseDraw(focusSel) {
    if (!rform) return;
    var pane = rform.pane, r = rform.release;
    var top = pane.scrollTop;
    pane.innerHTML = "";
    var pair = make("div", "dl-ed-pair");
    var version = make("input", "dl-ed-input");
    version.value = r.version;
    version.maxLength = 40;
    version.placeholder = "1.0.0";
    version.setAttribute("data-dl", "version");
    version.addEventListener("input", function () { r.version = version.value; releaseTouched(); });
    pair.appendChild(field("Version", version, rform.isNew ? "" : "Release id: " + r.id + ". It is permanent."));
    var date = make("input", "dl-ed-input");
    date.type = "date";
    date.value = r.date;
    date.setAttribute("data-dl", "date");
    date.addEventListener("input", function () { r.date = date.value; releaseTouched(); });
    pair.appendChild(field("Release date", date));
    pane.appendChild(pair);
    var notes = make("textarea", "dl-ed-input");
    notes.rows = 3;
    notes.maxLength = 800;
    notes.value = r.notes;
    notes.placeholder = "What changed in this version?";
    notes.setAttribute("data-dl", "notes");
    notes.addEventListener("input", function () { r.notes = notes.value; releaseTouched(); });
    pane.appendChild(field("Release notes", notes));
    var check = make("label", "dl-ed-check");
    var box = make("input");
    box.type = "checkbox";
    box.checked = rform.current;
    box.setAttribute("data-dl", "current");
    box.addEventListener("change", function () { rform.current = box.checked; releaseTouched(); });
    check.appendChild(box);
    check.appendChild(doc.createTextNode("Make this the current release"));
    pane.appendChild(check);
    pane.appendChild(note("With none chosen, the newest release is current."));

    var add = TOOL.pill("Add file", TOOL.icon.plus, function () {
      rform.rows.push(fileRow({ platform: platformNext(rform.rows) }));
      releaseTouched();
      releaseDraw('[data-dl="platform-' + (rform.rows.length - 1) + '"]');
    });
    add.setAttribute("data-dl", "add-file");
    pane.appendChild(heading("Files", [add]));
    if (!rform.rows.length) pane.appendChild(note("No files. A release with none says so on the product page."));
    rform.rows.forEach(function (row, at) { pane.appendChild(fileCard(row, at)); });
    pane.scrollTop = top;
    if (focusSel) {
      var target = pane.querySelector(focusSel);
      if (target) target.focus();
    }
  }

  /* One file row: its platform, its name, and where its bytes are. */
  function fileCard(row, at) {
    var card = make("div", "dl-ed-card-row dl-ed-file");
    var head = make("div", "dl-ed-row-head");
    head.appendChild(make("strong", "", platformWords(row) + (row.name || row.label ? " - " + (row.label || row.name) : "")));
    var remove = TOOL.pill("Remove file " + (at + 1), TOOL.icon.trash, function () { fileRemove(at); }, true);
    remove.setAttribute("data-dl", "remove-file-" + at);
    head.appendChild(remove);
    card.appendChild(head);

    var pair = make("div", "dl-ed-pair");
    var known = PLATFORMS.some(function (name) { return name === row.platform; });
    var select = make("select", "dl-ed-input");
    select.setAttribute("data-dl", "platform-" + at);
    PLATFORMS.concat(["Other"]).forEach(function (name) {
      var opt = make("option", "", name);
      opt.value = name;
      opt.selected = known ? name === row.platform : name === "Other";
      select.appendChild(opt);
    });
    select.addEventListener("change", function () {
      row.platform = select.value === "Other" ? "" : select.value;
      releaseTouched();
      releaseDraw('[data-dl="' + (select.value === "Other" ? "platform-name-" : "platform-") + at + '"]');
    });
    pair.appendChild(field("Platform", select));
    var arch = make("input", "dl-ed-input");
    arch.value = row.arch;
    arch.maxLength = 40;
    arch.placeholder = "x64, ARM64, Apple silicon";
    arch.setAttribute("data-dl", "arch-" + at);
    arch.addEventListener("input", function () { row.arch = arch.value; releaseTouched(); });
    pair.appendChild(field("Architecture", arch, "Optional."));
    card.appendChild(pair);
    if (!known) {
      var other = make("input", "dl-ed-input");
      other.value = row.platform;
      other.maxLength = 32;
      other.placeholder = "Android, Steam Deck, Web";
      other.setAttribute("data-dl", "platform-name-" + at);
      other.addEventListener("input", function () { row.platform = other.value; releaseTouched(); });
      card.appendChild(field("Platform name", other));
    }
    var label = make("input", "dl-ed-input");
    label.value = row.label;
    label.maxLength = 110;
    label.placeholder = row.name || "Installer";
    label.setAttribute("data-dl", "label-" + at);
    label.addEventListener("input", function () { row.label = label.value; releaseTouched(); });
    card.appendChild(field("Display label", label, "Optional. The file row shows the file's name without one."));

    /* A file a publish wrote keeps its path and its bytes. */
    if (row.source === "file" && isPublished(row.path)) {
      card.appendChild(note("Published as " + row.path + (row.bytes ? " (" + sizeText(row.bytes) + ")" : "") +
        ". A published file keeps its path and its bytes. To correct it, remove it and add the correct file " +
        "under another name, or add a release.", "is-fixed"));
      return card;
    }

    var how = make("div", "dl-ed-source");
    how.setAttribute("role", "radiogroup");
    how.setAttribute("aria-label", "Where file " + (at + 1) + " is");
    [["file", "A file from this computer"], ["link", "A link to a hosted file"]].forEach(function (one) {
      var opt = make("label", "dl-ed-check");
      var radio = make("input");
      radio.type = "radio";
      radio.name = "dlEdSource" + at;
      radio.value = one[0];
      radio.checked = row.source === one[0];
      radio.setAttribute("data-dl", "source-" + one[0] + "-" + at);
      radio.addEventListener("change", function () {
        row.source = one[0];
        row.refused = "";
        releaseTouched();
        releaseDraw('[data-dl="source-' + one[0] + "-" + at + '"]');
      });
      opt.appendChild(radio);
      opt.appendChild(doc.createTextNode(one[1]));
      how.appendChild(opt);
    });
    card.appendChild(how);

    if (row.source === "link") {
      var url = make("input", "dl-ed-input");
      url.type = "url";
      url.value = row.url;
      url.placeholder = "https://github.com/owner/repo/releases/download/v1.0.0/setup.zip";
      url.setAttribute("data-dl", "url-" + at);
      url.addEventListener("input", function () { row.url = url.value.trim(); releaseTouched(); });
      card.appendChild(field("Link", url, "An http or https address. A hosted file has no size limit."));
      if (row.refused) card.appendChild(note(row.refused, "is-warn"));
      return card;
    }

    var picked = make("div", "dl-ed-picked");
    var held = row.pick ? (form.picks[row.pick] || rform.picks[row.pick]) : (row.path ? heldFiles[row.path] : null);
    if (held) {
      picked.appendChild(make("span", "", (row.name || held.name) + " - " + sizeText(held.size || held.bytes) +
        ". Held in this browser until a publish."));
    } else if (row.path) {
      picked.appendChild(make("span", "is-warn", "Missing: " + row.name + ". Select the file again."));
    } else {
      picked.appendChild(make("span", "", "No file chosen."));
    }
    card.appendChild(picked);
    var input = make("input", "dl-ed-file-input");
    input.type = "file";
    input.setAttribute("data-dl", "file-" + at);
    input.setAttribute("aria-label", "Choose the file for row " + (at + 1));
    /* A missing file's control is open, so the owner can select it again. */
    input.hidden = !(row.path && !held);
    var choose = edButton(held ? "Replace file" : "Choose file", held ? "" : "ced-btn--accent", function () { input.click(); });
    choose.setAttribute("data-dl", "choose-" + at);
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      input.value = "";
      if (file) fileTake(row, at, file);
    });
    var acts = make("div", "dl-ed-acts");
    acts.appendChild(choose);
    acts.appendChild(input);
    card.appendChild(acts);
    card.appendChild(note("A file can be " + FILE_LIMIT_MB + " MB at most, because GitHub refuses a larger one. " +
      "Put a larger file on a host, such as a GitHub release, and use a link."));
    if (row.refused) card.appendChild(note(row.refused, "is-warn"));
    return card;
  }

  /* Take one chosen file into a row. The size is checked before a byte is
     read, and the name is made safe for a path. */
  function fileTake(row, at, file) {
    if (file.size > FILE_LIMIT_MB * 1048576) {
      row.source = "link";
      row.refused = '"' + file.name + '" is ' + megabytes(file.size) + ". GitHub refuses a file over " +
        FILE_LIMIT_MB + " MB, so this release cannot hold it. Put it on a host, such as a GitHub release, " +
        "and paste its address in the Link field.";
      releaseDraw('[data-dl="url-' + at + '"]');
      say(row.refused, true);
      return;
    }
    if (!file.size) {
      row.refused = '"' + file.name + '" is empty. Choose the file again.';
      releaseDraw();
      say(row.refused, true);
      return;
    }
    var name = safeFileName(file.name);
    var twin = rform.rows.some(function (other, k) {
      return k !== at && other.source === "file" && other.name && other.name.toLowerCase() === name.toLowerCase();
    });
    if (twin) {
      row.refused = "This release already has a file named " + name + ". Two names that differ only in case " +
        "are one name on some disks, so give one file another name.";
      releaseDraw();
      say(row.refused, true);
      return;
    }
    var key = "pick" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    rform.picks[key] = file;
    row.pick = key;
    row.name = name;
    row.bytes = file.size;
    row.path = "";
    row.refused = "";
    releaseTouched();
    releaseDraw('[data-dl="choose-' + at + '"]');
    say(name === file.name ? "" : "The file is saved as " + name + ", a name that is safe in an address.");
  }

  /* Removing a file asks first. */
  function fileRemove(at) {
    var row = rform.rows[at];
    var words = row.source === "file" && isPublished(row.path)
      ? ["The release stops offering " + row.path + ". The site keeps the file until a publish that no longer " +
         "names it: the folder route moves it into deletethese/, and the zip route names it for you to delete."]
      : ["The release stops offering this file."];
    TOOL.ask({ tag: "CHECK", title: "Remove file " + (at + 1) + "?", danger: true, lines: words,
               yes: "Remove", no: "Keep it" }).then(function (yes) {
      if (!yes || !rform) return;
      rform.rows.splice(at, 1);
      releaseTouched();
      releaseDraw();
    });
  }

  /* CHECK THE RELEASE, and give it back to the product form as one
     record. Returns the first problem as a sentence, or "". */
  function releaseCheck() {
    var r = rform.release, p = form.product;
    r.version = r.version.trim();
    if (!r.version) return { problem: "Write the version, such as 1.0.0.", focus: "version" };
    var mine = bareVersion(r.version).toLowerCase();
    var twin = p.releases.some(function (other) {
      return other.id !== r.id && bareVersion(other.version).toLowerCase() === mine;
    });
    if (twin) return { problem: "This product already has version " + bareVersion(r.version) + ". Give each release its own version.", focus: "version" };
    if (!isDate(r.date)) return { problem: "Write the release date as 2026-11-26.", focus: "date" };
    var names = {};
    for (var i = 0; i < rform.rows.length; i++) {
      var row = rform.rows[i];
      var n = i + 1;
      row.platform = row.platform.trim();
      row.arch = row.arch.trim();
      row.label = row.label.trim();
      if (!row.platform) return { problem: "File " + n + " needs a platform name.", focus: "platform-name-" + i };
      if (row.source === "link") {
        if (!/^https?:\/\/[^\s"<>]+$/i.test(row.url)) {
          return { problem: "File " + n + " needs a link that starts with https:// or http://.", focus: "url-" + i };
        }
        continue;
      }
      if (!row.pick && !row.path) return { problem: "File " + n + " has no file. Choose one, or remove the row.", focus: "choose-" + i };
      /* A published file keeps its path and its bytes, so a new file
         never takes the path of one. */
      if (row.pick && p.id && r.id && isPublished(filePath(p.id, r.id, row.name))) {
        return { problem: "The site has a published file at " + filePath(p.id, r.id, row.name) +
          ". A published file keeps its bytes, so give the new file another name.", focus: "choose-" + i };
      }
      var key = row.name.toLowerCase();
      if (names[key]) return { problem: "Two files in this release are named " + row.name + ", apart from case.", focus: "choose-" + i };
      names[key] = true;
    }
    return { problem: "" };
  }

  /* The release ids a new release cannot take: the form's own, and every
     id the site has published for this product. A removed release leaves
     its files behind at their paths, so its id is never used again. */
  function releaseIdsTaken(p) {
    var ids = p.releases.map(function (other) { return other.id; });
    [savedCatalog, waiting ? waitingCatalog() : null].forEach(function (catalog) {
      var was = catalog && p.id ? productIn(catalog, p.id) : null;
      if (was) was.releases.forEach(function (r) { ids.push(r.id); });
    });
    return ids;
  }

  function releaseApply() {
    if (!rform) return;
    var checked = releaseCheck();
    if (checked.problem) {
      say(checked.problem, true);
      var target = rform.pane.querySelector('[data-dl="' + checked.focus + '"]');
      if (target) target.focus();
      return;
    }
    var r = rform.release, p = form.product;
    /* Give each release an id when you make it. A new version label or a
       new date then keeps the same address. */
    if (rform.isNew) {
      r.id = idFree(idFrom(r.version, "release"), releaseIdsTaken(p));
    }
    r.notes = r.notes.trim();
    r.files = rform.rows.map(function (row) {
      var one = { platform: row.platform, arch: row.arch, label: row.label };
      if (row.source === "link") { one.url = row.url; return one; }
      one.path = row.path;
      one.bytes = row.bytes;
      one.name = row.name;
      if (row.pick) {
        one.pick = row.pick;
        if (rform.picks[row.pick]) form.picks[row.pick] = rform.picks[row.pick];
      }
      return one;
    });
    var at = -1;
    p.releases.forEach(function (other, k) { if (other.id === r.id) at = k; });
    if (at === -1) p.releases.push(r);
    else p.releases[at] = r;
    if (rform.current) p.current = r.id;
    else if (p.current === r.id) p.current = "";
    formTouched();
    releaseClose();
    formDraw('[data-dl-release="' + r.id + '"]');
    say("Version " + bareVersion(r.version) + " is in the form. Apply the product to keep it in the draft.");
  }

  function releaseRemove() {
    if (!rform) return;
    var r = rform.release;
    TOOL.ask({ tag: "CHECK", title: "Remove version " + bareVersion(r.version) + "?", danger: true,
      lines: ["The release and its files go from this product at Apply. A publish first writes the product page " +
              "without them. Then the folder route moves each file the site holds into deletethese/, and the zip " +
              "route names each one for you to delete."],
      yes: "Remove release", no: "Keep it" }).then(function (yes) {
      if (!yes || !rform || !form) return;
      var p = form.product;
      p.releases = p.releases.filter(function (other) { return other.id !== r.id; });
      if (p.current === r.id) p.current = "";
      formTouched();
      releaseClose();
      formDraw();
    });
  }

  function releaseClose() {
    if (!rform) return;
    var opener = rform.opener;
    rform.ui.hide();
    rform = null;
    if (opener && opener.isConnected && opener.focus) opener.focus();
  }
  function releaseRequestClose() {
    if (!rform) return;
    if (!rform.changed) { releaseClose(); return; }
    TOOL.ask({ tag: "CHECK", title: "Close the release and drop its changes?", danger: true,
      lines: ["The product form keeps what it held before this release opened."],
      yes: "Drop changes", no: "Keep editing" }).then(function (yes) { if (yes) releaseClose(); });
  }

  /* ---------------- G. apply and remove a product ---------------- */

  /* CHECK THE PRODUCT, give it its id, and write it into the draft. */
  function productApply() {
    if (!form || rform) return;
    var p = form.product;
    p.title = p.title.trim();
    p.tagline = p.tagline.trim();
    p.description = p.description.trim();
    if (!p.title) {
      formTab("details");
      var title = form.pane.querySelector('[data-dl="title"]');
      if (title) title.focus();
      say("Write the product's title.", true);
      return;
    }
    p.sections = p.sections.map(function (s) { return { heading: s.heading.trim(), body: s.body.trim() }; })
      .filter(function (s) { return s.heading || s.body; });
    var headless = -1;
    p.sections.forEach(function (s, i) { if (headless === -1 && !s.heading) headless = i; });
    if (headless !== -1) {
      formTab("info");
      var h = form.pane.querySelector('[data-dl="section-heading-' + headless + '"]');
      if (h) h.focus();
      say("Give section " + (headless + 1) + " a heading.", true);
      return;
    }
    p.screenshots.forEach(function (s) { s.alt = s.alt.trim(); s.caption = s.caption.trim(); });
    if (p.banner) p.banner.alt = p.banner.alt.trim();
    /* Give each product an id when you make it. A new title then keeps
       the same address. */
    if (form.isNew) p.id = idSuggested(p);

    /* Each chosen file gets the path it will have, and waits in the
       draft's database under that path. */
    var taking = {};
    p.releases.forEach(function (r) {
      r.files.forEach(function (f) {
        if (f.url || !f.pick) return;
        var blob = form.picks[f.pick];
        if (!blob) return;
        f.path = filePath(p.id, r.id, f.name);
        taking[f.path] = { path: f.path, name: f.name, type: blob.type || "", bytes: blob.size, blob: blob, at: Date.now() };
      });
    });
    var record = productNormal(p);
    var problem = manifestProblem({ retired: [], products: [record] });
    if (problem) { say(problem, true); return; }

    draftBegin();
    var list = draft.catalog.products;
    var at = -1;
    list.forEach(function (one, k) { if (one.id === record.id) at = k; });
    if (at === -1) list.push(record);
    else list[at] = record;
    Object.keys(taking).forEach(function (path) {
      heldFiles[path] = taking[path];
      delete storedPaths[path];
    });
    var words = (form.isNew ? "Added " : "Updated ") + record.title + " in the draft.";
    formClose(false);
    draftChanged().then(function (stored) {
      console.info("[downloads] " + words + (stored ? "" : " " + draftMemoryOnly));
    });
  }

  /* Remove the product from the draft, after asking. A product the site
     has published gives its id to the retired list, so a new product can
     never take its address. */
  function productRemove() {
    if (!form || rform) return;
    var id = form.product.id;
    var published = !!productIn(savedCatalog, id);
    TOOL.ask({ tag: "CHECK", title: "Remove " + (form.product.title || id) + "?", danger: true,
      lines: [published
        ? "The product goes from the catalog at the next publish. Its id, " + id + ", is retired, so no new product takes its address."
        : "The product goes from the draft. The site never published it."],
      yes: "Remove product", no: "Keep it" }).then(function (yes) {
      if (!yes || !form) return;
      draftBegin();
      draft.catalog.products = draft.catalog.products.filter(function (one) { return one.id !== id; });
      if (published && draft.catalog.retired.indexOf(id) === -1) draft.catalog.retired.push(id);
      formClose(false);
      draftChanged();
    });
  }

  /* ---------------- H. the menu label ---------------- */

  /* Rename menu: the label of the Downloads menu item on every page. It
     is the shared region nav-downloads, so the edit is the editor's own:
     it waits with the editor's other edits and is staged for every page.
     A publish carries it to the product pages. */
  function labelOpen() {
    if (labelBox || form) return;
    TOOL.injectStyles();
    var ui = boxBuild({ tag: "MENU", cls: "dl-ed-label ced-modal--flow", title: "Rename the menu item",
                        onClose: labelClose });
    var input = make("input", "dl-ed-input");
    input.value = labelOnPage();
    input.maxLength = LABEL_MAX;
    input.setAttribute("data-dl", "label");
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); labelApply(); } });
    ui.body.appendChild(field("Menu label", input,
      "Every page shows it in the menu, and the catalog uses it as its heading. Downloads, Projects and Software all work."));
    ui.btns.appendChild(edButton("Use " + DEFAULT_LABEL, "", function () { input.value = DEFAULT_LABEL; input.focus(); }));
    ui.btns.appendChild(make("span", "ced-spacer"));
    ui.btns.appendChild(edButton("Cancel", "", labelClose));
    ui.btns.appendChild(edButton("Apply", "ced-btn--accent", labelApply));
    labelBox = { ui: ui, input: input, opener: doc.activeElement };
    ui.show();
    input.focus();
    input.select();
  }
  function labelSay(words, warn) {
    if (!labelBox) return;
    labelBox.ui.status.textContent = words;
    labelBox.ui.status.classList.toggle("is-warn", !!warn);
  }
  function labelApply() {
    if (!labelBox) return;
    var words = labelBox.input.value.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
    if (!words) { labelSay("Write a label, or press Use " + DEFAULT_LABEL + ".", true); labelBox.input.focus(); return; }
    if (words.length > LABEL_MAX) { labelSay("Keep the label to " + LABEL_MAX + " characters.", true); return; }
    var done = TOOL.applyText(LABEL_SLUG, esc(words));
    if (done === null) { labelSay("This page has no " + LABEL_SLUG + " region, so the label cannot change here.", true); return; }
    headingSync();
    labelClose();
    console.info("[downloads] the menu reads " + words + " on every page. The edit waits with the editor's other edits.");
  }
  function labelClose() {
    if (!labelBox) return;
    var opener = labelBox.opener;
    labelBox.ui.hide();
    labelBox = null;
    if (opener && opener.isConnected && opener.focus) opener.focus();
  }

  /* ---------------- J. what a publish and a rebuild share ---------------- */

  /* The job that runs: "publish", "rebuild", or "". Super Delete, the
     blog's publish and a second job wait while one runs. */
  var job = "";
  var jobBox = null;            /* the open Publish or Rebuild box, or null */

  var SEARCH_UNREADABLE = "The blog's search.js cannot be read, so no Development Log can be written. " +
    "Run edit.blog.rebuild() on blog.html, then try again.";

  /* Today as the image index writes a day: 261127. */
  function dayNow() { return todayDate().slice(2).replace(/-/g, ""); }

  function bytesOf(text) { return new TextEncoder().encode(text); }

  function isManagedPage(path) {
    return (TOOL.pages || []).some(function (pg) { return pg.path === path; });
  }

  /* The record with an empty stamp, for a comparison that ignores it. */
  function withoutStamp(catalog) {
    var c = copyOf(manifestNormal(catalog));
    c.stamp = "";
    return c;
  }
  function sameRecord(a, b) { return JSON.stringify(withoutStamp(a)) === JSON.stringify(withoutStamp(b)); }

  /* A NEW STAMP, made as the blog makes its own: a hash of the record
     without its stamp, joined to the stamp before it, so each publish
     names the one before it. A stamp equal to the last one is hashed
     again with a counter, because the live check tells a publish that
     waits from a live one by the two being different. */
  function stampAfter(prev, catalog) {
    var bare = manifestText(withoutStamp(catalog));
    var next = TOOL.stamp(prev + "\n" + bare);
    for (var n = 1; next === prev; n++) next = TOOL.stamp(prev + "\n" + bare + "\n" + n);
    return next;
  }

  /* THE BLOG'S POSTS, for the Development Log: { posts, problem }. The
     staging layer's search.js first, so a blog bundle that waits is in
     the log already. A site with no blog has no log, and nothing reads
     search.js. An index that cannot be read is a problem: a publish with
     no post table would write empty logs over good ones. */
  function hasLog() { return !!(AMH.config && AMH.config.blog === true && AMH.search && AMH.blog); }
  function logTable() {
    if (!hasLog()) return Promise.resolve({ posts: [], problem: "" });
    var layered = TOOL.layerFile ? TOOL.layerFile("search.js") : null;
    var table = layered !== null ? AMH.search.unpack(layered) : AMH.search.load();
    return Promise.resolve(table).then(function (t) {
      if (t && t.stale) return { posts: [], problem: SEARCH_UNREADABLE };
      return { posts: t && Array.isArray(t.posts) ? t.posts : [], problem: "" };
    }, function () {
      return { posts: [], problem: SEARCH_UNREADABLE };
    });
  }
  /* Each product's log, by id: the posts with one of its tags. */
  function logsFor(catalog, posts) {
    var out = {};
    catalog.products.forEach(function (p) { if (p.tags.length) out[p.id] = postsFor(p.tags, posts); });
    return out;
  }
  /* The blog's months, as month pages, newest first: the sitemap lists
     them after the managed pages, as the blog's own publish does. */
  function monthPaths(posts) {
    var out = [];
    posts.slice().reverse().forEach(function (post) {
      var path = "blog/" + String(post.date || "").slice(0, 4) + ".html";
      if (/^blog\/\d{4}\.html$/.test(path) && out.indexOf(path) === -1) out.push(path);
    });
    return out.sort().reverse();
  }

  /* THE IMAGE INDEX AFTER A WRITE. Each entry in entries is added when the
     record lacks it, and every product use is made again from the
     catalog. A Downloads write knows every product, so it replaces every
     product use and touches no post use and no region use. The words of
     a use are the banner's alt text, and each screenshot's caption and
     alt text. */
  function productUses(catalog) {
    var parts = {};
    catalog.products.forEach(function (p) {
      var use = AMH.images.index.productUse(p.id);
      var add = function (base, words) {
        var at = parts[base] = parts[base] || {};
        at[use] = (at[use] || []).concat(words);
      };
      if (p.banner) add(p.banner.image, [p.banner.alt]);
      p.screenshots.forEach(function (s) { add(s.image, [s.caption, s.alt]); });
    });
    var out = {};
    Object.keys(parts).forEach(function (base) {
      out[base] = {};
      Object.keys(parts[base]).forEach(function (use) { out[base][use] = AMH.images.phrase(parts[base][use]); });
    });
    return out;
  }
  function isProductUse(u) {
    var k = AMH.images.index.useOf(u);
    return !!k && k.kind === "product";
  }
  function indexWithProducts(rec, catalog, entries) {
    var out = JSON.parse(JSON.stringify(rec));
    (entries || []).forEach(function (en) {
      var had = out.images.some(function (e) { return e.base === en.base; });
      if (!had) out.images.push(AMH.images.index.typed(en));
    });
    var uses = productUses(catalog);
    out.images.forEach(function (e) {
      var mine = uses[e.base] || {};
      var words = {};
      Object.keys(e.words || {}).forEach(function (u) { if (!isProductUse(u)) words[u] = e.words[u]; });
      e.used = e.used.filter(function (u) { return !isProductUse(u); });
      Object.keys(mine).forEach(function (u) {
        e.used.push(u);
        if (mine[u]) words[u] = mine[u];
      });
      e.words = words;
    });
    return out;
  }
  /* images.js for a record, or null when it holds nothing new and the
     site has the file: an unchanged file makes no diff. While a publish
     waits, the record in this tab is ahead of the site's, so the next
     bundle carries the file again: the newest bundle holds everything
     that is not live. */
  function indexFile(was, rec) {
    var I = AMH.images.index;
    if (I.stampText(was) === I.stampText(rec) && was.stamp && !waiting) return null;
    rec.stamp = TOOL.stamp(I.stampText(rec));
    return I.text(rec, rec.stamp);
  }

  /* An entry for each photo the catalog names that the image engine holds
     and the index lacks, as the index will record it. */
  function heldEntries(catalog, indexRec) {
    var known = imagesFrom(indexRec);
    var out = [];
    imagesOf(catalog).forEach(function (base) {
      var photo = AMH.images.photo(base);
      if (photo && !known[base] && !out.some(function (e) { return e.base === base; })) {
        out.push(AMH.images.index.fromPhoto(photo, base, dayNow()));
      }
    });
    return out;
  }

  /* RENDER THE SITE: every product page, and the catalog page with its
     heading, its cards and its manifest. src is the catalog page's
     source with the editor's edits; the label, the chrome and the icons
     come from it. Returns { pages, catalogPage, label, ctx }. */
  function renderSite(src, catalog, o) {
    var ctx = contextFor(src, { stamp: catalog.stamp, images: o.images, posts: o.logs });
    var pages = {};
    catalog.products.forEach(function (p) { pages[productPath(p.id)] = renderProductPage(p, ctx); });
    var page = TOOL.spliceRegion(src, "downloads-h1", renderHeading(ctx.label));
    if (page !== null) page = TOOL.spliceRegion(page, "downloads-catalog", renderCatalog(catalog.products, ctx));
    if (page !== null) page = TOOL.spliceRegion(page, "downloads-manifest", "\n" + manifestText(catalog));
    if (page === null) {
      throw new Error(CATALOG_PAGE + " lacks one of the three regions a publish writes: downloads-h1, " +
        "downloads-catalog and downloads-manifest.");
    }
    return { pages: pages, catalogPage: page, label: ctx.label, ctx: ctx };
  }

  /* Stage the home page's sample, for the editor to carry into the
     bundle with the other managed pages. A home page without the region
     keeps its bytes: the editor skips the region there, and a page that
     comes back unchanged stays out of the bundle. */
  function stageHome(products, ctx) {
    if (!isManagedPage(HOME_PAGE)) return false;
    return TOOL.stage(HOME_PAGE, HOME_SLUG, renderHighlights(products, ctx));
  }

  /* WHAT A PUBLISH LEAVES BEHIND: each local file the catalog on the site
     names and the new catalog does not, and the page of each product the
     new catalog does not hold. The bundle writes every page without them
     first. No image is left behind: an image stays until Super Delete. */
  function leftBehind(siteCatalog, catalog, names) {
    var now = filePathsOf(catalog);
    var out = Object.keys(filePathsOf(siteCatalog)).filter(function (path) { return !now[path]; });
    siteCatalog.products.forEach(function (p) {
      if (!productIn(catalog, p.id)) out.push(productPath(p.id));
    });
    return out.filter(function (path) { return names.indexOf(path) === -1; }).sort();
  }

  /* THE WRITE ORDER on the folder route. Write a file before the page that
     links to it: the release files and the photos, then the product
     pages, then the managed pages, the sitemap and robots.txt, and the
     image index last. A write that stops leaves no page that names a file
     the folder does not hold, and the catalog in the folder is the old
     one until the end. */
  function writeRank(path) {
    if (path === AMH.images.index.file) return 3;
    if (isManagedPage(path) || path === "sitemap.xml" || path === "robots.txt") return 2;
    if (/^downloads\/[^\/]+\.html$/.test(path)) return 1;
    return 0;
  }

  /* The bytes the browser holds for a bundle before it reads them: each
     held file, and each held photo's files. A bundle is built whole in
     memory, so a bundle over the budget is refused before a byte is read. */
  function heldSizes(catalog) {
    var out = [];
    var named = filePathsOf(catalog);
    Object.keys(heldFiles).forEach(function (path) {
      if (named[path]) out.push({ path: path, bytes: heldFiles[path].bytes || heldFiles[path].blob.size || 0 });
    });
    imagesOf(catalog).forEach(function (base) {
      var photo = AMH.images.photo(base);
      if (!photo || photo.saved) return;
      Object.keys(photo.files).forEach(function (k) {
        out.push({ path: photo.files[k], bytes: (photo.blobs[k] && photo.blobs[k].size) || 0 });
      });
    });
    return out;
  }
  function overBudget(sizes) {
    var total = sizes.reduce(function (sum, s) { return sum + s.bytes; }, 0);
    var max = (TOOL.BUNDLE_MAX_MB || 256) * 1048576;
    if (total <= max) return "";
    var big = sizes.slice().sort(function (a, b) { return b.bytes - a.bytes; }).slice(0, 4);
    return "This bundle holds " + megabytes(total) + ", and one bundle can hold " + (TOOL.BUNDLE_MAX_MB || 256) +
      " MB at most, because the browser makes it in memory. The largest files: " +
      big.map(function (s) { return s.path + " (" + megabytes(s.bytes) + ")"; }).join(", ") +
      ". Publish in two parts: take a release out of the draft for now, or give a large file a link to a host.";
  }

  /* ---------------- K. publish: the draft into the site ---------------- */

  /* PUBLISH, in the order it runs. Each step is one function below, and
     the chain reads as the list:

       1. sayReads      name the files this publish reads
       2. readSaved     read the saved catalog, and check its stamp
       3. renderDraft   apply the draft, and render every page
       4. (in step 3)   splice the heading, the cards and the manifest
       5. collect       the held files, the photos, images.js, the
                        sitemap, robots.txt and the edited pages
       6. checkBundle   refuse a bundle that names a missing file
       7. deliverBundle into the repo folder or into a zip
       8. recordWait    keep the publish as the publish that waits
       9. jobDone       say what happened

     A step that refuses throws, and the chain stops there. Nothing was
     written by then, so the draft and the held files stay as they were. */
  function publish(route, folderWords) {
    var w = { kind: "publish", route: route, files: {}, fellBack: folderWords || "" };
    jobStep("Reading " + CATALOG_PAGE + "...");
    return Promise.resolve()
      .then(function () { return sayReads(w); })
      .then(function () { return readSaved(w); })
      .then(function () { return renderDraft(w); })
      .then(function () { return collect(w); })
      .then(function () { return checkBundle(w); })
      .then(function () { return deliverBundle(w); })
      .then(function () { return recordWait(w); })
      .then(function () { jobDone(w); return w.record; }, function (err) { jobFailed(w, err); return null; });
  }

  /* 1. Say what you will read, so a page opened from disk asks once. A
     product page is never read: the manifest is its only source.
     images.js and search.js load through script tags. */
  function sayReads(w) {
    var reads = [CATALOG_PAGE].concat(isManagedPage(HOME_PAGE) ? [HOME_PAGE] : [],
      TOOL.changedPages().filter(function (p) { return p !== CATALOG_PAGE && p !== HOME_PAGE; }));
    TOOL.expectFiles(reads);
    w.reads = reads;
    return AMH.images.index.load().then(function () {
      if (AMH.images.index.problem()) throw new Error(AMH.images.index.problem());
    });
  }

  /* 2. Read the saved catalog: the staging layer first, then the site.
     Its stamp must be the stamp the draft started from, or the stamp of
     this draft's own publish that waits. Any other stamp means another
     publish changed the catalog, and this draft would undo that work. */
  function readSaved(w) {
    return TOOL.buildPage(CATALOG_PAGE).then(function (built) {
      var read = manifestInSource(built.before);
      if (read.problem) throw new Error(CATALOG_PAGE + ": " + read.problem);
      w.site = read.rec;
      w.src = built.text;
      w.siteLabel = labelIn(built.before);
      var allowed = [w.kind === "publish" && draft ? draft.from : w.site.stamp];
      if (waiting) allowed.push(waiting.stamp);
      if (w.kind === "publish" && allowed.indexOf(w.site.stamp) === -1) {
        throw new Error("Another publish changed the catalog: " + CATALOG_PAGE + " says stamp " +
          (w.site.stamp || "(none)") + ", and this draft started from " + (draft.from || "(none)") +
          ". Reload the page, check the draft, and publish again.");
      }
    });
  }

  /* 3. Apply the draft, and render. The label comes from nav-downloads,
     with its edit when one waits. Every card and every product page is
     rendered with the same renderers the preview uses. 4. The heading,
     the cards and the manifest go into the catalog page's bytes. */
  function renderDraft(w) {
    /* With no draft, a publish carries the menu label alone, on the
       newest catalog: the one that waits, or else the saved one. */
    var catalog = manifestNormal(copyOf(draft ? draft.catalog : waiting ? waitingCatalog() : w.site));
    catalog.stamp = stampAfter(w.site.stamp, catalog);
    w.catalog = catalog;
    return renderWith(w);
  }
  /* The render both jobs share, once w.catalog is the record to write. */
  function renderWith(w) {
    var catalog = w.catalog;
    return logTable().then(function (log) {
      if (log.problem) throw new Error(log.problem);
      w.posts = log.posts;
      var indexRec = AMH.images.index.get() || AMH.images.index.set({});
      w.indexBefore = indexRec;
      w.entries = heldEntries(catalog, indexRec);
      var images = imagesFrom(indexRec);
      w.entries.forEach(function (e) { images[e.base] = e; });
      var out = renderSite(w.src, catalog, { images: images, logs: logsFor(catalog, w.posts) });
      w.pages = out.pages;
      w.catalogPage = out.catalogPage;
      w.label = out.label;
      w.ctx = out.ctx;
    });
  }

  /* 5. Collect the bundle: the catalog page and every product page; each
     held file at its path; the three files of each held photo; images.js
     when an entry or a use changed; the sitemap and robots.txt; the home
     page, when its sample of the catalog changed; and each managed page
     with an edit waiting, so a new menu label reaches every managed page
     in the same bundle. */
  function collect(w) {
    var files = w.files;
    files[CATALOG_PAGE] = bytesOf(w.catalogPage);
    Object.keys(w.pages).forEach(function (path) { files[path] = bytesOf(w.pages[path]); });
    /* the budget, from the sizes the browser holds, before a byte is read */
    var refused = overBudget(heldSizes(w.catalog));
    if (refused) throw new Error(refused);
    var named = filePathsOf(w.catalog);
    var held = Object.keys(heldFiles).filter(function (path) { return named[path]; }).sort();
    jobStep("Reading " + held.length + (held.length === 1 ? " file" : " files") + " the draft holds...");
    return held.reduce(function (chain, path) {
      return chain.then(function () {
        return heldFiles[path].blob.arrayBuffer().then(function (buf) { files[path] = new Uint8Array(buf); });
      });
    }, Promise.resolve()).then(function () {
      return AMH.images.files(imagesOf(w.catalog));
    }).then(function (photoBytes) {
      Object.keys(photoBytes).forEach(function (path) { files[path] = photoBytes[path]; });
      var after = indexWithProducts(w.indexBefore, w.catalog, w.entries);
      var text = indexFile(w.indexBefore, after);
      if (text !== null) { files[AMH.images.index.file] = bytesOf(text); w.indexAfter = after; }
      var base = textOf((AMH.config || {}).publicUrl);
      if (base && base.slice(-1) !== "/") base += "/";
      var generated = monthPaths(w.posts).concat(w.catalog.products.map(function (p) { return productPath(p.id); }));
      files["sitemap.xml"] = bytesOf(TOOL.sitemapText(base, generated, w.catalog.stamp, GENERATED_BY));
      files["robots.txt"] = bytesOf(TOOL.robotsText(base, w.catalog.stamp, GENERATED_BY));
      stageHome(w.catalog.products, w.ctx);
      return TOOL.carryEditedPages(files, { tag: "downloads", lost: "The Downloads bundle is written without it." });
    }).then(function (carried) {
      w.carried = carried;
    });
  }

  /* 6. Check the bundle before a byte is written. Each local file the
     catalog names must be in the bundle or already published, and each
     image must be held or on the site. A missing one is named, and the
     draft stays as it is. */
  function checkBundle(w) {
    var problem = manifestProblem(w.catalog);
    if (problem) throw new Error(problem);
    var published = filePathsOf(w.site);
    var lost = Object.keys(filePathsOf(w.catalog)).filter(function (path) {
      return !w.files[path] && !published[path];
    });
    /* A rebuild writes what the site already shows, so only a publish
       asks for its images. */
    var known = imagesFrom(w.indexBefore);
    if (w.kind === "publish") {
      imagesOf(w.catalog).forEach(function (base) {
        if (!known[base] && !w.entries.some(function (e) { return e.base === base; }) && lost.indexOf(base) === -1) lost.push(base);
      });
    }
    if (lost.length) {
      throw new Error("This browser does not hold " + lost.sort().join(", ") + ", and the site does not hold " +
        (lost.length === 1 ? "it" : "them") + " either. Select " + (lost.length === 1 ? "it" : "them") +
        " again in the product's form, then publish.");
    }
    w.names = Object.keys(w.files).sort();
    w.orphans = leftBehind(w.site, w.catalog, w.names);
    var zipProblem = TOOL.zipCheck ? TOOL.zipCheck(w.names.map(function (n) { return { name: n, bytes: w.files[n] }; })) : "";
    if (zipProblem) throw new Error(zipProblem);
  }

  /* 7. Deliver with the editor kit: the folder route writes in the order
     above, and moves what this publish left behind into deletethese/;
     the zip route downloads one zip. A folder write that fails falls back
     to the zip, and the record says so. */
  function deliverBundle(w) {
    jobStep("Writing " + w.names.length + " files...");
    w.zipName = "downloads-" + w.kind + "-" + dayNow() + ".zip";
    w.record = { kind: w.kind, route: w.route, wrote: [], moved: [], orphans: w.orphans.slice(),
                 fellBack: w.fellBack, stamp: w.catalog.stamp };
    return TOOL.deliver(w.files, w.names, w.zipName, w.record, { tag: "downloads", rank: writeRank });
  }

  /* 8. Record. After a folder write the editor drops the edits it wrote,
     and the image engine lets go of the photos it wrote. The published
     catalog is kept as the publish that waits, until the site shows it. */
  function recordWait(w) {
    var rec = w.record;
    if (rec.route === TOOL.ROUTE.folder && rec.wrote.length) {
      TOOL.savedPages(rec.wrote.filter(isManagedPage));
    } else {
      TOOL.markExported();
    }
    if (w.indexAfter) AMH.images.index.set(w.indexAfter);
    waiting = { stamp: w.catalog.stamp, page: w.catalogPage, entries: w.entries, route: rec.route, at: Date.now() };
    return draftSave().then(function () {
      drawCatalogPage();
      return w.after ? w.after(rec) : null;
    });
  }

  /* ---------------- L. rebuild: every page again, from saved files ---------------- */

  /* REBUILD writes the catalog's three regions, every product page, the
     sitemap and the image index again, from the catalog the site holds.
     It applies no draft, and it works on a site with no blog. Run it
     after an engine upgrade that changes the product page, and after a
     save that changes the shared header or footer.

     w.without is an image's base path: every product loses it first, so
     no page names it. w.after(record) runs once the bundle is written;
     Super Delete moves the image's files there. The steps are the
     publish's, with renderSaved in place of renderDraft. */
  function rebuild(opts, route, folderWords) {
    var o = opts || {};
    var w = { kind: "rebuild", route: route, files: {}, fellBack: folderWords || "",
              without: o.without ? String(o.without) : "", after: o.after || null };
    jobStep("Reading " + CATALOG_PAGE + "...");
    return Promise.resolve()
      .then(function () { return sayReads(w); })
      .then(function () { return readSaved(w); })
      .then(function () { return renderSaved(w); })
      .then(function () { return collect(w); })
      .then(function () { return checkBundle(w); })
      .then(function () { return deliverBundle(w); })
      .then(function () { return recordWait(w); })
      .then(function () { jobDone(w); return w.record; }, function (err) { jobFailed(w, err); return null; });
  }
  function renderSaved(w) {
    var catalog = manifestNormal(copyOf(w.site));
    if (w.without) {
      catalog.products.forEach(function (p) {
        if (p.banner && p.banner.image === w.without) p.banner = null;
        p.screenshots = p.screenshots.filter(function (s) { return s.image !== w.without; });
      });
    }
    catalog.stamp = stampAfter(w.site.stamp, catalog);
    w.catalog = catalog;
    return renderWith(w);
  }

  /* ---------------- M. the live check ---------------- */

  /* THE LIVE CHECK, when the catalog page loads. A catalog that carries
     the stamp of the publish that waits means that publish is on the
     site. Its files are on the site now, so the browser lets them go, and
     the keep list lets go of its photos. The draft goes too, when nothing
     changed after the publish; else it now starts from the live catalog.
     Until then, each publish is made from the whole draft, so the newest
     bundle holds everything that is not live. */
  function liveCheck() {
    if (!waiting || !savedCatalog || savedCatalog.stamp !== waiting.stamp) return false;
    console.info("[downloads] this page carries publish " + waiting.stamp + ", so it is on the site. " +
      "The browser lets go of the files it held for it.");
    var published = waitingCatalog();
    waiting = null;
    if (draft) {
      if (sameRecord(draft.catalog, published)) draft = null;
      else draft.from = savedCatalog.stamp;
    }
    heldTrim();
    keepSync();
    draftSave();
    return true;
  }

  /* ---------------- N. the Publish and the Rebuild box ---------------- */

  /* The menu label waits as an edit when the page shows another label
     than the one it was served with. */
  var servedLabel = DEFAULT_LABEL;
  var servedHeading = "";
  function labelWaits() { return labelOnPage() !== servedLabel; }

  /* Why a job cannot start now, or "". */
  function jobRefused(kind, opts) {
    if (!onCatalog) return "the Downloads composer lives on " + CATALOG_PAGE;
    if (job) return "A Downloads " + job + " is running. Wait for it to finish.";
    if (AMH.tool.blog && AMH.tool.blog.busy && AMH.tool.blog.busy()) return "Wait for the blog's publish to finish.";
    if (form || rform || labelBox) return "Apply or cancel the open form first.";
    if (savedProblem) return CATALOG_PAGE + ": " + savedProblem;
    if (kind === "publish") {
      if (!draft && !labelWaits()) {
        return "Nothing waits to publish. Rebuild writes every Downloads page again from the saved catalog.";
      }
      var lost = missingFiles().concat(missingPhotos());
      if (lost.length) return "Select these again in the product's form first: " + lost.join(", ") + ".";
    }
    if (kind === "rebuild") {
      if (waiting) {
        return "A Downloads publish waits (stamp " + waiting.stamp + "). Upload it and reload this page " +
          "first: a rebuild writes the catalog the site holds.";
      }
      if (opts.without && draft && imagesOf(draft.catalog).indexOf(opts.without) !== -1) {
        return "The Downloads draft uses this image. Take it out of the draft first.";
      }
    }
    return "";
  }

  /* OPEN THE BOX: what the job writes, and the two routes. The folder is
     asked for on the press, because the browser lets a page open its
     folder picker only inside a click. A Super Delete's rebuild has the
     folder in hand already, and it runs at once. Resolves the record, or
     null when nothing was written. */
  function jobOpen(kind, opts) {
    var o = opts || {};
    var why = jobRefused(kind, o);
    if (why) {
      if (TOOL && TOOL.ask && onCatalog) {
        TOOL.ask({ tag: kind === "publish" ? "PUBLISH" : "REBUILD", title: "Not now", only: true, yes: "Close", lines: [why] });
      }
      console.warn("[downloads] " + why);
      return Promise.resolve(null);
    }
    TOOL.injectStyles();
    return new Promise(function (resolve) {
      var ui = boxBuild({ tag: kind === "publish" ? "PUBLISH" : "REBUILD", cls: "dl-ed-job ced-modal--flow",
        title: kind === "publish" ? "Publish the Downloads draft" : "Rebuild every Downloads page",
        onClose: function () { if (!job) jobClose(); } });
      /* The promise settles once: with the record when the job ends, or
         with null when the box closes before a job ran. */
      var settled = false;
      var settle = function (rec) { if (!settled) { settled = true; resolve(rec || null); } };
      jobBox = { ui: ui, kind: kind, settle: settle, opener: doc.activeElement };
      jobPlanLines(kind, o).forEach(function (line) { ui.body.appendChild(make("p", "dl-ed-job__line", line)); });
      var run = function (pick) {
        Array.prototype.forEach.call(ui.btns.querySelectorAll("button"), function (b) { b.disabled = true; });
        job = kind;
        var go = kind === "publish" ? publish(pick.route, pick.words) : rebuild(o, pick.route, pick.words);
        go.then(function (rec) {
          job = "";
          settle(rec);
        });
      };
      ui.btns.appendChild(edButton("Cancel", "", jobClose));
      ui.btns.appendChild(make("span", "ced-spacer"));
      if (o.without) {
        ui.show();
        run({ route: TOOL.ROUTE.folder, words: "" });
        return;
      }
      ui.btns.appendChild(edButton("Download a zip", "", function () { run({ route: TOOL.ROUTE.zip, words: "" }); }));
      if (TOOL.hasPicker && TOOL.hasPicker()) {
        ui.btns.appendChild(edButton("Write into the repo folder", "ced-btn--accent", function () {
          folderFirst().then(run);
        }));
      }
      ui.show();
      var first = ui.btns.querySelector(".ced-btn--accent") || ui.btns.lastChild;
      if (first && first.focus) first.focus();
    });
  }
  /* The folder for the folder route: the one in hand, or the picker now. A
     refusal sends the bundle to a zip, and the Done step says why. */
  function folderFirst() {
    if (TOOL.repoWriteReady()) return Promise.resolve({ route: TOOL.ROUTE.folder, words: "" });
    return TOOL.pickRepoWrite().then(function (handle) {
      return handle ? { route: TOOL.ROUTE.folder, words: "" }
        : { route: TOOL.ROUTE.zip, words: "The folder was not chosen, so the bundle was downloaded instead." };
    }, function (err) {
      return { route: TOOL.ROUTE.zip, words: (err && err.message ? err.message : String(err)) +
        " The bundle was downloaded instead." };
    });
  }
  /* What the box says before the job runs. */
  function jobPlanLines(kind, o) {
    if (kind === "rebuild") {
      var n = savedCatalog.products.length;
      var lines = ["The catalog and " + n + (n === 1 ? " product page are" : " product pages are") +
        " written again from the catalog the site holds, with the current design and chrome. The draft is not applied.",
        "The sitemap and the image index are written with them, and so is the sample of the catalog on " +
        HOME_PAGE + " when that page has one."];
      if (o.without) lines.unshift("Every product loses " + (o.name || o.without) + " first.");
      return lines;
    }
    var plan = publishPlan();
    var lines = ["Pages: " + plan.pages.concat(["sitemap.xml", "robots.txt"]).join(", ") + "."];
    if (isManagedPage(HOME_PAGE)) lines.push("The sample of the catalog on " + HOME_PAGE + " is written again when it changes.");
    if (plan.files.length) lines.push("Files: " + plan.files.join(", ") + ".");
    if (plan.photos.length) lines.push("Images: " + plan.photos.length + " in img/work/, three files each.");
    if (plan.removed.length) lines.push("Taken out: " + plan.removed.join(", ") + ". Their files are left behind for you to delete.");
    if (labelWaits()) lines.push("The menu label " + labelOnPage() + " goes to every page and to the catalog heading.");
    lines.push("The folder route writes into the repo folder. The zip route downloads one zip to extract at the repo's root.");
    return lines;
  }
  /* A line on the box while the job runs. */
  function jobStep(words) {
    if (!jobBox) return;
    jobBox.ui.status.textContent = words;
    jobBox.ui.status.classList.remove("is-warn");
  }
  function jobList(head, paths) {
    var wrap = make("div", "dl-ed-job__group");
    wrap.appendChild(make("p", "dl-ed-job__line", head));
    var ul = make("ul", "dl-ed-note__list");
    paths.forEach(function (p) { ul.appendChild(make("li", "", p)); });
    wrap.appendChild(ul);
    return wrap;
  }
  /* 9. Say what happened: the files written, or the zip; what moved, or
     what to delete; and that the commit and the push are the owner's. */
  function jobDone(w) {
    var rec = w.record;
    console.info("[downloads] " + w.kind + " " + rec.stamp + " delivered by the " + rec.route + " route.");
    if (!jobBox) return;
    var body = jobBox.ui.body;
    body.innerHTML = "";
    var head = w.kind === "publish" ? "Published. The catalog's stamp is " + rec.stamp + "."
      : "Rebuilt. The catalog's stamp is " + rec.stamp + ".";
    body.appendChild(make("p", "dl-ed-note__lead", head));
    if (rec.fellBack) body.appendChild(make("p", "dl-ed-note__warn", rec.fellBack));
    if (rec.partial) {
      body.appendChild(make("p", "dl-ed-note__warn", "The folder holds part of the bundle: " + rec.partial.wrote.length +
        " files, up to " + (rec.partial.stopped || "a file") + ". The zip holds all of it. A second publish writes the rest."));
    }
    if (rec.route === TOOL.ROUTE.folder && rec.wrote.length) {
      body.appendChild(jobList("Written into the repo folder, " + rec.wrote.length + " files:", rec.wrote));
      if (rec.moved && rec.moved.length) body.appendChild(jobList("Moved into deletethese/, to empty when you are sure:", rec.moved));
    } else {
      body.appendChild(make("p", "dl-ed-job__line", "Downloaded " + w.zipName + ". Extract it at the root of the repo, over the files that are there."));
      if (rec.orphans.length) body.appendChild(jobList("Nothing names these files now. Delete them from the repo:", rec.orphans));
    }
    if (rec.superDeleted) {
      body.appendChild(jobList(rec.superDeleted.name + " left the index. Its files moved into deletethese/:", rec.superDeleted.moved));
    }
    if (rec.superDeleteFailed) body.appendChild(make("p", "dl-ed-note__warn", rec.superDeleteFailed.why));
    if (hasLog() && w.label !== w.siteLabel) {
      body.appendChild(make("p", "dl-ed-job__line", "A month page shows the new menu label after the next blog rebuild: " +
        "run edit.blog.rebuild() on blog.html."));
    }
    body.appendChild(make("p", "dl-ed-job__line", "Review the change, then commit and push. The commit and the push are yours. " +
      (draft ? "The draft and its files stay in this browser until this page loads with stamp " + rec.stamp + "."
        : "Reload this page after the push: it shows stamp " + rec.stamp + " when the " + w.kind + " is on the site.")));
    jobFinish("Close");
  }
  function jobFailed(w, err) {
    var words = err && err.message ? err.message : String(err);
    console.warn("[downloads] " + w.kind + " stopped: " + words);
    if (!jobBox) return;
    var body = jobBox.ui.body;
    body.innerHTML = "";
    body.appendChild(make("p", "dl-ed-note__lead", (w.kind === "publish" ? "Not published. " : "Not rebuilt. ") +
      (err && err.partial ? "Part of the bundle is in the folder." : "Nothing was written.")));
    body.appendChild(make("p", "dl-ed-note__warn", words));
    if (err && err.partial) body.appendChild(jobList("The folder holds:", err.partial.wrote));
    body.appendChild(make("p", "dl-ed-job__line", "The draft and the files it holds are as they were."));
    jobFinish("Close");
  }
  function jobFinish(label) {
    var btns = jobBox.ui.btns;
    btns.innerHTML = "";
    btns.appendChild(make("span", "ced-spacer"));
    var close = edButton(label, "ced-btn--accent", jobClose);
    btns.appendChild(close);
    jobBox.ui.status.textContent = "";
    close.focus();
  }
  function jobClose() {
    if (!jobBox || job) return;
    var box = jobBox;
    jobBox = null;
    box.ui.hide();
    if (box.opener && box.opener.isConnected && box.opener.focus) box.opener.focus();
    box.settle(null);
  }

  /* ---------------- O. what the blog's publish asks ---------------- */

  /* The catalog the blog's questions answer from, for one blog write:
     { src, catalog, entries }. A Downloads publish that waits answers with
     the catalog page it wrote, until the site carries its stamp. Else the
     site's catalog page answers, with the editor's edits. The draft never
     answers, so a blog publish cannot deliver work the owner has not
     published. */
  var blogFrom = null;

  /* The publish that waits, read from the database on a page that is not
     the catalog page. The catalog page has read it at its start. */
  function waitingLoad() {
    if (onCatalog) return draftReady;
    return draftRun("readonly", function (st) { return { waits: st.state.get("waiting") }; }).then(function (got) {
      var w = got.waits.result;
      waiting = w && w.stamp && typeof w.page === "string"
        ? { stamp: w.stamp, page: w.page, entries: Array.isArray(w.entries) ? w.entries : [], route: textOf(w.route), at: countOf(w.at) }
        : null;
    }, function () { waiting = null; });
  }
  function blogReady() {
    blogFrom = null;
    return waitingLoad().then(function () { return TOOL.buildPage(CATALOG_PAGE); }).then(function (built) {
      var site = manifestInSource(built.before);
      var live = !waiting || site.rec.stamp === waiting.stamp;
      var src = live ? built.text : waiting.page;
      var read = live ? site : manifestInSource(src);
      if (read.problem) throw new Error(CATALOG_PAGE + ": " + read.problem + " The blog's publish stops, because its sitemap would lose the product pages.");
      blogFrom = { src: src, catalog: read.rec, entries: live ? [] : waiting.entries, waits: !live };
    });
  }
  function blogAsked() {
    if (!blogFrom) throw new Error("The Downloads slot was asked before ready() read the catalog.");
    return blogFrom;
  }
  function blogPaths() {
    return blogAsked().catalog.products.map(function (p) { return productPath(p.id); });
  }
  function blogUses(rec) {
    var from = blogAsked();
    return indexWithProducts(rec, from.catalog, from.entries);
  }
  /* The product pages whose Development Log can change: each product with
     one of the tags, or with any tag when tags is null. Each is rendered
     with posts, the post table after the blog's write. */
  function blogLogPages(posts, tags) {
    var from = blogAsked();
    var want = tags ? tagsNormal(tags).map(function (t) { return t.toLowerCase(); }) : null;
    var products = from.catalog.products.filter(function (p) {
      if (!p.tags.length) return false;
      return !want || p.tags.some(function (t) { return want.indexOf(t.toLowerCase()) !== -1; });
    });
    if (!products.length) return Promise.resolve({});
    return AMH.images.index.load().then(function (indexRec) {
      var images = imagesFrom(indexRec);
      from.entries.forEach(function (e) { if (!images[e.base]) images[e.base] = e; });
      var logs = {};
      products.forEach(function (p) { logs[p.id] = postsFor(p.tags, posts || []); });
      var ctx = contextFor(from.src, { stamp: from.catalog.stamp, images: images, posts: logs });
      var out = {};
      products.forEach(function (p) { out[productPath(p.id)] = bytesOf(renderProductPage(p, ctx)); });
      return out;
    });
  }
  function blogWaits() { return !!(blogFrom && blogFrom.waits); }
  /* The home page's sample, from the catalog the blog answers from, so a
     blog bundle and a Downloads bundle write the same region. Resolves
     { page, slug, html }, or null when the home page is not a managed
     page. */
  function blogHighlights() {
    var from = blogAsked();
    if (!isManagedPage(HOME_PAGE)) return Promise.resolve(null);
    return AMH.images.index.load().then(function (indexRec) {
      var images = imagesFrom(indexRec);
      from.entries.forEach(function (e) { if (!images[e.base]) images[e.base] = e; });
      var ctx = contextFor(from.src, { stamp: from.catalog.stamp, images: images });
      return { page: HOME_PAGE, slug: HOME_SLUG, html: renderHighlights(from.catalog.products, ctx) };
    });
  }

  /* A product page's links bring the owner here with ?edit= in the
     address. Answer it once, and take it out of the address, so a reload
     is a plain page and Back is not a loop. */
  function arriveFromAddress() {
    var ask = new URLSearchParams(location.search);
    var what = ask.get(ASK_EDIT);
    if (!what) return;
    var tab = ask.get(ASK_TAB) || "";
    var addRelease = ask.get(ASK_ADD) === "release";
    var clear = {};
    clear[ASK_EDIT] = null;
    clear[ASK_TAB] = null;
    clear[ASK_ADD] = null;
    AMH.site.setUrl(AMH.site.paramUrl(clear), false);
    if (!editorOn()) window.edit();
    /* The editor refused to open, and its box says why. */
    if (!editorOn()) return;
    /* A link from an old product page can name a product the draft took
       out. The owner followed a link, so the answer is on screen. */
    if (what !== "new" && !productIn(catalogNow(), what)) {
      TOOL.ask({ tag: "DOWNLOADS", title: "No product has that id", only: true, yes: "Close",
                 lines: ["The link asked for the product " + what + ", and the catalog has no such product. " +
                         "It can be a product the draft took out."] });
      return;
    }
    composerOpen(what === "new" ? null : what, tab);
    if (addRelease && form) {
      formTab("releases");
      releaseOpen(null);
    }
  }

  /* ==========================================================
     6. CLEANUP
     ----------------------------------------------------------
     A page the browser keeps for Back comes back as it was left.
     A section caught mid-run would come back at a height it never
     settles from, so every run ends at its end before the page goes.
     ========================================================== */
  function settleAll() {
    runs.slice().forEach(function (run) {
      run.anim.finish();
      settle(run);
    });
    /* The composer's preview frame goes with the page. The draft is in
       its database already, so nothing else has to be written here. */
    previewStop();
  }
  window.addEventListener("pagehide", settleAll);

  /* ==========================================================
     7. ENTRY POINT AND EXPORTS
     ----------------------------------------------------------
     AMH.downloads is the engine, for the composer, the blog's
     publish and the suite. The reader's side starts on the page
     that needs it.
     ========================================================== */
  AMH.downloads = {
    CATALOG_PAGE: CATALOG_PAGE,
    PRODUCT_DIR: PRODUCT_DIR,
    MANIFEST_ID: MANIFEST_ID,
    LABEL_SLUG: LABEL_SLUG,
    DEFAULT_LABEL: DEFAULT_LABEL,
    HOME_PAGE: HOME_PAGE,
    HOME_SLUG: HOME_SLUG,
    GENERATED_BY: GENERATED_BY,
    /* the manifest; see section 4 */
    manifest: {
      V: MANIFEST_V,
      empty: manifestEmpty,        /* a record with no product */
      read: manifestRead,          /* text -> { rec, problem } */
      onPage: manifestOnPage,      /* the open page's manifest */
      inSource: manifestInSource,  /* a page source's manifest */
      normal: manifestNormal,      /* a record, typed and in order */
      problem: manifestProblem,    /* what is wrong with a record, or "" */
      text: manifestText           /* a record, as the text the page holds */
    },
    /* the ids; see section 2 */
    ids: { PRODUCT: PRODUCT_ID, RELEASE: RELEASE_ID, FILE_NAME: FILE_NAME, from: idFrom, free: idFree },
    productPath: productPath,      /* "downloads/<id>.html" */
    filePath: filePath,            /* "downloads/<product>/<release>/<name>" */
    currentRelease: currentRelease,
    earlierReleases: earlierReleases,
    filesInOrder: filesInOrder,
    labelIn: labelIn,              /* the menu label in a page's source */
    contextFor: contextFor,        /* what a render reads that is not a product */
    imagesFrom: imagesFrom,        /* the image index's record, by base path */
    /* the renderers; pure, see the file header */
    renderHeading: renderHeading,
    renderCard: renderCard,
    renderCatalog: renderCatalog,
    renderHighlights: renderHighlights,
    renderProductPage: renderProductPage,
    dateLabel: dateLabel,
    /* the composer, for the console and the suite; see section 5 */
    composer: {
      open: function (id, tab) { return composerOpen(id || null, tab || ""); },
      ready: function () { return draftReady; },       /* the restore, as a promise */
      draft: function () { return draft ? copyOf(draft) : null; },
      /* each held file, without its bytes */
      held: function () {
        return Object.keys(heldFiles).sort().map(function (path) {
          var f = heldFiles[path];
          return { path: path, name: f.name, type: f.type, bytes: f.bytes };
        });
      },
      /* the held files' bytes, by path, for the publish that takes them */
      heldBlobs: function () {
        var out = {};
        Object.keys(heldFiles).forEach(function (path) { out[path] = heldFiles[path].blob; });
        return out;
      },
      missing: function () { return { files: missingFiles(), photos: missingPhotos() }; },
      plan: publishPlan,
      memoryOnly: function () { return draftMemoryOnly; },
      discard: draftDiscard,
      postsFor: postsFor,
      safeFileName: safeFileName,
      label: labelOnPage,
      /* the writes; see K, L and M in section 5 */
      publish: function () { return jobOpen("publish", {}); },
      rebuild: function (opts) { return jobOpen("rebuild", opts || {}); },
      waiting: function () { return waiting ? { stamp: waiting.stamp, route: waiting.route, at: waiting.at } : null; },
      busy: function () { return job; },
      stamps: stampsKnown,
      productUses: productUses
    }
  };

  /* THE EDITOR'S SLOT. tool.js never names this file: it reads the hooks
     below from AMH.tool.downloads. They answer on every page that loads
     this file, and the composer itself works on the catalog page only. */
  function register() {
    if (!AMH.tool || !AMH.tool.downloadsRegister) return;
    AMH.tool.downloadsRegister({
      open: function (id, tab) { return composerOpen(id || null, tab || ""); },
      editor: function (on) {
        if (onCatalog) draftReady.then(drawCatalogPage);
        else if (onProduct) drawProductLinks(on);
      },
      /* a draft that a publish has delivered is held for the live check,
         and it is no work to lose */
      dirty: function () {
        return (!!draft && !(waiting && sameRecord(draft.catalog, waitingCatalog()))) ||
          !!(form && form.changed) || !!(rform && rform.changed);
      },
      busy: function () { return !!job; },
      holds: function () { return draft ? imagesOf(draft.catalog) : []; },
      publish: function () { return jobOpen("publish", {}); },
      rebuild: function (opts) { return jobOpen("rebuild", opts || {}); },
      stamps: stampsKnown,
      /* the blog's questions; see O in section 5 */
      ready: blogReady,
      paths: blogPaths,
      uses: blogUses,
      logPages: blogLogPages,
      waits: blogWaits,
      highlights: blogHighlights
    });
  }
  register();

  function start() {
    Array.prototype.forEach.call(doc.querySelectorAll("details"), function (details) {
      var summary = details.firstElementChild;
      if (summary && summary.classList.contains("dl-disclosure")) wireDisclosure(details);
    });
    Array.prototype.forEach.call(doc.querySelectorAll(".dl-section--shots"), wireStrip);

    /* The composer: on the catalog page, and the edit links on a product
       page. The preview's frame and a page with no editor stop here. */
    TOOL = AMH.tool || null;
    if (!TOOL || !TOOL.editorOn) return;
    if (TOOL.addStyles) TOOL.addStyles(EDIT_CSS);
    onCatalog = !!doc.getElementById(MANIFEST_ID) && !!doc.getElementById("downloadsCatalog");
    onProduct = doc.body.classList.contains("dl-product");
    if (onProduct && editorOn()) drawProductLinks(true);
    if (!onCatalog) return;
    var read = manifestOnPage();
    savedCatalog = read.rec;
    savedProblem = read.problem;
    if (savedProblem) console.warn("[downloads] " + savedProblem);
    /* The label and the heading as the page was served, before the editor
       puts a waiting edit back. A label edit waits when the two labels
       differ later; a rebuild is due when these two differ. */
    servedLabel = labelOnPage();
    var h1 = doc.getElementById("downloadsTitle");
    servedHeading = h1 ? h1.textContent.replace(/\s+/g, " ").trim() : "";
    /* The editor puts a waiting label edit back one tick after its own
       script runs, so the heading follows it after that tick. */
    window.setTimeout(headingSync, 0);
    draftReady = draftRestore().then(function () {
      liveCheck();
      if (draft) console.info("[downloads] a Downloads draft waits. Turn the editor on to see it.");
      headingSync();
      if (editorOn()) drawCatalogPage();
      arriveFromAddress();
    });
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
