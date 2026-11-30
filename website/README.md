# Koru website (draft, not published)

Plain HTML pages, one `style.css`, `icon.svg` (copied from `docs/`). No scripts, no build step, no outside requests.
Open `index.html` to look at it. Every page has `noindex`. The four legal pages (privacy, terms, copyright, guidelines) carry a draft banner.

**Don't publish before:** the owner approves it, a lawyer has reviewed the legal pages and the third-party sources question, and every placeholder below is filled in or removed.
Third-party source sites are left unnamed on purpose.

## Placeholders

| Placeholder | Pages |
|---|---|
| `[LEGAL NAME]` | about, contact, privacy, terms |
| `[POSTAL ADDRESS]` | contact, privacy |
| `[CONTACT EMAIL]` | contact, guidelines, help, privacy, terms |
| `[COPYRIGHT EMAIL]` | contact, copyright |
| `[SECURITY CONTACT]` | contact |
| `[RESPONSE TIME]` | contact, copyright |
| `[DOWNLOAD LINK]` | help, reader |
| `[MINIMUM AGE]` (Reader and Chat accounts) | guidelines, privacy, terms |
| `[DRAFT DATE]` | privacy |
| `[LEGAL BASIS]` | privacy |
| `[LEGAL RIGHTS BY REGION]` | privacy |
| `[RETENTION PERIODS]` | privacy |
| `[EFFECTIVE DATE]` | terms |
| `[RULES FOR MINORS]` | terms |
| `[ACCOUNT ENDING RULES]` | terms |
| `[USER CONTENT LICENCE]` | terms |
| `[NOTICE OF CHANGES]` | terms |
| `[LIABILITY TERMS]` | terms |
| `[GOVERNING LAW]` | terms |
| `[NOTICE REQUIREMENTS]` | copyright |
| `[COPYRIGHT AGENT]` | copyright |
| `[COUNTER NOTICE RULES]` | copyright |
| `[REPEAT INFRINGER RULES]` | copyright |
| `[ADULT CONTENT RULE]` | guidelines |
| `[MODERATION PROCESS]` | guidelines |

## Things to confirm (`[CONFIRM: ...]` on the pages)

| To confirm | Page |
|---|---|
| the server running live matches the code we read | privacy |
| session lifetime on the live server, no expiry was found in its code | privacy |
| every sign-out button also ends the session on the server (the one in Settings doesn't call the server in the code) | privacy |
| how a person erases saved data | privacy |
| how uploaded files are erased, deleting a message doesn't do it in the code | privacy |
| whether a deleted crew's messages are erased (no erase was found in the code) | privacy |
| how long the server keeps your last read-together place | privacy |
| who has access to messages, and when | privacy |
| full list of other services, including list-import services | privacy |
| where data is processed, and transfers between countries | privacy |
| no ads or analytics: check once more before publishing | privacy |
| what the website's host logs | privacy |
| how data requests are handled and how long they take | privacy |
| where backups are kept and for how long | privacy |
| the Reader has no age check | privacy |
| pricing statement for the Reader | terms |
| how a reported file is removed | copyright |
| the takedown process exists before promising it | copyright |
