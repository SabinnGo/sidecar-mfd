# Star Citizen tools a second-screen companion can integrate with
Researched 2026-12-19 against SDK sc-5.0.4.

## Key SDK limit on contracts
The Telemetry API (local gRPC, port 2942, passphrase) only exposes the contract the player is **tracking** (`ActorFrame.tracked_contract`: id, title, giver, current objective, timeout). It has no list of available contracts and no list of all accepted contracts. To show "available contracts", use a static contract catalogue (Star Citizen Wiki API `/api/missions`); "accepted" can only be built up by remembering each contract the player tracks, or from Game.log.

Commands back to the game: `TriggerGameAction` (press/hold, only actions from `ListTriggerableActions`, 200 ms rate limit, player must enable "Game Telemetry Actions"). CIG Developer Terms (per EDNexus #387 summary): app must be free, Star Citizen only, independently branded, no CIG icons, game actions need deliberate player input, telemetry stays on device unless player opts in.

## Ranked integrations
1. **UEX Corp API** - https://uexcorp.space/api - Public REST, `https://api.uexcorp.uk/2.0/`, free bearer token, 120 req/min. Commodity prices, trade routes, terminals, refinery methods/yields, items, vehicles; write endpoints for user trades and refinery jobs. Fit: trade/mining pages keyed to the location in ActorFrame; log refinery jobs; also feeds the org ore tracker site. Free for any project.
2. **Star Citizen Wiki API** - https://api.star-citizen.wiki - Public REST, no key for reads, OpenAPI spec. Vehicles (with ports/components), items, locations, missions, commodities, versioned per patch. Fit: ship info for the vehicle in the VehicleFrame, contract catalogue for an "available contracts" view, location lookups. Credit required, non-commercial.
3. **CIG StarDeck (cig-oss/sc-stardeck-plugin)** - https://developers.robertsspaceindustries.com/resources/streamdeck/ - Official open-source reference client. Auto-switches profiles for pilot seat / on foot / mining, shows tracked contract, triggers actions. Fit: copy its state detection and action mapping; can run beside the app.
4. **star-citizen-local-telemetry (.NET, MIT)** - https://github.com/ROBdk97/star-citizen-local-telemetry - Unofficial C# client incl. trigger actions and setup helpers. Fit: alternative to the Rust crates if the app goes .NET.
5. **EDNexus** - https://github.com/Signal-Thread/EDNexus/issues/387 - Open-source companion moving to the official API; planned contracts, location, law status, ship view. Fit: reference design, possible future .NET library.
6. **starcitizen-api.com** - https://starcitizen-api.com/ - RSI site data: citizen profiles, org info and member rosters, ship matrix. API key, 500 live refreshes/day. Fit: org roster for the org tracker, player profile card.
7. **Game.log parsers (AutoTrackR2, all-slain, StarStats)** - https://github.com/Heavybob/AutoTrackR2 , https://gh.r-mj.com/DimmaDont/all-slain - Read Game.log for kills, deaths, location, contract events. Fit: fill gaps telemetry lacks (contract accept/complete history); a small log tailer on the gaming PC.
8. **HCS VoiceAttack / Stream Deck connector** - https://www.hcsvoicepacks.com/products/streamdeck-connector - Voice and key macros. No public API; fit is only side by side.
9. **Motherlode (cryon.rocks)** - https://cryon.rocks/ - Mining/trading/crafting tools with org sessions, refinery timers, payouts, stockpile. No public API; link out only. Regolith (former mining session tool) shut down June 1, 2026.

Not usable: SC Trade Tools (no documented public API), Regolith (shut down).
