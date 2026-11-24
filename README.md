# Watchlist

My brokerage routine as **one event-sourced aggregate**: the Watchlist. Every company I own or
consider, each review, the money I have for orders, the orders I asked for, and what the broker
answered.

**It only records.** It never places an order, never moves money, and holds no credentials.
I place orders at the broker myself and then write down what happened.

The design is in [docs/design.svg](docs/design.svg).

## Run it

```
npm install
npm run dev
```

Then open http://localhost:3200.

```
npm test
npm run typecheck
```

Needs Node 24 or newer (it uses the built-in `node:sqlite`). Events are kept in
`data/watchlist.sqlite`; delete that file to start over.

## Three things outside that I can't control

| Outside | What it decides | Played here by |
|---|---|---|
| The market | prices, P/E, news | `FakeMarket`: made-up numbers and headlines |
| The broker | my cash and shares, whether an order completes | `outside/broker.json`, which I edit by hand |
| The bank account | when money arrives and how much | `outside/bank.json`, which I edit by hand |

To play the outside world, edit the two files in `outside/`. The bank file is read when I press
"Set the budget from the bank"; the broker file is read each time the page loads, and the Checking
section lists every company where my share count and the broker's disagree. Each file is checked
with zod on the way in, because it is data from outside.

Raw news is turned into structured items (`name`, `positive`, `impact: low | medium | high`,
`date`) by a `NewsStructurer`. Today that is a keyword matcher. A local language model plugs in at
the same socket: write a class with the same `structure(symbol, raw)` method and swap one line in
`src/main.ts`. Whatever produces the items, they are checked with `NewsItemSchema` before the
domain sees them.

## The shape

```
src/domain/       pure: the aggregate, its events, its functions, and the sockets (interfaces)
src/commands/     fetch first, then decide: load → pure function → append
src/projections/  read models, built from events only
src/storage/      event store plugs (SQLite, in-memory)
src/market/  src/news/  src/broker/  src/bank/    plugs for the outside
src/http/         thin routes: check the body, call a command, reply
src/main.ts       composition root: the only place that names a file, a plug, the clock or the port
```

Nothing in `src/domain/` imports from any other folder, awaits, reads a clock, or mints an id.

## The aggregate

Everything lives in [src/domain/watchlist.ts](src/domain/watchlist.ts).

### Rules (the ones that define it)

1. A company is listed once.
2. An order is completed, expired or cancelled only if it was requested and is still open.
3. A closed review never changes.

### Suggestions (they go through, and are marked)

- Buy only what is on the list → an order for a company that isn't listed is marked `offList`.
  When it completes, the company is added with the reason "bought off the list".
- Buy only what the latest review decided → otherwise the order is marked `offCycle`.
- Stay inside the budget → the view shows how far the planned buys go over; nothing is refused.

### Events and the functions that produce them

Every function is `(watchlist, input, now) => Result<WatchlistEvent[]>`.

| Part | Function | Event |
|---|---|---|
| Following | `addCompany` | `CompanyAdded` |
| | `renameCompany` | `CompanyRenamed` |
| | `stopFollowing` | `CompanyDropped` |
| Reviewing | `openReview` | `ReviewOpened` |
| | `reviewCompany` | `CompanyReviewed` (price, P/E, news, moat, decision) |
| | `closeReview` | `ReviewClosed` |
| Funding | `setBudget` | `BudgetSet` (amount and date, from the bank) |
| | `noteDeposit` | `DepositSeen` |
| | `noteWithdrawal` | `WithdrawalSeen` |
| | `noteDividend` | `DividendNoted` |
| Ordering | `requestOrder` | `OrderRequested` (with `offList`, `offCycle`) |
| | `recordOrderCompleted` | `OrderCompleted` (in full or in part) |
| | `recordOrderExpired` | `OrderExpired` |
| | `cancelOrder` | `OrderCancelled` |
| Checking | `noteSplit` | `SplitNoted` (the broker's share count is adopted) |
| | `explainDifference` | `DifferenceExplained` (the broker's share count is adopted) |

A company's stage (considered, owned, sold) is worked out from its shares, not stored.
Wrong events stay; a correction is another event.

## Choices worth a second look

- One completion closes an order, even a partial one. A second fill for the same order is refused.
- "Off cycle" means the latest review did not decide that side for that company. Decisions are
  cleared when a new review opens.
- The budget is whatever the bank file says at the moment the button is pressed.
- There is one watchlist, in one stream called `watchlist`.

## Tests

No mocks. The command tests run the real commands against second plugs: an in-memory event store,
a fixed market, fixed news, a fixed broker and a fixed bank account. Both event stores pass the
same contract test.
