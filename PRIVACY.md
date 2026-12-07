# Privacy

Family Hub runs on your own server. The author does not run any service for it and receives no data from it.

**What is stored (on your server only, in the `data/` folder):** family member names, calendar events, tasks, shopping items, the theme settings, a hash of the admin code, login sessions for the admin, push notification subscriptions, and the keys used to send push notifications.

**What leaves your server:**
- ntfy notifications (optional, off until an admin turns it on). The server sends "Name: task title" to the ntfy server you choose (the public ntfy.sh by default, or your own) on a private topic per person. The operator of that server can see the topic name and that text, and the IP address of your server. Use your own ntfy server to keep this at home.
- Push notifications (a task was given to you). To reach a closed app, the server sends an encrypted message to the push service of the phone's browser vendor (Google, Mozilla or Apple). They see that a notification was sent to a device, not its content.
- Home Assistant, only if you set `HA_URL`: the server calls your own Home Assistant. Nothing else.

**What is not done:** no analytics, no tracking, no ads, no accounts, no external fonts, scripts or images. The app loads nothing from other websites.

**Your control:** all data lives in one folder. Back it up, copy it, or delete it to remove everything. Each phone stores only your chosen name, language and the admin session in the browser's local storage.

**Children:** there are no accounts or logins for family members and no data is collected about them beyond the names the family enters.

If you run Family Hub for other people (for example a shared server), you are responsible for their data and for telling them what is stored.
