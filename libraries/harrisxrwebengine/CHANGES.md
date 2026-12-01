# Changes

Each release of the engine, newest first. The version is the one in
`release.js`. Each entry is the summary of the commit that made the
release, word for word.

The engine is made in its own repository. From 1.1.1 on, the commit that
makes a release carries the release's version, such as `V1.1.1`.

Entries up to 1.1.0 come from the engine's first home: the repository of
the portfolio site it was made for. They carry that repository's commit
numbers, `V0NN`. Those commits also changed that site, so some lines name
its pages.

A site upgrades by the steps in section 10 of `README.md`. When an entry
says the month pages changed, the site runs a rebuild after the upgrade.

## 1.4.2

V1.4.2 - show the engine's version in the site editor's panel
- add the release from release.js beside the panel's name
- name the panel's version in the guide's upgrade steps
- bump release.js, the site's pin and the lawn fixture's pin to 1.4.2

## 1.4.1

V1.4.1 - show a sample of the Downloads catalog on the home page
- add the home page's sample, the generated region downloads-highlights
- write it at each Downloads publish and rebuild, and at each blog write
- skip the region quietly on a home page that does not carry it
- give a card's title a heading level, for a card under a section's h2
- stop each browser store's open that has no answer in 10 seconds
- keep the line a Media box action wrote through the box's first redraw
- bump release.js, the site's pin and the lawn fixture's pin to 1.4.1

## 1.4.0

V1.4.0 - add Publish and Rebuild to the Downloads composer
- publish the draft in one bundle, into the repo folder or a zip
- write a file before the page that links to it
- keep the publish that waits until the catalog shows its stamp
- move or name the files a removed product or release leaves behind
- rebuild every Downloads page from the saved catalog
- record each product use of an image in images.js
- super delete a product's image through a Downloads rebuild
- keep each Development Log current from the blog's writes
- compare the catalog's stamp in the folder check
- bump release.js and the site's pin to 1.4.0

## 1.3.0

V1.3.0 - add the Downloads composer to edit mode
- give the editor a second slot, AMH.tool.downloads, and its console names
- keep a composer's photos on a keep list that every page reads
- refuse a super delete of an image the Downloads draft holds
- add the product form: details, images, releases, sections, tags, preview
- add the release form, with local files and links to a host
- keep the draft and its files in a database of their own
- add the catalog's edit controls, its draft note and Rename menu
- add a product page's edit links, which open the catalog page
- bump release.js and the site's pin to 1.3.0

## 1.2.0

V1.2.0 - add the Downloads engine and its catalog page
- move the chrome lift, sitemap, robots and delivery into the editor kit
- give the folder write an optional write order
- add downloads.js: the manifest, its ids and two renderers
- add the product page's screenshot strip and opening sections
- add the Downloads styles to engine.css
- add downloads.html and the shared Downloads menu item
- add the downloads setting and the guide's Downloads contract
- bump release.js and the site's pin to 1.2.0

## 1.1.1

V1.1.1 - point the guide at the engine's new home
- bump release.js and the site's pin to 1.1.1
- make the engine's own website the worked example
- name the marker checker without its old path
- name the test fixtures in comments without paths
- say which home each CHANGES entry came from

## 1.1.0

V102 - put About in a shared footer and bump the engine to 1.1.0
- add about.html with its own heading and SEO
- move About and Contact into one site footer
- share the seven About regions across every page
- lift the site footer into every month page
- make the portrait glow the default fill
- add CHANGES.md with the engine's commit summaries

## 1.0.1

V101 - repair the image index and bump the engine to 1.0.1
- read a staged bundle's index at first load
- keep the index waiting after a zip export
- put a folder-written index into the layer
- add three IR checks to the gate
- bump the engine and both pins to 1.0.1
- update the guide for the staging layer

## 1.0.0

V100 - add a second site on the engine and fix nested paths
- add the lawn fixture as a second site
- keep every editor path as a root path
- drop a reverted shared edit from every page
- add the LW section of 28 lawn checks
- add a site option to the marker checker
- write the library README as the integration guide

V099 - free the editor from the blog and scope storage per site
- add the composer slot the editor reads
- move the tag grammar into the image engine
- name every storage key through the site's id
- recognize a repo folder by its siteId
- restore the NUL escapes in markdown.js
- stop the edit link when the pin fails

V098 - move the engine into a library with a site config
- add release.js, engine.css and the pin check
- add site.config.js for the site's own facts
- move the eight trunks into libraries/harrisxrwebengine
- replace root guesses with helpers in site.js
- split site.css into engine.css and site.css
- reword the publish law for the staging layer
