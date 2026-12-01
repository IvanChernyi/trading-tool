// composition root: the only place that names a file on disk, a plug, the clock, the id generator
// or an environment variable. Everything else depends on interfaces.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { FileBankAccount } from './bank/fileBankAccount';
import { FileBroker } from './broker/fileBroker';
import { Deps } from './commands/watchlist';
import { RecordedWatchlistEventSchema, WatchlistEvent } from './domain/watchlist';
import { createApp } from './http/app';
import { FakeMarket } from './market/fakeMarket';
import { KeywordNewsStructurer } from './news/keywordNewsStructurer';
import { SqlEventStore } from './storage/sqlEventStore';

// My calendar date right now. en-CA formats dates as YYYY-MM-DD.
function todayIn(timeZone: string): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function main(): void {
    const root = path.join(__dirname, '..');
    // A second copy of the app, for a demo or a trial, points these two at other folders.
    const dataDir = process.env.WATCHLIST_DATA ?? path.join(root, 'data');
    const outsideDir = process.env.WATCHLIST_OUTSIDE ?? path.join(root, 'outside');
    fs.mkdirSync(dataDir, { recursive: true });
    const db = new DatabaseSync(path.join(dataDir, 'watchlist.sqlite'));
    const timeZone = process.env.MY_TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

    const deps: Deps = {
        store: new SqlEventStore<WatchlistEvent>(db, 'watchlist_events', RecordedWatchlistEventSchema),   // older names are read under today's
        market: new FakeMarket(),                                             // swap for a real market data plug later
        news: new KeywordNewsStructurer(),                                    // swap for a local language model later
        broker: new FileBroker(path.join(outsideDir, 'broker.json')),         // the outside world, played by two files
        bank: new FileBankAccount(path.join(outsideDir, 'bank.json')),
        newId: () => randomUUID().slice(0, 8),
        now: () => ({ at: new Date().toISOString(), today: todayIn(timeZone) }),
    };

    const app = createApp(deps);
    app.use(express.static(path.join(root, 'public')));

    const port = Number(process.env.PORT ?? 3200);
    app.listen(port, () => console.log(`watchlist at http://localhost:${port} (market: fake · news: keywords · broker and bank: files in outside/)`));
}

main();

// npm run dev
