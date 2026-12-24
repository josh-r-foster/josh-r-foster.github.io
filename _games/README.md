# Classroom games

Live games for a class. The instructor opens a room at `/games/host/` and shows a QR code. Students scan it,
pick a nickname and play on their phones without an account. The rules follow MobLab's
versions where it has one, with settings that suit any Ivey class.

Markets:

- **Double auction** (`auction.mjs`): a market for Ivey hoodies with three units per trader, falling values, rising
  costs, and the same values and costs every period. About 87% of the units should trade. A trade at a loss is
  allowed, but the phone asks first. The market is placed so that the predicted price isn't a multiple of 5 (or of 10 in a very
  small class).
- **Stock X** (`stock.mjs`): an asset market. Everyone starts with 6 shares and $50. Each share pays $0.40 or $1.00
  after every period, the same draw for everyone, and is worth nothing after the last. Players trade one share at
  a time and can't borrow or sell short.
- **Lunch trucks** (`surge.mjs`): sellers post prices, then customers buy or walk away. Every second round is a
  rush. The results count customers who turned down a price that would have left them better off.
- **Design the menu** (`menu.mjs`): everyone prices a basic and a premium plan, then shops from a few classmates'
  menus as a casual or a power user. The best menu is $12 and $32.
- **Start-up auction** (`curse.mjs`): sealed bids for something worth the same to everyone, on noisy private
  estimates. It shows the winner's curse.

Strategy and teams:

- **Ultimatum game** (`ultimatum.mjs`): splitting a case competition prize in random pairs, with a new
  partner each round and roles that swap.
- **Guess 2/3 of the average** (`guess.mjs`): whole numbers from 0 to 100, with ties splitting the prize. Phones
  show the average after each round. The target can also be 1/2 or 4/3 of the average.
- **Hire an agent** (`agent.mjs`): a founder offers a wage and a bonus, and a classmate chooses how hard to work.
  Effort can be hidden or visible.
- **Coffee chats** (`commons.mjs`): MobLab's fishing game. Teams of four share 160 alumni, and whoever is left
  doubles before the next round.
- **Learning team hours** (`teamwork.mjs`): MobLab's orchestra game. Teams of six split their time between a group
  report and their own job search.
- **Hit or flop?** (`herd.mjs`): MobLab's red or blue jar. Teams of six judge a start-up in turn, on private tips
  that are right 60% of the time.

Judgment:

- **What's your hoodie worth?** (`hoodie.mjs`): half the class owns a hoodie, the other half could buy one, and one
  price clears the market. It shows the endowment effect.
- **How sure are you?** (`sure.mjs`, with the questions in `facts.mjs`): 90% ranges for ten facts, twice if you like.
- **Quick questions** (`choice.mjs`, with the questions in `questions.mjs`): a live choice experiment. Phones get
  different versions of a question at random, and the results compare them.

The newer games are built on `decisions.mjs`, which runs any game where a round is one or more stages and everyone
answers before the next one opens. A new game of that kind needs its rules there, its phone screens in
`games/decisions.js`, its projector screens in `games/host/decisions.js`, and its settings in `games/host/lobby.js`.

Predictions stay hidden until the instructor shows them.

The pages in `games/` publish with the Jekyll site. Cloud Run serves the API, and Firestore keeps a copy of each
room. Only the configured Google account can open and run rooms.

## Local preview

From the repository root, with Node 24:

```sh
node _games/server.mjs --local
```

Open <http://127.0.0.1:4178/games/host/>, open a room, and add simulated players under **Try it without a
class**. The preview only answers on this computer and keeps rooms in memory. To play as a student, open the
join link in a private window. Windows of one browser profile share a player.

Run the tests with `node --test` in this directory. Two of them play every game with 70 connected phones.

## How it works

- Each page keeps one HTTP request open and receives its own view of the room, as a line of JSON, whenever
  something changes. A page never receives another player's value or cost while trading is open.
- A room lives in the memory of one server, which is why the service must have **at most one instance**. The
  room is saved to Firestore as each round starts and ends, and about every 1.5 seconds in between, so a
  restart picks up where it left off. Avoid deploying during a class.
- A phone's player is remembered in its browser storage, so reloading or locking it doesn't lose its place.
- The instructor sets the number of rounds when choosing a game. Each round after the first starts 10 seconds
  after the last one ends (`pauseLength` in `rooms.mjs`), unless the instructor holds it. The projector shows
  results only after the last round. Phones show each player their own outcome as they go.
- If an odd number of students is present, one is paired with a robot in the ultimatum game. They are told, and
  that pair is left out of the results. Simulated players added by the instructor are included and labeled.
- Rooms hold up to 150 players and expire after 7 days. **Close room** deletes one immediately.

## Deploy

The service uses the same Google Cloud project, Firebase sign-in and environment variables as
[Meeting Polls](../_polls/README.md). From the repository root:

```sh
gcloud run deploy classroom-games-api --source _games --region northamerica-northeast2 \
  --allow-unauthenticated --max-instances 1 --concurrency 1000 --timeout 3600 --cpu 1 --memory 512Mi \
  --service-account SERVICE_ACCOUNT \
  --set-env-vars GOOGLE_CLOUD_PROJECT=…,SITE_ORIGIN=https://josh-r-foster.github.io,FIREBASE_WEB_API_KEY=…,FIREBASE_AUTH_DOMAIN=…,ORGANIZER_UID=…
```

The default concurrency (80) is too low for a large class, and the default timeout (5 minutes) would make
phones reconnect often. If the service's URL changes, update the `games-api` meta tag in `games/index.html`
and `games/host/index.html`.

Once, so that Firestore deletes expired rooms by itself:

```sh
gcloud firestore fields ttls update expiresAt --collection-group=classroomGames --enable-ttl
```
