# Customer portal

This is the private portal for It’s Time Graphics. Customers sign in and send a business-card reorder or a fleet-graphics request. You use the staff pages to add organizations, card versions, and vehicles, and to answer those requests.

Prices are not in this portal. The staff request page has a Suggested quote box that says pricing will be added later.

The pages are plain HTML, CSS, and JavaScript. There is no build step. Search engines are asked to skip `/portal/` (`noindex` on every portal page).

## Try it before Supabase is connected

Until two keys are pasted into `portal/js/config.js`, the portal runs in **demo mode**. A yellow banner says so. Example data stays in this browser only.

1. Open the portal. On the public site, use the Customer login link in the footer. The address is `/portal/` on your domain, or `/its-time-graphics/portal/` on GitHub Pages.
2. Choose **Continue as Berwyn Heights Police Department** or **Continue as WSSC Water**. These are example organizations, not live accounts.
3. Staff pages are at `/portal/admin/`. Choose **Continue as demo owner**.

Example data you can click through:

- Berwyn Heights Police Department has Business Cards, with placeholder versions A, B, and C. The fields are Full name, Rank/Title, Badge number, Division, Direct phone, and Email. Quantities are 250, 500, and 1000.
- WSSC Water has Fleet Graphics and five example vehicles, such as “Example – Ford F-250 pickup”. Work types are Unit numbers, Decals/logos, Striping, Removal, Repair/replacement, and Other.
- Each example organization has one request in every status: Awaiting, Proof sent, Approved, Completed, and Correction requested.

The pictures are simple placeholders. They are not real artwork. Use **Reset example data** on the banner to put the examples back.

## Create the Supabase project

1. Create a project at [supabase.com](https://supabase.com).
2. Open the SQL editor. Paste the whole file `portal/supabase/schema.sql` and run it.
3. The bottom of that file loads the example organizations, card versions, and vehicles. They are marked EXAMPLE DATA. Delete those rows when you don’t want them, or leave them as a sandbox.

That file also creates three private file buckets:

- **uploads** — photos a customer attaches. Only that organization and staff can open them.
- **proofs** — a proof the customer can approve, or a print/art file. Print files are stored under a `print` folder. Customers cannot open those. Leave “This is a print file” unchecked when the customer should review the proof.
- **previews** — front and back pictures of a card version. Customers in that organization can see them. They still cannot edit the artwork.

## Paste the keys

1. In Supabase, open Project Settings, then API.
2. Copy the project URL.
3. Copy the anon key. The dashboard may label it the publishable key. That key is safe to put in the website. Never copy the service-role or secret key into this site.
4. Open `portal/js/config.js`. Put the URL in `SUPABASE_URL` and the key in `SUPABASE_ANON_KEY`. Publish the site the way you already do.

When both values are filled in, the Demo mode banner goes away. Sign-in emails a link instead of using the demo buttons.

The portal loads Supabase’s JavaScript from a CDN only after those keys are set.

## Turn on email sign-in

1. In Supabase, open Authentication, then Providers, then Email. Leave Email on.
2. Allow new users to sign up, so an invited person can open the link. Someone without an invitation can sign in, but they will not see an organization.
3. Open Authentication, then URL configuration.
   - Site URL: `https://www.itstimegraphics.com`
   - Add these redirect URLs:
     - `https://www.itstimegraphics.com/portal/`
     - `https://www.itstimegraphics.com/portal/admin/`
     - `https://launchandlevelupstudio.github.io/its-time-graphics/portal/`
     - `https://launchandlevelupstudio.github.io/its-time-graphics/portal/admin/`

Use the same address you opened when you asked for the link. The link signs that browser in.

## Make yourself the admin

Nobody is staff until you say so. In the SQL editor, run this with your real email:

```sql
insert into public.invites (email, role)
values ('you@example.com', 'admin');
```

Then open `/portal/admin/`, enter that email, and open the link that arrives. The portal attaches the staff role when you land.

## Invite a customer

1. Sign in as staff.
2. Open Invitations.
3. Enter their email, choose their organization, and leave the role as Customer.
4. Save. With Supabase connected, they also get a sign-in email.

They only see that organization’s requests, vehicles, card versions, and proofs. They never see print files or another organization’s rows.

## Add an organization

Staff, then Organizations. Type the name and save. That is the customer’s name on their home page.

## Add a product area

Staff, then Product areas.

- Pick the organization.
- Name it in plain language, such as Business cards or Fleet graphics.
- Choose the type.
  - **Business cards** opens the card reorder steps.
  - **Fleet graphics** opens the vehicle steps.
  - **Other** is a short request form. Use it for signs, decals, or anything new.
- For fleet graphics, list the kinds of work, one per line. Start from Unit numbers, Decals/logos, Striping, Removal, Repair/replacement, and Other, and edit that list if you need to.

Save. The customer’s home page shows a card for it. No code change and no rebuild.

## Add a card version

Staff, then Templates.

- Pick the business-card product area.
- Name the version.
- Add a front and a back preview. Type a path to a file already in the portal folder, such as `img/card-a-front.svg`, or upload a picture. Uploads go to the previews bucket.
- Quantity options: `250, 500, 1000`
- Under Fields, add a row for each line the customer fills in. Full name, Rank/Title, Badge number, Division, Direct phone, and Email are the usual set. Use “Add the usual card fields” to drop those in. Mark the ones they must fill.

Use placeholder art until the real approved card is ready. Do not put original print files in the preview.

## Add vehicles

Staff, then Vehicles. Pick the organization.

Add one row, or paste a spreadsheet. The first line can be:

```text
label,type,make_model,notes
Example – Ford F-250 pickup,Pickup,Ford F-250,Example row
```

Then one vehicle per line. Pasting adds to the list. It does not erase vehicles already there. Uncheck Active to hide a vehicle from new requests. Old requests still show it.

## What the customer does

Business cards: choose an approved version, fill in the fields, choose a quantity, review, and send. They cannot change the artwork.

Fleet graphics: pick a vehicle, pick the kind of work, enter the unit or asset number and the details, add photos if they have them, review, and send. No prices are shown.

On a request, they can approve a proof or request a correction. A correction needs a message. The request goes back to Awaiting, and the badge says Correction requested until you send a new proof.

## Statuses

- **Awaiting** — the request is in, and a proof has not gone out (or a correction put it back here).
- **Proof sent** — the customer needs to look at the proof.
- **Approved** — the customer accepted the proof.
- **Completed** — you marked it done.
- **Correction requested** — the customer sent a note. Underneath, the status is Awaiting again.

## Publish

Edit these files and push. GitHub Pages serves them as they are. Links are relative, so the portal works at `https://www.itstimegraphics.com/portal/` and at `https://launchandlevelupstudio.github.io/its-time-graphics/portal/`.

The public pages are unchanged except a small Customer login link in the footer. It is not in the main menu.
