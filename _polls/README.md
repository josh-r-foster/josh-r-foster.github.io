# Meeting Polls

The static app lives in `polls/` and publishes at `/polls/` with the Jekyll site.
Cloud Run serves the API and Firestore stores polls and responses. Only the
configured Google account can create polls or read group responses. Guests can
vote through the poll link and edit through their individual response links.

## Local preview

From the repository root, run:

```sh
node _polls/server.mjs --local
```

Open <http://127.0.0.1:4177/polls/>. The preview requires Node 24 and uses local
files under `_polls/.local/`. It binds to loopback and skips Google sign-in.
To test as a guest, open the copied poll link in a private browser window.

Run the poll and calendar tests with `node --test _polls/server.test.mjs`.

## Connect GitHub Pages to the API

Use a Google Cloud project with Firebase enabled. A dedicated project keeps
poll data and credentials separate from other applications.

1. Create a Firestore Native mode default database and register a Firebase web
   app. Deny direct client access to Firestore when using a dedicated project.
   The API accesses the database through its service account.
2. Enable the Google sign-in provider in Firebase Authentication. Add
   `josh-r-foster.github.io` to Authentication's authorized domains.
3. Sign in once with the intended Google account to register it with Firebase
   Authentication, or provision the account through Firebase Admin and verify
   the Google sign-in resolves to that account. Copy the UID from Authentication →
   Users. If the account has yet to sign in, set the service's organizer UID to
   a temporary placeholder, complete Google sign-in through the app, and update
   the service to use the resulting UID. The placeholder denies organizer access.
4. Deploy this directory as a Cloud Run service with public invocation enabled,
   using a service account with the Firestore `roles/datastore.user` role on
   the project. Set these environment variables on the service:

   | Variable | Value |
   |---|---|
   | `GOOGLE_CLOUD_PROJECT` | Google Cloud project ID |
   | `SITE_ORIGIN` | `https://josh-r-foster.github.io` |
   | `FIREBASE_WEB_API_KEY` | Firebase web app `apiKey` |
   | `FIREBASE_AUTH_DOMAIN` | Firebase web app `authDomain` |
   | `ORGANIZER_UID` | Firebase UID of the organizer's Google account |

   Cloud Run's `PORT` is set by the platform. The cloud entry point is
   `npm start` and requires Node 24. The public API checks organizer identity
   inside the service, so the Cloud Run service itself must accept guest traffic.
5. Set the `poll-api` meta tag in `polls/index.html` to the service's HTTPS root
   URL, without `/api`, and publish the site through the existing Pages workflow.
6. Create a test poll, submit and edit a response in a separate browser session,
   then confirm a time and open the downloaded calendar invite.

## Poll behavior

Each poll accepts 2–24 proposed times and up to 50 responses. Times are stored
as UTC instants and shown in each guest's browser time zone. Guests can switch
to the organizer's time zone. Confirming a slot closes voting and makes the
selected time and calendar download available at the original poll link.
