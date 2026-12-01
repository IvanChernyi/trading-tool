# Watchlist

My brokerage routine as **one event-sourced aggregate**: the Watchlist. Every company I own or
consider, each review, the money I have for orders, the orders I asked for, and what the broker
answered.

**It only records.** It never places an order, never moves money, and holds no credentials.
I place orders at the broker myself and then write down what happened.

The design is in [docs/design.svg](docs/design.svg).
The code as built, drawn as a hexagon (functions, sockets, plugs and routes), is in [docs/hexagon.svg](docs/hexagon.svg).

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
"Set the budget from the bank"; the broker file is read each time the page is drawn (and again when
I come back to the window), and the Checking page lists every company where my share count and the
broker's disagree. Each file is checked with zod on the way in, because it is data from outside.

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
public/           the interface: plain HTML, CSS and JavaScript modules, no build step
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
  When it completes, the company is followed from then on, with the reason "bought off the list".
- Buy only what the latest review decided → otherwise the order is marked `offCycle`.
- Stay inside the budget → the view shows how far the planned buys go over; nothing is refused.

### Events and the functions that produce them

Every function is `(watchlist, input, now) => Result<WatchlistEvent[]>`.
The names say what I meant, so the list reads like the routine and not like instructions to a
machine: I follow a company, I don't "add" one.

| Part | Function | Event |
|---|---|---|
| Following | `followCompany` | `CompanyFollowed` |
| | `noteTickerChange` | `TickerChanged` (the company changed its symbol or name) |
| | `correctSymbol` | `SymbolCorrected` (I had typed it wrong) |
| | `stopFollowing` | `CompanyDropped` |
| Reviewing | `openReview` | `ReviewOpened` |
| | `reviewCompany` | `CompanyReviewed` (price, P/E, news, moat, decision) |
| | `closeReview` | `ReviewClosed` |
| Funding | `receiveMoneyForOrders` | `MoneyForOrdersReceived` (amount and date, from the bank) |
| | `noteDeposit` | `DepositSeen` |
| | `noteWithdrawal` | `WithdrawalSeen` |
| | `noteDividend` | `DividendNoted` |
| Ordering | `requestOrder` | `OrderRequested` (with `offList`, `offCycle`) |
| | `noteOrderCompleted` | `OrderCompleted` (in full or in part) |
| | `noteOrderExpired` | `OrderExpired` |
| | `cancelOrder` | `OrderCancelled` |
| Checking | `noteSplit` | `SplitNoted` (the broker's share count is adopted) |
| | `explainDifference` | `DifferenceExplained` (the broker's share count is adopted) |

A company's stage (considered, owned, sold) is worked out from its shares, not stored.
Wrong events stay; a correction is another event.

**One form, two intentions.** The rename form asks what happened, because the two are different facts:

- *The company changed it* (`noteTickerChange`): what was written before stays true for its time,
  so a closed review keeps the old symbol.
- *I typed it wrong* (`correctSymbol`): the company was never called that, so the symbol is put
  right everywhere it was written, closed reviews included.

Either way it is the same entry: what the latest review decided and its orders, open or answered,
follow it to the symbol it has now. The stored facts keep the symbol they were recorded with.

**Older names.** Three facts were renamed on 2026-11-30: `CompanyAdded` → `CompanyFollowed`,
`CompanyRenamed` → `TickerChanged`, `BudgetSet` → `MoneyForOrdersReceived`. Facts recorded before
that day are not edited. `RecordedWatchlistEventSchema` reads them under today's name, and the SQL
store is given that schema in `src/main.ts`.

## The interface

Six pages, named after the parts of the aggregate, plus the stream itself:

| Page | What it is for |
|---|---|
| Following | the companies, their stage and last review; a side panel with everything recorded about one |
| Reviewing | the open review: what the market says about each company, then my conclusion; closed reviews below |
| Funding | the budget against the open buys, the broker's cash, and a ledger of the money facts |
| Ordering | orders waiting for the broker, with the three answers; answered orders below |
| Checking | where my record and the broker disagree, and the two ways to settle it |
| Events | every fact as a sentence, newest first; unfold one to see the stored event |

The page holds no business rules. It checks only that what I typed can be read (a number is a
number); every decision is the server's, and a refusal is shown in the domain's own words.
What the page needs beyond the aggregate's state comes from the read side, where it is tested:

```
GET /api/watchlist      the view: companies, reviews, orders, funding   (src/projections/watchlistView.ts)
GET /api/events         the stream as sentences                         (src/projections/timeline.ts)
GET /api/broker         the broker's cash and positions, and the differences
GET /api/look/:symbol   what the market says about a company right now; nothing is recorded
```

The JavaScript in `public/js/` is type-checked against the server's own view types through JSDoc
(`public/tsconfig.json`), so a change to a projection that the page does not follow fails
`npm run typecheck`. Light and dark themes follow the system, or the button in the corner.

`WATCHLIST_DATA` and `WATCHLIST_OUTSIDE` point a second copy of the app at other folders, for a
trial run that leaves the real record alone.

## Choices worth a second look

- One completion closes an order, even a partial one. A second fill for the same order is refused.
- "Off cycle" means the latest review did not decide that side for that company. Decisions are
  cleared when a new review opens.
- The budget is whatever the bank file says at the moment the button is pressed.
- A review records what the market says at the moment I conclude, not at the moment I looked. The
  page shows the look and when it was taken; the server looks again when it records.
- There is one watchlist, in one stream called `watchlist`.

## Tests

No mocks. The command tests run the real commands against second plugs: an in-memory event store,
a fixed market, fixed news, a fixed broker and a fixed bank account. Both event stores pass the
same contract test.
