# E-Docu Sign (public version)

A standalone static web app. An admin creates a signing document from a PDF,
states the signatures needed, and sends each signer their own signing link.
The signer opens the link, completes only their fields, signs, and submits.
The admin can then download a signed PDF with the signatures embedded.

No build step is needed. The site is plain HTML, CSS, and JavaScript.
PDF viewing uses pdf.js 3.11.174 (the script and its worker are pinned to the
same version). Signed PDFs are built with pdf-lib 1.17.1. Both load from CDNs.

## Important limitation: where documents live

Documents, PDFs, and signatures are stored in the browser on the device that
created them, using IndexedDB. There is no server and no shared database.

That means:

- A signing link opens the signing page publicly, from any device.
- But a document created in the admin browser is only present in that
  browser. A signer opening the link on a different phone or computer will
  see a message that the document is not on that device.
- For true cross device signing, add a shared backend later (for example a
  database plus file storage) and save documents there instead of IndexedDB.

## Deploy with GitHub and Netlify

1. Push this folder to a GitHub repository.
   - Create a new repository on GitHub, for example `edocusign`.
   - Add these files at the root of the repository: `index.html`,
     `styles.css`, `app.js`, `netlify.toml`, and this `README.md`.
   - Commit and push.
2. Create the Netlify site.
   - Sign in to Netlify and choose Add new site, then Import an existing
     project.
   - Connect GitHub and select the `edocusign` repository.
   - Build command: leave it empty. Publish directory: `.` (a single dot).
     The `netlify.toml` in this folder already sets the publish directory.
   - Deploy the site.
3. Claim the site name `edocusign`.
   - In Netlify, open Site configuration, then Site details, then Change
     site name.
   - Set the name to `edocusign`.
   - If the name is still free, your public address becomes
     `https://edocusign.netlify.app`
   - If it is taken, Netlify will say so at that step. Pick a close name
     instead, for example `edocu-sign`, and your address changes to match.
4. Send signing links.
   - Open your Netlify address, create a document, place the fields, and use
     the Copy link button on each signer row.
   - Links look like this:
     `https://edocusign.netlify.app/#/sign/<token>`

## How to use it

- Admin console: create a document, upload the PDF, add signers (try the
  placeholders John Doe and Jane Doe), then place Signature, Initials, Date,
  Name, and Text fields by clicking on the PDF pages. Drag a field to move
  it. Click a field in placing mode to remove it, or hold Shift and click.
- Signer page: the signer taps each of their fields, signs by drawing,
  typing, or uploading an image of their signature, ticks the consent box,
  and submits.
- Download: the admin, or a signer, can download the signed PDF. When every
  signer has signed, a signature certificate page is added at the end.

## Files

- `index.html` loads the app, pdf.js, and pdf-lib.
- `styles.css` holds all styling. The layout is mobile first.
- `app.js` holds the admin console, the signer view, IndexedDB storage,
  signature capture, and signed PDF generation.
- `netlify.toml` sets the publish directory and a fallback to `index.html`.
