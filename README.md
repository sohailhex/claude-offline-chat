# Chat Shelf
Offline reader for your exported Claude chats. It is not made by or connected to Anthropic.

## Get your chats
1. On claude.ai (web) or Claude Desktop: Settings > Privacy > Export data.
2. Download the ZIP from the email link (it expires in 24 hours).
3. In Chat Shelf press "Import export file". Do not unzip it first.
If you get several ZIP files, select them all. To update, export and import again.

## More than one account
Export from each account and import every ZIP (one by one or together). Chats and projects
are kept apart by account. Use the list above the search box to switch, and the pencil
button to give an account your own name. Import as many accounts as you like.

## Projects
Claude's export does not say which project each chat belongs to. Chat Shelf works it out
for chats that used their project's memory. For the others, open a project and press
"Add chats to this project". Import all the ZIP files together.

## Sync to phone (one time)
1. Import your export in the Windows app.
2. Connect the phone and computer to the same Wi-Fi.
3. Computer: press "Sync to phone". If Windows Firewall asks, allow private networks.
4. Phone: press "Sync from computer (QR)" and scan the code.
The chats are saved in the phone's own database and work offline. The data is encrypted
with a key inside the QR code. The code works once and expires after 5 minutes.
To get newer chats, import on the computer and sync again.

## Downloads
Open the **Releases** page and download `Chat-Shelf-Setup-<version>.exe` (Windows) or
`Chat-Shelf.apk` (Android). The apps are not signed with a paid certificate: on Windows choose
More info > Run anyway. On Android, uninstall the old app before installing a new build,
then sync again.

To make a new release, push a tag such as `v1.2`, or run Actions > Build apps > Run workflow
and type the tag.

## Run from source
`npm ci` then `npm start`. Test: `npm test` (needs Python Playwright).
