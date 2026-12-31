# Detection snippets

Each file in this folder detects a conversion moment for one tool and pushes a dataLayer event. They make no network request of their own and set no cookies. Adapted from the MIT-licensed ConversionKit conversion-tracking toolkit.

**Handing a snippet over.** Read the file and give its contents verbatim, header and all. The `/*! ... */` block at the top names the event it pushes. Never retype a snippet from memory.

## How to install one

Pick ONE of these, never both. Both change a live site, so only on the user's yes.

1. **No GTM**: paste the snippet inside a `<script>` tag in the site's `<head>`, using the platform's custom code setting.
2. **GTM**: create a Custom HTML tag holding the same snippet inside `<script>` tags, firing on All Pages, and a Custom Event trigger on the event name below for the conversion tag.

The snippet only announces the conversion. To record it, something must listen for the event: a GTM tag, a `gtag()` call, or a server-side tracker.

## Event names

| Tool | Snippet | Moment | dataLayer event |
|---|---|---|---|
| Calendly | `calendly.js` | Meeting booked | `calendly_event_scheduled` |
| Contact Form 7 | `contact-form-7.js` | Form submission | `contact_form_7_submitted` |
| Elementor Forms | `elementor-forms.js` | Form submission | `elementor_form_submitted` |
| Gravity Forms | `gravity-forms.js` | Form submission | `gravity_form_submitted` |
| HubSpot Forms | `hubspot-forms.js` | Form submission | `hubspot_form_submitted` |
| Jotform | `jotform.js` | Form submission | `jotform_form_submitted` |
| Typeform | `typeform.js` | Form submission | `typeform_form_submitted` |
| Webflow Forms | `webflow-forms.js` | Form submission | `webflow_form_submitted` |
| WPForms | `wpforms.js` | Form submission | `wpforms_form_submitted` |
| Phone call click | `phone-click.js` | Phone call intent | `phone_click` |
| File download | `file-download.js` | File download | `file_download` |
| Thank-you page | `thank-you-page.js` | Confirmation page | `thank_you_page_view` |
| Generic AJAX form | `generic-ajax-form.js` | Form submission | `form_submitted` |

There is no shipped snippet for other tools (Cal.com, Tally, Squarespace, Wix, Acuity, Ninja Forms and so on). `references/conversion-moments.md` says how each signals success; write a listener from that, or use `generic-ajax-form.js` or `thank-you-page.js`, and test it.

## How sure each snippet is

Not every snippet fires on a confirmed success. Some tools expose no success signal, so the snippet arms on a submit or click and either infers success from what the page does next or counts the attempt. Three tiers:

- **Native success event** - the tool itself announces a successful submission (a JS event, callback or postMessage). Validation failures and server-side rejections never fire it.
- **DOM-inferred after submit** - the snippet arms on submit or click, then fires only when the tool's success UI appears (or a confirmation page loads) with no visible error. Strong, but breaks if the tool changes its markup.
- **Submit/click-based best effort** - the snippet fires on the submit or click itself. Server-side rejections, spam blocks and CAPTCHA failures still count. Pair with a thank-you page redirect plus `thank-you-page.js` when accuracy matters.

| Snippet | Signal type | Exact signal |
|---|---|---|
| `calendly.js` | Native success event | `calendly.event_scheduled` postMessage with origin `https://calendly.com`, accepted only from a connected `iframe[src^="https://calendly.com/"]` and only when its event and invitee `scheduled_events` URIs name the same event; once per event and invitee pair |
| `contact-form-7.js` | Native success event | `wpcf7mailsent` DOM event on a CF7 form with a numeric form ID; overlapping requests from one attempt (a repeat `wpcf7beforesubmit` while the form is still `submitting`) count once |
| `elementor-forms.js` | Native success event | jQuery `submit_success` on `document` from a `form.elementor-form` that has an ID, a name other than `New Form`, or a widget `data-id`; each event counted once |
| `gravity-forms.js` | Native success event; DOM-inferred after submit (builds without `gform.utils`) | `gform/ajax/post_ajax_submission` result with `success`, `is_valid`, `submission_type` `submit`, `is_spam` false and a positive `entry_id`, once per form and entry ID (the snippet switches non-AJAX and iframe submits to Gravity's AJAX); older builds: submit or `gform_submit_button_` click, then jQuery `gform_confirmation_loaded`, the AJAX iframe's postback or a visible `gform_confirmation_message_<id>`, or after a reload that form's confirmation within 60s with no validation errors; once per attempt |
| `hubspot-forms.js` | Native success event | for current-editor forms, HubSpot's `hs-form-event:on-submission:success` DOM event, counted only when `HubSpotFormsV4.getFormFromEvent` returns the form and instance the event names, once per HubSpot conversion ID; for legacy-editor forms (v2.js `hbspt.forms.create`), an `hsFormCallback` message with `onFormSubmitted` posted from the page's own window, never `onFormSubmit`, which also fires for submissions that then fail. Pushes `form_id` only. Legacy forms in a cross-origin iframe aren't counted. Submissions HubSpot's bot filter files under Spam still fire HubSpot's success event, so they count |
| `jotform.js` | Native success event | `{action: 'submission-completed', formID}` postMessage from `https://form.jotform.com` or `https://submit.jotform.com`, accepted only from an iframe on the page whose `form.jotform.com/<id>` address matches the form ID; once per iframe until the page reloads. Covers the iframe and script embeds, not the full source-code embed |
| `typeform.js` | Native success event | `form-submit` postMessage from an https `typeform.com` origin carrying `formId` and `responseId`, accepted only from a Typeform iframe on the page whose `/to/<formId>` address matches; once per form and response ID |
| `webflow-forms.js` | DOM-inferred after submit | submit on a form in `.w-form`, then within 30s `.w-form-done` becomes visible, or Webflow's own form state shows a redirect with `success === true` (checked on jQuery `ajaxComplete`); a newly shown `.w-form-fail` or the timeout cancels, and a resubmit replaces the pending watch |
| `wpforms.js` | Native success event (AJAX); DOM-inferred after submit (non-AJAX) | jQuery `wpformsAjaxSubmitSuccess` followed by a new `#wpforms-confirmation-<id>` node (once per node), or `wpformsAjaxSubmitBeforeRedirect`; non-AJAX: leaving the page within 10s of submit with no client validation errors stores a sessionStorage marker, then within 120s the next page shows `#wpforms-confirmation-<id>` or a different path, with no `.wpforms-error` / `[aria-invalid]` markers |
| `phone-click.js` | Submit/click-based best effort | click on an `a[href^="tel:"]` (call intent, not a completed call) |
| `file-download.js` | Submit/click-based best effort | click on a link to a downloadable file extension |
| `thank-you-page.js` | DOM-inferred after submit | page path starts with a configured confirmation path; a refresh or a back/forward return to it isn't counted again unless `COUNT_EVERY_VIEW` is true |
| `generic-ajax-form.js` | DOM-inferred after submit | a success message appears within 7s of submit with no visible validation error |

**Jotform note.** Use one method per form, either the thank-you redirect with `thank-you-page.js` or this snippet, never both. This snippet covers Jotform's iframe and script embeds, where Jotform sends the page a completion message, and passed live checks on both, including a submission Jotform's validation rejected. It doesn't cover the full source-code embed, which sends no such message, so use the redirect there. Payment, multi-page, save-and-continue and captcha forms are untested, so prefer the redirect for those too.

**Personal data.** `phone-click.js` pushes the clicked number and link text; `file-download.js` pushes the full file URL and link text. Any tag can forward them. If the number or the URL can identify a visitor (a "your rep" number, a signed or tokenised download link), remove those fields from the push before installing.

## Verifying a snippet works

Open the browser console on the page carrying the form, submit a test entry, and run `window.dataLayer.filter(e => e.event === 'THE_EVENT_NAME')`, substituting the event this snippet pushes (listed above). Do not filter on `includes('submit')`: it silently misses every non-form moment, including bookings, phone clicks, downloads and thank-you pages. The tool's event should appear exactly once per submission. Two installs of the same snippet (pasted in the head AND imported into GTM, for example) share one guard, so they don't double fire. A double entry has a few possible causes, such as two detectors under different names, the tool sending the same success message twice, or a separate listener for the same form. If two detectors are listening, remove one.
